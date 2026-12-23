package store

import (
	"crypto/sha1"
	"database/sql"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/ncruces/go-sqlite3/driver"
)

// Sürüm 2: telefon ve bilgisayar aynı kayıtları paylaşabilsin diye her satır ortak bir kimlik (uid)
// ve son değişiklik damgası (mt, milisaniye) taşır. Damgaları tetikleyiciler yazar; uygulama kodunun
// geri kalanı bunları bilmek zorunda değildir. Silinen satırlar "tombs" tablosunda iz bırakır.
//
// clock.last hiçbir zaman geri gitmez: saati geri kalmış bir cihazda yapılan değişiklik bile
// daha önce görülen değişikliklerden yeni sayılır.

type tableSpec struct {
	name  string
	cols  []string          // eşitlenen sütunlar
	refs  map[string]string // başka satırı gösteren sütunlar
	watch []string          // değişince damgayı yenileyen sütunlar
}

var synced = []tableSpec{
	{name: "categories", cols: []string{"name", "icon", "position"}},
	{name: "folders", cols: []string{"name", "position"}},
	{name: "projects", cols: []string{"name", "description", "notes", "status", "started_on", "finished_on", "created_at", "updated_at"},
		watch: []string{"name", "description", "notes", "status", "started_on", "finished_on"}},
	{name: "items", cols: []string{"name", "category_id", "part_no", "unit", "min_qty", "unit_price", "location", "supplier", "link", "notes", "photo_id", "recorded_on", "created_at", "updated_at", "deleted_at", "type", "specs"},
		refs:  map[string]string{"category_id": "categories", "photo_id": "files"},
		watch: []string{"name", "category_id", "part_no", "unit", "min_qty", "unit_price", "location", "supplier", "link", "notes", "photo_id", "recorded_on", "deleted_at", "type", "specs"}},
	{name: "files", cols: []string{"name", "size", "mime", "kind", "folder_id", "project_id", "item_id", "note", "created_at", "cmt"},
		refs:  map[string]string{"folder_id": "folders", "project_id": "projects", "item_id": "items"},
		watch: []string{"name", "kind", "folder_id", "project_id", "item_id", "note", "cmt"}},
	{name: "movements", cols: []string{"batch", "item_id", "project_id", "project_name", "kind", "qty", "unit_price", "note", "at", "ct"},
		refs:  map[string]string{"item_id": "items", "project_id": "projects"},
		watch: []string{"unit_price", "note", "at"}},
}

// Bilgisayar çift, telefon tek damga verir (clock.side). İki cihaz aynı satırı aynı anda değiştirse bile
// damgalar eşit çıkmaz; eşit çıksaydı ikisi de kendi hâlini doğru sanardı.
const tick = `UPDATE clock SET last=(SELECT m+(m+side)%2 FROM (SELECT max(CAST(unixepoch('subsec')*1000 AS INTEGER),last+1) AS m));`

