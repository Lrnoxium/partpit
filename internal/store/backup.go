package store

import (
	"archive/zip"
	"compress/flate"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/Lrnoxium/partpit/dil"
)

const backupInfo = "bilgi.json"

type info struct {
	App     string `json:"app"`
	Schema  int    `json:"schema"`
	Created string `json:"created"`
}

// snapshot veritabanının tutarlı bir kopyasını çıkarır.
func (s *Store) snapshot(dst string) error {
	return s.view(func(q querier) error {
		_, err := q.Exec(`VACUUM INTO ?`, dst)
		return err
	})
}

// AutoBackup günde bir kez veritabanını yedekler ve son 14 günü tutar.
func (s *Store) AutoBackup() error {
	var n int
	if err := s.view(func(q querier) error {
		return q.QueryRow(`SELECT (SELECT count(*) FROM items)+(SELECT count(*) FROM projects)+(SELECT count(*) FROM files)`).Scan(&n)
	}); err != nil {
		return err
	}
	if n == 0 {
		return nil
	}
	dir := filepath.Join(s.dir, BackupsDir)
	dst := filepath.Join(dir, "atolyem-"+today()+".db")
	if _, err := os.Stat(dst); err != nil {
		tmp := dst + ".yarim"
		os.Remove(tmp)
		if err := s.snapshot(tmp); err != nil {
			os.Remove(tmp)
			return err
		}
		if err := os.Rename(tmp, dst); err != nil {
			return err
		}
	}
	list := s.autoBackups()
	for len(list) > 14 {
		os.Remove(filepath.Join(dir, list[0]))
		list = list[1:]
	}
	return nil
}

func (s *Store) autoBackups() []string {
	m, _ := filepath.Glob(filepath.Join(s.dir, BackupsDir, "atolyem-????-??-??.db"))
	for i := range m {
		m[i] = filepath.Base(m[i])
	}
	sort.Strings(m)
	return m
}

// LastAutoBackup son otomatik yedeğin gününü verir ("2026-12-23") ya da boş döner.
func (s *Store) LastAutoBackup() string {
	l := s.autoBackups()
	if len(l) == 0 {
		return ""
	}
	return strings.TrimSuffix(strings.TrimPrefix(l[len(l)-1], "atolyem-"), ".db")
}

