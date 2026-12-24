// Package store, Partpit'in yerel veri katmanıdır: tek bir SQLite dosyası ve
// yanındaki "dosyalar" klasörü. Stok miktarı yalnızca hareket kaydıyla değişir;
// items.qty her zaman o malzemenin movements.qty toplamına eşittir.
package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Lrnoxium/partpit/dil"
	"github.com/ncruces/go-sqlite3"
	"github.com/ncruces/go-sqlite3/driver"
	"github.com/ncruces/go-sqlite3/vfs"
)

const (
	DBName       = "atolyem.db"
	FilesDir     = "dosyalar"
	ThumbsDir    = "kucuk-resimler"
	BackupsDir   = "yedekler"
	schemaLatest = 3
)

// UserError, arayüzde olduğu gibi gösterilebilecek bir hatadır.
type UserError struct {
	Msg    string
	Status int
}

func (e *UserError) Error() string { return e.Msg }

func bad(format string, a ...any) error {
	return &UserError{Msg: fmt.Sprintf(dil.T(format), a...), Status: 400}
}
func notFound(what string) error {
	return &UserError{Msg: fmt.Sprintf(dil.T("%s bulunamadı. Silinmiş olabilir."), dil.T(what)), Status: 404}
}
func conflict(format string, a ...any) error {
	return &UserError{Msg: fmt.Sprintf(dil.T(format), a...), Status: 409}
}

// Store veritabanını ve dosya klasörünü birlikte yönetir.
type Store struct {
	dir string
	mu  sync.RWMutex // geri yükleme sırasında db değişir
	wr  sync.Mutex   // yazma işlemleri sırayla
	db  *sql.DB

	phone bool // damga tarafı, bkz. SetSide

	changes  atomic.Int64 // her yazmada artar; eşitleme "değişti mi" diye buna bakar
	fpAt     int64
	fp       string
	fpMu     sync.Mutex
	OnChange func()                  // yazma bittikten sonra çağrılır
	Trash    func(path string) error // silinen dosyalar için Geri Dönüşüm Kutusu
}

// Open veri klasörünü hazırlar, şemayı günceller ve açar.
func Open(dir string) (*Store, error) {
	for _, d := range []string{dir, filepath.Join(dir, FilesDir), filepath.Join(dir, ThumbsDir), filepath.Join(dir, BackupsDir)} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return nil, fmt.Errorf(dil.T("veri klasörü oluşturulamadı: %w"), err)
		}
	}
	// Yarım kalmış yükleme ve geri yüklemelerin artıkları
	for _, pat := range []string{filepath.Join(FilesDir, ".yukleniyor-*"), ".geri-yukleme-*"} {
		old, _ := filepath.Glob(filepath.Join(dir, pat))
		for _, p := range old {
			os.RemoveAll(p)
		}
	}
	path := filepath.Join(dir, DBName)
	if err := backupBeforeUpgrade(path, filepath.Join(dir, BackupsDir)); err != nil {
		return nil, fmt.Errorf(dil.T("yükseltme öncesi yedek alınamadı: %w"), err)
	}
	db, err := openDB(path)
	if err != nil {
		return nil, err
	}
	s := &Store{dir: dir, db: db}
	if err := s.scanFiles(); err != nil {
		db.Close()
		return nil, err
	}
	applyLang(db)
	return s, nil
}

// applyLang hata iletilerini ve Excel çıktısını ayarlardaki dile geçirir. Dil henüz seçilmemişse cihazınki kalır.
func applyLang(q querier) {
	var l string
	if q.QueryRow(`SELECT value FROM settings WHERE key='lang'`).Scan(&l) == nil && l != "" {
		dil.Set(l)
	}
}

// plainVFS yolu olduğu gibi kullanır. Varsayılanı sembolik bağları çözmek için her üst klasörü
// listelemeye çalışıyor; bazı sürücülerde ve kısıtlı klasörlerde bu açılışı engelliyor.
type plainVFS struct{ vfs.VFSFilename }

func (plainVFS) FullPathname(p string) (string, error) { return filepath.Abs(p) }