// addSide 1.2 ve öncesinden gelen veritabanına damga tarafını ekler. Veri biçimi değişmediği için sürüm numarası artmaz.
func addSide(db *sql.DB) error {
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('clock') WHERE name='side'`).Scan(&n); err != nil || n > 0 {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`ALTER TABLE clock ADD COLUMN side INTEGER NOT NULL DEFAULT 0`); err != nil {
		return err
	}
	for _, t := range synced {
		if _, err := tx.Exec(dropTriggers(t) + triggers(t)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func dropTriggers(t tableSpec) string {
	return strings.ReplaceAll(`DROP TRIGGER {T}_ai; DROP TRIGGER {T}_au; DROP TRIGGER {T}_ad; DROP INDEX {T}_uid;`, "{T}", t.name)
}

// SetSide bu cihazın telefon mu bilgisayar mı olduğunu bildirir. Yedekten dönünce yeniden uygulanır.
func (s *Store) SetSide(phone bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.phone = phone
	return s.applySide()
}

func (s *Store) applySide() error {
	side := 0
	if s.phone {
		side = 1
	}
	_, err := s.db.Exec(`UPDATE clock SET side=? WHERE side<>?`, side, side)
	return err
}

func triggers(t tableSpec) string {
	w := t.watch
	if w == nil {
		w = t.cols
	}
	extra := ""
	if t.name == "movements" {
		extra = `,ct=CASE WHEN ct=0 THEN (SELECT last FROM clock) ELSE ct END`
	}
	return strings.NewReplacer("{T}", t.name, "{W}", strings.Join(w, ","), "{TICK}", tick, "{X}", extra).Replace(`
CREATE TRIGGER {T}_ai AFTER INSERT ON {T} WHEN NEW.mt=0 AND (SELECT paused FROM clock)=0 BEGIN
  {TICK}
  UPDATE {T} SET uid=CASE WHEN uid='' THEN lower(hex(randomblob(8))) ELSE uid END, mt=(SELECT last FROM clock){X} WHERE id=NEW.id;
END;
CREATE TRIGGER {T}_au AFTER UPDATE OF {W} ON {T} WHEN NEW.mt=OLD.mt AND NEW.mt<>0 AND (SELECT paused FROM clock)=0 BEGIN
  {TICK}
  UPDATE {T} SET mt=(SELECT last FROM clock) WHERE id=NEW.id;
END;
CREATE TRIGGER {T}_ad AFTER DELETE ON {T} WHEN OLD.uid<>'' AND (SELECT paused FROM clock)=0 BEGIN
  {TICK}
  INSERT INTO tombs(tbl,uid,mt) VALUES('{T}',OLD.uid,(SELECT last FROM clock)) ON CONFLICT(tbl,uid) DO UPDATE SET mt=excluded.mt;
END;
CREATE UNIQUE INDEX {T}_uid ON {T}(uid) WHERE uid<>'';
`)
}

// fixedUID ilk açılışta gelen kategori ve klasörlere her cihazda aynı kimliği verir;
// böylece iki cihaz bağlanınca "Direnç" iki kez görünmez.
func fixedUID(table, name string) string {
	h := sha1.Sum([]byte(table + ":" + name))
	return "0" + hex.EncodeToString(h[:])[:15]
}

func migrate2(db *sql.DB, fresh bool) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	run := func(q string, a ...any) error { _, err := tx.Exec(q, a...); return err }

	if err := addSpecs(tx); err != nil {
		return err
	}
	if err := run(`CREATE TABLE clock(id INTEGER PRIMARY KEY CHECK(id=1), last INTEGER NOT NULL, paused INTEGER NOT NULL DEFAULT 0, side INTEGER NOT NULL DEFAULT 0);
		INSERT INTO clock(id,last) VALUES(1,1);
		CREATE TABLE tombs(tbl TEXT NOT NULL, uid TEXT NOT NULL, mt INTEGER NOT NULL, PRIMARY KEY(tbl,uid)) WITHOUT ROWID;`); err != nil {
		return err
	}
	for _, t := range synced {
		if err := run(`ALTER TABLE ` + t.name + ` ADD COLUMN uid TEXT NOT NULL DEFAULT '';
			ALTER TABLE ` + t.name + ` ADD COLUMN mt INTEGER NOT NULL DEFAULT 0;`); err != nil {
			return err
		}
	}
	if err := run(`ALTER TABLE movements ADD COLUMN ct INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE files ADD COLUMN cmt INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE files ADD COLUMN lcmt INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE files ADD COLUMN want INTEGER NOT NULL DEFAULT 0;
		UPDATE movements SET ct=id;`); err != nil {
		return err
	}

	// Yeni kurulumda hazır gelen satırlar en eski damgayı alır: diğer cihazdaki her değişiklik onlardan yenidir.
	stamp := time.Now().UnixMilli()
	if fresh {
		stamp = 1
	}
	defaults := map[string][]string{"folders": defaultFolders}
	for _, c := range DefaultCategories {
		defaults["categories"] = append(defaults["categories"], c.Name)
	}
	for table, names := range defaults {
		for _, n := range names {
			uid := fixedUID(table, n)
			res, err := tx.Exec(`UPDATE `+table+` SET uid=? WHERE id=(SELECT min(id) FROM `+table+` WHERE name=? AND uid='')`, uid, n)
			if err != nil {
				return err
			}
			if k, _ := res.RowsAffected(); k == 0 { // kullanıcı silmiş ya da adını değiştirmiş
				if err := run(`INSERT INTO tombs(tbl,uid,mt) VALUES(?,?,?)`, table, uid, stamp); err != nil {
					return err
				}
			}
		}
	}
	for _, t := range synced {
		if err := run(`UPDATE `+t.name+` SET uid=CASE WHEN uid='' THEN lower(hex(randomblob(8))) ELSE uid END, mt=?`, stamp); err != nil {
			return err
		}
	}
	if err := run(`UPDATE clock SET last=?`, stamp); err != nil {
		return err
	}
	for _, t := range synced {
		if err := run(triggers(t)); err != nil {
			return err
		}
	}
	// Birim fiyat artık hareketlerden yeniden hesaplanabilir olmalı. Elle değiştirilmiş eski fiyatlar
	// için hareketlere bir "fiyat düzeltmesi" işareti eklenir.
	items, err := listItems(tx)
	if err != nil {
		return err
	}
	for _, it := range items {
		_, price, known, err := replay(tx, it.ID)
		if err != nil {
			return err
		}
		if known && price != it.UnitPrice {
			if err := markPrice(tx, it.ID, it.UnitPrice); err != nil {
				return err
			}
		}
	}
	if err := run(`PRAGMA user_version=2`); err != nil {
		return err
	}
	return tx.Commit()
}

// backupBeforeUpgrade eski sürümün veritabanını yükseltmeden önce kenara kopyalar.
func backupBeforeUpgrade(path, dir string) error {
	if st, err := os.Stat(path); err != nil || st.Size() == 0 {
		return nil // ilk kurulum
	}
	db, err := driver.Open(dsn(path))
	if err != nil {
		return err
	}
	defer db.Close()
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil || v == 0 || v >= schemaLatest {
		return nil // bozuksa hatayı asıl açılış bildirsin
	}
	_, err = db.Exec(`VACUUM INTO ?`, filepath.Join(dir, "yukseltme-oncesi-"+time.Now().Format("2006-01-02_15-04-05")+".db"))
	return err
}

func markPrice(tx *sql.Tx, item int64, price float64) error {
	_, err := tx.Exec(`INSERT INTO movements(item_id,kind,qty,unit_price,note,at) VALUES(?,'adjust',0,?,'Fiyat düzeltmesi',?)`, item, price, now())
	return err
}

// replay bir malzemenin stoğunu ve ortalama birim fiyatını hareketlerinden yeniden hesaplar.
// known=false ise hareketlerde fiyat bilgisi yoktur ve malzemedeki fiyat geçerlidir.
func replay(q querier, item int64) (qty, price float64, known bool, err error) {
	rows, err := q.Query(`SELECT kind,qty,unit_price FROM movements WHERE item_id=? ORDER BY ct,uid`, item)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var n, p float64
		if err = rows.Scan(&kind, &n, &p); err != nil {
			return
		}
		switch {
		case kind == "in" || kind == "return":
			total := round3(qty + n)
			if qty > 0 && total > 0 {
				price = round6((qty*price + n*p) / total)
			} else {
				price = p
			}
			qty, known = total, true
		case kind == "adjust" && n == 0:
			price, known = p, true
		default:
			if kind == "adjust" && !known {
				price = p
			}
			qty = round3(qty + n)
		}
	}
	err = rows.Err()
	return
}
