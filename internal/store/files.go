package store

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Lrnoxium/partpit/dil"
)

type Folder struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Position int    `json:"position"`
}

type File struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Size      int64  `json:"size"`
	Mime      string `json:"mime"`
	Kind      string `json:"kind"` // file | photo
	FolderID  *int64 `json:"folderId"`
	ProjectID *int64 `json:"projectId"`
	ItemID    *int64 `json:"itemId"`
	Note      string `json:"note"`
	CreatedAt string `json:"createdAt"`
	HasThumb  bool   `json:"hasThumb"`
	Missing   bool   `json:"missing"` // bu cihazda içeriği yok
	Wanted    bool   `json:"wanted"`  // büyük dosya bu cihaza istendi
}

type FileInput struct {
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	FolderID  *int64 `json:"folderId"`
	ProjectID *int64 `json:"projectId"`
	ItemID    *int64 `json:"itemId"`
	Note      string `json:"note"`
}

const fileCols = `id,name,size,mime,kind,folder_id,project_id,item_id,note,created_at,want`

func scanFile(r interface{ Scan(...any) error }) (File, error) {
	var f File
	err := r.Scan(&f.ID, &f.Name, &f.Size, &f.Mime, &f.Kind, &f.FolderID, &f.ProjectID, &f.ItemID, &f.Note, &f.CreatedAt, &f.Wanted)
	return f, err
}

func (s *Store) fileDir(id int64) string {
	return filepath.Join(s.dir, FilesDir, fmt.Sprintf("%06d", id))
}
func (s *Store) thumbPath(id int64) string {
	return filepath.Join(s.dir, ThumbsDir, fmt.Sprintf("%06d.webp", id))
}