// Telefonların F2FS diskindeki "atomik yazma" çağrıları üreticiden üreticiye değişir;
// Android'de her yerde aynı davranan geri alma günlüğü kullanılır.
type plainFile struct{ vfs.File }

func (f plainFile) DeviceCharacteristics() vfs.DeviceCharacteristic {
	return f.File.DeviceCharacteristics() &^ vfs.IOCAP_BATCH_ATOMIC
}

func (v plainVFS) OpenFilename(name *vfs.Filename, flags vfs.OpenFlag) (vfs.File, vfs.OpenFlag, error) {
	f, out, err := v.VFSFilename.OpenFilename(name, flags)
	if err == nil && runtime.GOOS == "android" {
		f = plainFile{f}
	}
	return f, out, err
}

func init() { vfs.Register("atolyem", plainVFS{vfs.Find("os").(vfs.VFSFilename)}) }

func dsn(path string) string {
	p := (&url.URL{Path: filepath.ToSlash(path)}).EscapedPath()
	if strings.HasPrefix(p, "//") { // ağ klasörü: \\sunucu\pay
		p = "//" + p
	}
	return "file:" + p + "?vfs=atolyem"
}

func openDB(path string) (*sql.DB, error) {
	db, err := driver.Open(dsn(path), func(c *sqlite3.Conn) error {
		return c.Exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=8000; PRAGMA synchronous=FULL;`)
	})
	if err != nil {
		return nil, fmt.Errorf(dil.T("veritabanı açılamadı: %w"), err)
	}
	db.SetMaxOpenConns(1)
	if err := migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func (s *Store) Dir() string { return s.dir }

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.db.Close()
}

// tx bir yazma işlemini tek parça halinde yürütür: ya hepsi olur ya hiçbiri.
func (s *Store) tx(fn func(tx *sql.Tx) error) error {
	s.mu.RLock()
	defer s.mu.RUnlock()
	s.wr.Lock()
	defer s.wr.Unlock()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		tx.Rollback()
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.changed()
	return nil
}

func (s *Store) changed() {
	s.changes.Add(1)
	if s.OnChange != nil {
		go s.OnChange()
	}
}

func (s *Store) view(fn func(q querier) error) error {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return fn(s.db)
}

type querier interface {
	Query(string, ...any) (*sql.Rows, error)
	QueryRow(string, ...any) *sql.Row
	Exec(string, ...any) (sql.Result, error)
}

// ---------------------------------------------------------------- şema

const schemaV1 = `
CREATE TABLE settings(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE categories(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'box',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE folders(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE projects(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('planned','active','paused','done')),
  started_on TEXT NOT NULL,
  finished_on TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE items(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  part_no TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL DEFAULT 0 CHECK(qty >= 0),
  unit TEXT NOT NULL DEFAULT 'adet',
  min_qty REAL NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  supplier TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  photo_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  recorded_on TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX items_category ON items(category_id);
CREATE TABLE movements(
  id INTEGER PRIMARY KEY,
  batch TEXT NOT NULL DEFAULT '',
  item_id INTEGER NOT NULL REFERENCES items(id),
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  project_name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK(kind IN ('in','spend','return','adjust')),
  qty REAL NOT NULL,
  unit_price REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX movements_item ON movements(item_id);
CREATE INDEX movements_project ON movements(project_id);
CREATE INDEX movements_batch ON movements(batch);
CREATE TABLE cart(
  item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  qty REAL NOT NULL CHECK(qty > 0),
  added_at TEXT NOT NULL
);
CREATE TABLE files(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'file' CHECK(kind IN ('file','photo')),
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX files_project ON files(project_id);
CREATE INDEX files_item ON files(item_id);
`

// DefaultCategories ilk açılışta gelen kategorilerdir; simgeler devre şeması sembolleridir.
var DefaultCategories = []Category{
	{Name: "Direnç", Icon: "resistor"},
	{Name: "Kondansatör", Icon: "capacitor"},
	{Name: "Bobin ve trafo", Icon: "inductor"},
	{Name: "Diyot ve LED", Icon: "led"},
	{Name: "Transistör ve MOSFET", Icon: "transistor"},
	{Name: "Entegre", Icon: "opamp"},
	{Name: "Kart ve mikrodenetleyici", Icon: "cpu"},
	{Name: "Sensör", Icon: "sensor"},
	{Name: "Kablosuz modül", Icon: "antenna"},
	{Name: "Motor ve sürücü", Icon: "motor"},
	{Name: "Güç ve pil", Icon: "battery"},
	{Name: "Anahtar ve röle", Icon: "relay"},
	{Name: "Ekran", Icon: "display"},
	{Name: "Konnektör ve kablo", Icon: "plug"},
	{Name: "Mekanik ve vida", Icon: "mechanic"},
	{Name: "Sarf malzemesi", Icon: "supply"},
	{Name: "Diğer", Icon: "box"},
}

var defaultFolders = []string{"Şemalar", "Kodlar", "Datasheet", "3D modeller", "Belgeler", "Fotoğraflar"}

func migrate(db *sql.DB) error {
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		return fmt.Errorf(dil.T("veritabanı okunamadı: %w"), err)
	}
	if v > schemaLatest {
		return errors.New(dil.T("bu veriler uygulamanın daha yeni bir sürümüyle oluşturulmuş; önce uygulamayı güncelle"))
	}
	fresh := v == 0
	if fresh {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if _, err := tx.Exec(schemaV1); err != nil {
			return fmt.Errorf(dil.T("veritabanı kurulamadı: %w"), err)
		}
		for i, c := range DefaultCategories {
			if _, err := tx.Exec(`INSERT INTO categories(name,icon,position) VALUES(?,?,?)`, c.Name, c.Icon, i+1); err != nil {
				return err
			}
		}
		for i, f := range defaultFolders {
			if _, err := tx.Exec(`INSERT INTO folders(name,position) VALUES(?,?)`, f, i+1); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`PRAGMA user_version=1`); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		v = 1
	}
	if v == 1 {
		if err := migrate2(db, fresh); err != nil {
			return fmt.Errorf(dil.T("kayıtlar yeni sürüme yükseltilemedi: %w"), err)
		}
		v = 2
	}
	if v == 2 {
		if err := migrate3(db); err != nil {
			return fmt.Errorf(dil.T("kayıtlar yeni sürüme yükseltilemedi: %w"), err)
		}
	}
	if err := addSide(db); err != nil {
		return fmt.Errorf(dil.T("kayıtlar yeni sürüme yükseltilemedi: %w"), err)
	}
	return nil
}

// ---------------------------------------------------------------- yardımcılar

func now() string   { return time.Now().Format("2006-01-02T15:04:05Z07:00") }
func today() string { return time.Now().Format("2006-01-02") }

// round3 miktarları üç, round6 fiyatları altı basamağa yuvarlar; böylece
// 0,1+0,2 gibi toplamlar stok karşılaştırmalarını bozmaz.
func round3(f float64) float64 { return math.Round(f*1e3) / 1e3 }
func round6(f float64) float64 { return math.Round(f*1e6) / 1e6 }

func validNumber(f float64) bool { return !math.IsNaN(f) && !math.IsInf(f, 0) && math.Abs(f) < 1e12 }

func newBatch() string {
	b := make([]byte, 8)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func clean(s string) string { return strings.TrimSpace(s) }

// day "2026-12-23" biçimini doğrular; boşsa bugünü verir.
func day(s string) (string, error) {
	s = clean(s)
	if s == "" {
		return today(), nil
	}
	if _, err := time.Parse("2006-01-02", s); err != nil {
		return "", bad("Tarih anlaşılamadı: %s", s)
	}
	return s, nil
}

// atDay hareketin zamanını seçilen güne taşır; bugünse saati de korur.
func atDay(d string) string {
	if d == today() {
		return now()
	}
	t, err := time.ParseInLocation("2006-01-02", d, time.Local)
	if err != nil {
		return now()
	}
	return t.Add(12 * time.Hour).Format("2006-01-02T15:04:05Z07:00")
}

func fmtQty(q float64) string {
	s := fmt.Sprintf("%.3f", q)
	s = strings.TrimRight(strings.TrimRight(s, "0"), ".")
	if dil.English() {
		return s
	}
	return strings.Replace(s, ".", ",", 1)
}