// WriteBackup veritabanını ve bütün dosyaları tek zip olarak yazar.
func (s *Store) WriteBackup(w io.Writer) error {
	tmpDir, err := os.MkdirTemp("", "partpit-yedek-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)
	snap := filepath.Join(tmpDir, DBName)
	if err := s.snapshot(snap); err != nil {
		return err
	}
	z := zip.NewWriter(w)
	z.RegisterCompressor(zip.Deflate, func(out io.Writer) (io.WriteCloser, error) { return flate.NewWriter(out, flate.BestSpeed) })
	b, _ := json.Marshal(info{App: "atolyem", Schema: schemaLatest, Created: now()})
	f, err := z.Create(backupInfo)
	if err != nil {
		return err
	}
	if _, err := f.Write(b); err != nil {
		return err
	}
	add := func(src, name string) error {
		in, err := os.Open(src)
		if err != nil {
			return err
		}
		defer in.Close()
		st, err := in.Stat()
		if err != nil {
			return err
		}
		h := &zip.FileHeader{Name: name, Method: zip.Deflate, Modified: st.ModTime()}
		out, err := z.CreateHeader(h)
		if err != nil {
			return err
		}
		_, err = io.Copy(out, in)
		return err
	}
	if err := add(snap, DBName); err != nil {
		return err
	}
	for _, d := range []string{FilesDir, ThumbsDir} {
		root := filepath.Join(s.dir, d)
		err := filepath.WalkDir(root, func(p string, e os.DirEntry, err error) error {
			if err != nil || e.IsDir() || strings.HasPrefix(e.Name(), ".yukleniyor-") {
				return err
			}
			rel, err := filepath.Rel(s.dir, p)
			if err != nil {
				return err
			}
			return add(p, filepath.ToSlash(rel))
		})
		if err != nil {
			return err
		}
	}
	return z.Close()
}

// Restore bir yedek zip'ini geri yükler. Mevcut veriler silinmez, yedekler klasörüne taşınır.
func (s *Store) Restore(zipPath string) error {
	z, err := zip.OpenReader(zipPath)
	if err != nil {
		return bad("Bu dosya bir Partpit yedeği değil.")
	}
	defer z.Close()
	var bi info
	okDB := false
	for _, f := range z.File {
		switch f.Name {
		case backupInfo:
			r, err := f.Open()
			if err != nil {
				return bad("Yedek dosyası bozuk.")
			}
			err = json.NewDecoder(io.LimitReader(r, 1<<16)).Decode(&bi)
			r.Close()
			if err != nil {
				return bad("Yedek dosyası bozuk.")
			}
		case DBName:
			okDB = true
		}
	}
	if bi.App != "atolyem" || !okDB {
		return bad("Bu dosya bir Partpit yedeği değil.")
	}
	if bi.Schema > schemaLatest {
		return bad("Bu yedek uygulamanın daha yeni bir sürümünden. Önce uygulamayı güncelle.")
	}

	stage, err := os.MkdirTemp(s.dir, ".geri-yukleme-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	for _, f := range z.File {
		if f.FileInfo().IsDir() || f.Name == backupInfo {
			continue
		}
		name := path.Clean(f.Name)
		if name != DBName && !strings.HasPrefix(name, FilesDir+"/") && !strings.HasPrefix(name, ThumbsDir+"/") {
			continue
		}
		if !filepath.IsLocal(filepath.FromSlash(name)) {
			return bad("Yedek dosyası bozuk.")
		}
		dst := filepath.Join(stage, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return err
		}
		if err := extract(f, dst); err != nil {
			return bad("Yedek açılamadı: %v", err)
		}
	}
	for _, d := range []string{FilesDir, ThumbsDir} {
		if err := os.MkdirAll(filepath.Join(stage, d), 0o755); err != nil {
			return err
		}
	}
	// Yedekteki veritabanı sağlam mı?
	test, err := openDB(filepath.Join(stage, DBName))
	if err != nil {
		return bad("Yedekteki veritabanı açılamadı.")
	}
	var ok string
	err = test.QueryRow(`PRAGMA quick_check`).Scan(&ok)
	test.Close()
	if err != nil || ok != "ok" {
		return bad("Yedekteki veritabanı bozuk.")
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	old := filepath.Join(s.dir, BackupsDir, "geri-yukleme-oncesi-"+time.Now().Format("2006-01-02_15-04-05"))
	if err := os.MkdirAll(old, 0o755); err != nil {
		return err
	}
	if err := s.db.Close(); err != nil {
		return err
	}
	parts := []string{DBName, FilesDir, ThumbsDir}
	moved := []string{}
	swap := func() error {
		for _, p := range parts {
			if err := os.Rename(filepath.Join(s.dir, p), filepath.Join(old, p)); err != nil && !errors.Is(err, os.ErrNotExist) {
				return conflict("Şu anki veriler taşınamadı. Uygulamadan açtığın dosyaları kapatıp yeniden dene.")
			}
			moved = append(moved, p)
		}
		for _, p := range parts {
			if err := os.Rename(filepath.Join(stage, p), filepath.Join(s.dir, p)); err != nil {
				return fmt.Errorf(dil.T("yedek yerine konamadı: %w"), err)
			}
		}
		return nil
	}
	serr := swap()
	if serr != nil {
		for _, p := range moved { // eski hale dön
			if _, err := os.Stat(filepath.Join(old, p)); err == nil {
				os.RemoveAll(filepath.Join(s.dir, p))
				os.Rename(filepath.Join(old, p), filepath.Join(s.dir, p))
			}
		}
		os.Remove(old)
	}
	db, err := openDB(filepath.Join(s.dir, DBName))
	if err != nil {
		return err
	}
	s.db = db
	applyLang(db)
	if err := s.applySide(); err != nil {
		return errors.Join(serr, err)
	}
	return serr
}

func extract(f *zip.File, dst string) error {
	r, err := f.Open()
	if err != nil {
		return err
	}
	defer r.Close()
	w, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(w, r); err != nil {
		w.Close()
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return os.Chtimes(dst, time.Now(), f.Modified)
}

var _ = sql.ErrNoRows