func getFile(q querier, id int64) (File, error) {
	f, err := scanFile(q.QueryRow(`SELECT `+fileCols+` FROM files WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return f, notFound("Dosya")
	}
	return f, err
}

func (s *Store) listFiles(q querier) ([]File, error) {
	rows, err := q.Query(`SELECT ` + fileCols + ` FROM files ORDER BY created_at DESC,id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []File{}
	for rows.Next() {
		f, err := scanFile(rows)
		if err != nil {
			return nil, err
		}
		// Dosya dışarıda düzenlenmiş olabilir: boyutu diskten tazele.
		if st, err := os.Stat(filepath.Join(s.fileDir(f.ID), f.Name)); err == nil {
			f.Size = st.Size()
		} else {
			f.Missing = true
		}
		if _, err := os.Stat(s.thumbPath(f.ID)); err == nil {
			f.HasThumb = true
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

var reservedNames = map[string]bool{"CON": true, "PRN": true, "AUX": true, "NUL": true,
	"COM1": true, "COM2": true, "COM3": true, "COM4": true, "COM5": true, "COM6": true, "COM7": true, "COM8": true, "COM9": true,
	"LPT1": true, "LPT2": true, "LPT3": true, "LPT4": true, "LPT5": true, "LPT6": true, "LPT7": true, "LPT8": true, "LPT9": true}

// SafeName dosya adını Windows'un kabul edeceği hale getirir; Türkçe harfler korunur.
func SafeName(name string) string {
	name = strings.ToValidUTF8(name, "_")
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimRight(strings.TrimSpace(name), ". ")
	if name == "" {
		name = "dosya"
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	if len([]rune(ext)) > 16 {
		base, ext = name, ""
	}
	if r := []rune(base); len(r) > 110 {
		base = strings.TrimSpace(string(r[:110]))
	}
	for len(base)+len(ext) > 220 {
		_, n := utf8.DecodeLastRuneInString(base)
		base = base[:len(base)-n]
	}
	if reservedNames[strings.ToUpper(strings.SplitN(base, ".", 2)[0])] {
		base = "_" + base
	}
	return base + ext
}

func checkLinks(q querier, in FileInput) error {
	for _, c := range []struct {
		id    *int64
		table string
		label string
	}{{in.FolderID, "folders", "Klasör"}, {in.ProjectID, "projects", "Proje"}, {in.ItemID, "items", "Malzeme"}} {
		if c.id == nil {
			continue
		}
		var n int
		if err := q.QueryRow(`SELECT count(*) FROM `+c.table+` WHERE id=?`, *c.id).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return notFound(c.label)
		}
	}
	return nil
}

// AddFile akıştan okur, diske yazar ve kaydeder. Yarım kalan yükleme iz bırakmaz.
func (s *Store) AddFile(r io.Reader, in FileInput) (File, error) {
	in.Name = SafeName(in.Name)
	if in.Kind != "photo" {
		in.Kind = "file"
	}
	// Önce geçici dosyaya yaz: büyük dosyada veritabanı kilitli kalmaz.
	tmp, err := os.CreateTemp(filepath.Join(s.dir, FilesDir), ".yukleniyor-*")
	if err != nil {
		return File{}, fmt.Errorf("dosya kaydedilemedi: %w", err)
	}
	defer os.Remove(tmp.Name())
	size, err := io.Copy(tmp, r)
	if err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return File{}, fmt.Errorf("dosya kaydedilemedi: %w", err)
	}

	var out File
	err = s.tx(func(tx *sql.Tx) error {
		if err := checkLinks(tx, in); err != nil {
			return err
		}
		mark := time.Now().Truncate(time.Millisecond)
		if err := os.Chtimes(tmp.Name(), mark, mark); err != nil {
			return err
		}
		res, err := tx.Exec(`INSERT INTO files(name,size,mime,kind,folder_id,project_id,item_id,note,created_at,cmt,lcmt) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
			in.Name, size, MimeOf(in.Name), in.Kind, in.FolderID, in.ProjectID, in.ItemID, clean(in.Note), now(), mark.UnixMilli(), mark.UnixMilli())
		if err != nil {
			return err
		}
		id, _ := res.LastInsertId()
		dir := s.fileDir(id)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		if err := os.Rename(tmp.Name(), filepath.Join(dir, in.Name)); err != nil {
			os.Remove(dir)
			return fmt.Errorf(dil.T("dosya yerine taşınamadı: %w"), err)
		}
		out, err = getFile(tx, id)
		return err
	})
	return out, err
}

// SaveThumb arayüzün ürettiği küçük resmi saklar.
func (s *Store) SaveThumb(id int64, r io.Reader) error {
	data, err := io.ReadAll(io.LimitReader(r, 4<<20))
	if err != nil || len(data) == 0 {
		return err
	}
	return os.WriteFile(s.thumbPath(id), data, 0o644)
}

func (s *Store) ThumbPath(id int64) (string, bool) {
	p := s.thumbPath(id)
	_, err := os.Stat(p)
	return p, err == nil
}

// FilePath kayıtlı dosyanın diskteki yerini verir.
func (s *Store) FilePath(id int64) (File, string, error) {
	var f File
	err := s.view(func(q querier) (err error) { f, err = getFile(q, id); return })
	if err != nil {
		return f, "", err
	}
	p := filepath.Join(s.fileDir(id), f.Name)
	if _, err := os.Stat(p); err != nil {
		return f, p, &UserError{Msg: fmt.Sprintf(dil.T("“%s” veri klasöründe bulunamadı. Taşınmış ya da silinmiş olabilir."), f.Name), Status: 410}
	}
	return f, p, nil
}

func (s *Store) UpdateFile(id int64, in FileInput) (File, error) {
	in.Name = SafeName(in.Name)
	var out File
	err := s.tx(func(tx *sql.Tx) error {
		old, err := getFile(tx, id)
		if err != nil {
			return err
		}
		if err := checkLinks(tx, in); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE files SET name=?,mime=?,folder_id=?,project_id=?,item_id=?,note=? WHERE id=?`,
			in.Name, MimeOf(in.Name), in.FolderID, in.ProjectID, in.ItemID, clean(in.Note), id); err != nil {
			return err
		}
		if in.Name != old.Name {
			if err := s.renameContent(id, old.Name, in.Name); err != nil {
				return conflict("Dosyanın adı değiştirilemedi. Başka bir programda açıksa kapatıp yeniden dene.")
			}
		}
		out, err = getFile(tx, id)
		return err
	})
	return out, err
}

// DeleteFile kaydı siler; diskteki dosya için trash (Geri Dönüşüm Kutusu) denenir, olmazsa kalıcı silinir.
func (s *Store) DeleteFile(id int64, trash func(string) error) error {
	var f File
	if err := s.view(func(q querier) (err error) { f, err = getFile(q, id); return }); err != nil {
		return err
	}
	if err := s.removeContent(id, f.Name, f.Kind, trash); err != nil {
		return err
	}
	return s.tx(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM files WHERE id=?`, id)
		return err
	})
}

func (s *Store) removeContent(id int64, name, kind string, trash func(string) error) error {
	path := filepath.Join(s.fileDir(id), name)
	if _, err := os.Stat(path); err == nil {
		if trash != nil && kind != "photo" {
			trash(path) // olmazsa aşağıda kalıcı silinir
		}
		if _, err := os.Stat(path); err == nil {
			if err := os.Remove(path); err != nil {
				return conflict("“%s” silinemedi. Başka bir programda açıksa kapatıp yeniden dene.", name)
			}
		}
	}
	os.Remove(s.fileDir(id))
	os.Remove(s.thumbPath(id))
	return nil
}

func (s *Store) renameContent(id int64, from, to string) error {
	err := os.Rename(filepath.Join(s.fileDir(id), from), filepath.Join(s.fileDir(id), to))
	if errors.Is(err, os.ErrNotExist) { // içerik bu cihazda yok: ad yalnızca kayıtta değişir
		return nil
	}
	return err
}

// scanFiles diskteki dosyaları kayıtla karşılaştırır: dışarıda düzenlenen dosyanın damgası yenilenir
// (diğer cihaza yeni hali gider), kaybolan dosya "bu cihazda yok" olarak işaretlenir.
func (s *Store) scanFiles() error {
	type row struct {
		id, size, cmt, lcmt int64
		name                string
	}
	var rows []row
	if err := s.view(func(q querier) error {
		r, err := q.Query(`SELECT id,size,cmt,lcmt,name FROM files`)
		if err != nil {
			return err
		}
		defer r.Close()
		for r.Next() {
			var x row
			if err := r.Scan(&x.id, &x.size, &x.cmt, &x.lcmt, &x.name); err != nil {
				return err
			}
			rows = append(rows, x)
		}
		return r.Err()
	}); err != nil {
		return err
	}
	type fix struct {
		id, size, cmt, lcmt int64
		content             bool
	}
	var fixes []fix
	for _, x := range rows {
		p := filepath.Join(s.fileDir(x.id), x.name)
		st, err := os.Stat(p)
		if err != nil {
			if x.lcmt != 0 {
				fixes = append(fixes, fix{id: x.id})
			}
			continue
		}
		disk := st.ModTime().UnixMilli()
		switch {
		case x.lcmt == 0 && x.cmt == 0: // 1.0'dan gelen kayıt
			fixes = append(fixes, fix{x.id, st.Size(), disk, disk, true})
		case x.lcmt == 0: // dosya geri konmuş
			fixes = append(fixes, fix{id: x.id, lcmt: disk})
		case disk-x.lcmt > 2000 || x.lcmt-disk > 2000 || (st.Size() != x.size && x.lcmt == x.cmt):
			at := disk
			if at <= x.cmt { // eski tarihli bir kopyayla değiştirilmiş
				t := time.Now().Truncate(time.Millisecond)
				os.Chtimes(p, t, t)
				at = t.UnixMilli()
			}
			fixes = append(fixes, fix{x.id, st.Size(), at, at, true})
		}
	}
	if len(fixes) == 0 {
		return nil
	}
	return s.tx(func(tx *sql.Tx) error {
		for _, f := range fixes {
			var err error
			if f.content {
				_, err = tx.Exec(`UPDATE files SET size=?,cmt=?,lcmt=? WHERE id=?`, f.size, f.cmt, f.lcmt, f.id)
			} else {
				_, err = tx.Exec(`UPDATE files SET lcmt=? WHERE id=?`, f.lcmt, f.id)
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
}

// WantFile büyük bir dosyanın bu cihaza da indirilmesini ister.
func (s *Store) WantFile(id int64, want bool) error {
	return s.tx(func(tx *sql.Tx) error {
		_, err := tx.Exec(`UPDATE files SET want=? WHERE id=?`, want, id)
		return err
	})
}

func (s *Store) ProjectFileIDs(projectID int64) (ids []int64, err error) {
	err = s.view(func(q querier) error {
		rows, err := q.Query(`SELECT id FROM files WHERE project_id=?`, projectID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				return err
			}
			ids = append(ids, id)
		}
		return rows.Err()
	})
	return
}

// ---------------------------------------------------------------- klasörler

func listFolders(q querier) ([]Folder, error) {
	rows, err := q.Query(`SELECT id,name,position FROM folders ORDER BY position,id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Folder{}
	for rows.Next() {
		var f Folder
		if err := rows.Scan(&f.ID, &f.Name, &f.Position); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *Store) SaveFolder(id int64, name string) (Folder, error) {
	name = clean(name)
	if name == "" {
		return Folder{}, bad("Klasöre bir ad ver.")
	}
	var f Folder
	err := s.tx(func(tx *sql.Tx) error {
		var dup int
		if err := tx.QueryRow(`SELECT count(*) FROM folders WHERE name=? AND id<>?`, name, id).Scan(&dup); err != nil {
			return err
		}
		if dup > 0 {
			return conflict("“%s” adında bir klasör zaten var.", name)
		}
		if id == 0 {
			res, err := tx.Exec(`INSERT INTO folders(name,position) VALUES(?,(SELECT coalesce(max(position),0)+1 FROM folders))`, name)
			if err != nil {
				return err
			}
			id, _ = res.LastInsertId()
		} else if _, err := tx.Exec(`UPDATE folders SET name=? WHERE id=?`, name, id); err != nil {
			return err
		}
		err := tx.QueryRow(`SELECT id,name,position FROM folders WHERE id=?`, id).Scan(&f.ID, &f.Name, &f.Position)
		if errors.Is(err, sql.ErrNoRows) {
			return notFound("Klasör")
		}
		return err
	})
	return f, err
}

func (s *Store) DeleteFolder(id int64) error {
	return s.tx(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM folders WHERE id=?`, id)
		return err
	})
}

// ---------------------------------------------------------------- dosya türü

var mimes = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
	".bmp": "image/bmp", ".svg": "image/svg+xml", ".avif": "image/avif", ".ico": "image/x-icon",
	".pdf": "application/pdf",
	".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
	".zip": "application/zip", ".doc": "application/msword", ".xls": "application/vnd.ms-excel",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

var textExt = map[string]bool{}

func init() {
	for _, e := range strings.Fields(`.txt .md .csv .tsv .json .xml .yaml .yml .ini .cfg .conf .log .toml
		.ino .pde .c .h .cpp .hpp .cc .py .js .ts .html .htm .css .java .cs .go .rs .lua .sh .bat .ps1 .sql
		.gcode .nc .hex .net .cir .spice .lib .kicad_sch .kicad_pcb .kicad_pro .kicad_mod .sch .brd .scad .diff .patch`) {
		textExt[e] = true
	}
}

// MimeOf uzantıya göre türü verir. Kod ve metin dosyaları her zaman düz metindir; böylece
// saklanan bir HTML dosyası uygulamanın içinde çalıştırılamaz.
func MimeOf(name string) string {
	ext := strings.ToLower(filepath.Ext(name))
	if m, ok := mimes[ext]; ok {
		return m
	}
	if textExt[ext] {
		return "text/plain; charset=utf-8"
	}
	return "application/octet-stream"
}
