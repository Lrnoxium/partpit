package store

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Snapshot bir cihazdaki bütün eşitlenen kayıtlardır. Satırlar arası bağlantılar yerel numarayla değil
// ortak kimlikle (uid) yazılır. İki cihaz birbirinin fotoğrafını birleştirince aynı kayda ulaşır.
type Snapshot struct {
	Schema int                  `json:"schema"`
	Tables map[string]TableSnap `json:"tables"`
	Tombs  []Tomb               `json:"tombs"`
}
type TableSnap struct {
	Cols []string            `json:"c"` // ilk ikisi her zaman uid ve mt
	Rows [][]json.RawMessage `json:"r"`
}
type Tomb struct {
	Table string `json:"t"`
	UID   string `json:"u"`
	MT    int64  `json:"m"`
}

// MergeResult birleştirmenin kullanıcıya anlatılacak özeti.
type MergeResult struct {
	Changed  int      `json:"changed"`
	Clamped  []string `json:"clamped"` // iki cihazda birden harcandığı için stoğu eksiye düşen malzemeler
	Conflict bool     `json:"-"`
}

func (t tableSpec) selectSQL() string {
	cols := []string{"x.uid", "x.mt"}
	for _, c := range t.cols {
		if ref := t.refs[c]; ref != "" {
			cols = append(cols, fmt.Sprintf("coalesce((SELECT uid FROM %s WHERE id=x.%s),'')", ref, c))
		} else {
			cols = append(cols, "x."+c)
		}
	}
	return "SELECT " + strings.Join(cols, ",") + " FROM " + t.name + " x ORDER BY x.uid"
}

func (s *Store) Snapshot() (*Snapshot, error) {
	if err := s.scanFiles(); err != nil {
		return nil, err
	}
	snap := &Snapshot{Schema: schemaLatest, Tables: map[string]TableSnap{}, Tombs: []Tomb{}}
	err := s.view(func(q querier) error {
		for _, t := range synced {
			rows, err := q.Query(t.selectSQL())
			if err != nil {
				return err
			}
			ts := TableSnap{Cols: append([]string{"uid", "mt"}, t.cols...), Rows: [][]json.RawMessage{}}
			vals, ptrs := make([]any, len(ts.Cols)), make([]any, len(ts.Cols))
			for i := range vals {
				ptrs[i] = &vals[i]
			}
			for rows.Next() {
				if err := rows.Scan(ptrs...); err != nil {
					rows.Close()
					return err
				}
				out := make([]json.RawMessage, len(vals))
				for i, v := range vals {
					if b, ok := v.([]byte); ok {
						v = string(b)
					}
					if out[i], err = json.Marshal(v); err != nil {
						rows.Close()
						return err
					}
				}
				ts.Rows = append(ts.Rows, out)
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return err
			}
			snap.Tables[t.name] = ts
		}
		rows, err := q.Query(`SELECT tbl,uid,mt FROM tombs ORDER BY tbl,uid`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var t Tomb
			if err := rows.Scan(&t.Table, &t.UID, &t.MT); err != nil {
				return err
			}
			snap.Tombs = append(snap.Tombs, t)
		}
		return rows.Err()
	})
	return snap, err
}

// Fingerprint kayıtların kısa özetidir: iki cihazda aynıysa eşitlenecek bir şey yoktur.
func (s *Store) Fingerprint() (string, error) {
	if err := s.scanFiles(); err != nil {
		return "", err
	}
	s.fpMu.Lock()
	defer s.fpMu.Unlock()
	at := s.changes.Load()
	if s.fp != "" && s.fpAt == at {
		return s.fp, nil
	}
	h := sha256.New()
	err := s.view(func(q querier) error {
		for _, t := range synced {
			rows, err := q.Query(`SELECT uid,mt FROM ` + t.name + ` ORDER BY uid`)
			if err != nil {
				return err
			}
			io.WriteString(h, t.name+"\n")
			for rows.Next() {
				var u string
				var m int64
				if err := rows.Scan(&u, &m); err != nil {
					rows.Close()
					return err
				}
				fmt.Fprintf(h, "%s %d\n", u, m)
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	s.fp, s.fpAt = hex.EncodeToString(h.Sum(nil))[:24], at
	return s.fp, nil
}

type localRow struct{ id, mt int64 }

// Merge karşı cihazın kayıtlarını bu cihaza işler. Aynı satır iki yerde değiştiyse sonradan değişen kazanır.
// Stok, hareketler toplandığı için iki cihazdaki harcamalar ve alışlar üst üste eklenir, kaybolmaz.
func (s *Store) Merge(snap *Snapshot) (*MergeResult, error) {
	if snap.Schema != schemaLatest {
		return nil, bad("İki cihazdaki Partpit sürümü farklı. İkisini de güncelle.")
	}
	res := &MergeResult{Clamped: []string{}}
	type content struct {
		id               int64
		name, kind, from string
	}
	var drop, rename []content

	err := s.tx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE clock SET paused=1`); err != nil {
			return err
		}
		if _, err := tx.Exec(`PRAGMA defer_foreign_keys=ON`); err != nil {
			return err
		}
		local, ids := map[string]map[string]localRow{}, map[string]map[string]int64{}
		for _, t := range synced {
			m, idm := map[string]localRow{}, map[string]int64{}
			rows, err := tx.Query(`SELECT uid,id,mt FROM ` + t.name)
			if err != nil {
				return err
			}
			for rows.Next() {
				var u string
				var r localRow
				if err := rows.Scan(&u, &r.id, &r.mt); err != nil {
					rows.Close()
					return err
				}
				m[u], idm[u] = r, r.id
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return err
			}
			local[t.name], ids[t.name] = m, idm
		}
		tombs := map[string]int64{}
		rows, err := tx.Query(`SELECT tbl,uid,mt FROM tombs`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var t Tomb
			if err := rows.Scan(&t.Table, &t.UID, &t.MT); err != nil {
				rows.Close()
				return err
			}
			tombs[t.Table+"/"+t.UID] = t.MT
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		var maxMT int64
		touched := map[int64]bool{} // stoğu yeniden hesaplanacak malzemeler
		type late struct {
			id  int64
			uid string
		}
		var photos []late         // malzeme -> fotoğraf bağlantısı, dosyalar işlendikten sonra kurulur
		back := map[string]bool{} // bu birleştirmede eklenen satırlar (silinip geri gelenler dahil)

		for _, t := range synced {
			ts, ok := snap.Tables[t.name]
			if !ok {
				return bad("Diğer cihazdan gelen kayıtlar eksik.")
			}
			at := map[string]int{}
			for i, c := range ts.Cols {
				at[c] = i
			}
			for _, c := range append([]string{"uid", "mt"}, t.cols...) {
				if _, ok := at[c]; !ok {
					return bad("Diğer cihazdan gelen kayıtlar eksik (%s.%s).", t.name, c)
				}
			}
			for _, raw := range ts.Rows {
				var uid string
				var mt int64
				if len(raw) != len(ts.Cols) || json.Unmarshal(raw[at["uid"]], &uid) != nil || json.Unmarshal(raw[at["mt"]], &mt) != nil || uid == "" {
					return bad("Diğer cihazdan gelen kayıtlar okunamadı.")
				}
				maxMT = max(maxMT, mt)
				cur, have := local[t.name][uid]
				if have && cur.mt == mt {
					// Aynı sürüm. Bağlı olduğu proje burada silinmişken karşıda yaşadıysa bağlantı kopmuştur: onar.
					for c, ref := range t.refs {
						var ru string
						if json.Unmarshal(raw[at[c]], &ru) != nil || ru == "" {
							continue
						}
						if t.name == "items" && c == "photo_id" {
							if _, ok := local["files"][ru]; !ok {
								photos = append(photos, late{cur.id, ru})
							}
						} else if back[ref+"/"+ru] {
							if _, err := tx.Exec(`UPDATE `+t.name+` SET `+c+`=? WHERE id=? AND `+c+` IS NULL`, ids[ref][ru], cur.id); err != nil {
								return err
							}
						}
					}
					continue
				}
				if have && cur.mt > mt {
					continue
				}
				if !have && tombs[t.name+"/"+uid] >= mt && tombs[t.name+"/"+uid] != 0 {
					continue
				}
				vals := make([]any, len(t.cols))
				photo := ""
				skip := false
				for i, c := range t.cols {
					var v any
					if err := json.Unmarshal(raw[at[c]], &v); err != nil {
						return bad("Diğer cihazdan gelen kayıtlar okunamadı.")
					}
					if ref := t.refs[c]; ref != "" {
						ru, _ := v.(string)
						if t.name == "items" && c == "photo_id" {
							photo, vals[i] = ru, nil
							continue
						}
						if id, ok := ids[ref][ru]; ok {
							vals[i] = id
						} else {
							vals[i] = nil
							if t.name == "movements" && c == "item_id" {
								skip = true // malzemesi olmayan hareket işlenemez
							}
						}
						continue
					}
					if f, ok := v.(float64); ok && f == float64(int64(f)) && (c == "size" || c == "cmt" || c == "ct" || c == "position") {
						v = int64(f)
					}
					vals[i] = v
				}
				if skip {
					continue
				}
				res.Changed++
				id := cur.id
				if have {
					if t.name == "files" {
						var old string
						if err := tx.QueryRow(`SELECT name FROM files WHERE id=?`, id).Scan(&old); err != nil {
							return err
						}
						if n, _ := vals[0].(string); n != old {
							if SafeName(n) != n {
								return bad("Diğer cihazdan geçersiz dosya adı geldi.")
							}
							rename = append(rename, content{id: id, name: n, from: old})
						}
					}
					set := strings.Join(t.cols, "=?,") + "=?,mt=?"
					if _, err := tx.Exec(`UPDATE `+t.name+` SET `+set+` WHERE id=?`, append(append([]any{}, vals...), mt, id)...); err != nil {
						return err
					}
				} else {
					if t.name == "files" {
						if n, _ := vals[0].(string); SafeName(n) != n {
							return bad("Diğer cihazdan geçersiz dosya adı geldi.")
						}
					}
					r, err := tx.Exec(`INSERT INTO `+t.name+`(`+strings.Join(t.cols, ",")+`,uid,mt) VALUES(`+strings.Repeat("?,", len(t.cols))+`?,?)`, append(append([]any{}, vals...), uid, mt)...)
					if err != nil {
						return err
					}
					id, _ = r.LastInsertId()
					ids[t.name][uid] = id
					back[t.name+"/"+uid] = true
					if _, err := tx.Exec(`DELETE FROM tombs WHERE tbl=? AND uid=?`, t.name, uid); err != nil {
						return err
					}
				}
				local[t.name][uid] = localRow{id, mt}
				switch t.name {
				case "items":
					touched[id] = true
					photos = append(photos, late{id, photo})
				case "movements":
					if iid, ok := vals[1].(int64); ok {
						touched[iid] = true
					}
				}
			}
		}
		for _, p := range photos {
			var v any
			if id, ok := ids["files"][p.uid]; ok {
				v = id
			} else if p.uid != "" {
				continue // fotoğraf iki tarafta da silinmiş
			}
			if _, err := tx.Exec(`UPDATE items SET photo_id=? WHERE id=?`, v, p.id); err != nil {
				return err
			}
		}

		// Silinenler
		for _, tb := range snap.Tombs {
			maxMT = max(maxMT, tb.MT)
			rows, known := local[tb.Table]
			if !known {
				continue
			}
			if r, have := rows[tb.UID]; have {
				if r.mt > tb.MT {
					continue // silindikten sonra değiştirilmiş: kalır
				}
				switch tb.Table {
				case "files":
					c := content{id: r.id}
					if err := tx.QueryRow(`SELECT name,kind FROM files WHERE id=?`, r.id).Scan(&c.name, &c.kind); err != nil {
						return err
					}
					drop = append(drop, c)
				case "movements":
					var iid int64
					if err := tx.QueryRow(`SELECT item_id FROM movements WHERE id=?`, r.id).Scan(&iid); err != nil {
						return err
					}
					touched[iid] = true
				case "items":
					continue // malzemeler hiçbir zaman tümden silinmez
				}
				if _, err := tx.Exec(`DELETE FROM `+tb.Table+` WHERE id=?`, r.id); err != nil {
					return err
				}
				delete(rows, tb.UID)
				res.Changed++
			}
			if _, err := tx.Exec(`INSERT INTO tombs(tbl,uid,mt) VALUES(?,?,?) ON CONFLICT(tbl,uid) DO UPDATE SET mt=max(mt,excluded.mt)`, tb.Table, tb.UID, tb.MT); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`UPDATE clock SET last=max(last,?), paused=0`, maxMT); err != nil {
			return err
		}

		// Buradan sonrası olağan değişiklik sayılır; diğer cihaza da gider.
		for _, t := range []string{"categories", "folders"} {
			if err := joinSameNames(tx, t); err != nil {
				return err
			}
		}
		order := make([]int64, 0, len(touched))
		for id := range touched {
			order = append(order, id)
		}
		sort.Slice(order, func(i, j int) bool { return order[i] < order[j] })
		for _, id := range order {
			name, err := recalc(tx, id)
			if err != nil {
				return err
			}
			if name != "" {
				res.Clamped = append(res.Clamped, name)
			}
		}
		if _, err := tx.Exec(`UPDATE projects SET updated_at=max(updated_at,coalesce((SELECT max(at) FROM movements WHERE project_id=projects.id),''))`); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE movements SET project_name=(SELECT name FROM projects WHERE id=project_id) WHERE project_id IS NOT NULL AND project_name<>(SELECT name FROM projects WHERE id=project_id)`)
		return err
	})
	if err != nil {
		return nil, err
	}
	for _, c := range rename {
		if err := s.renameContent(c.id, c.from, c.name); err != nil {
			// Dosya açık olabilir: içerik "yok" sayılır ve sonraki eşitlemede yeni adıyla gelir.
			s.tx(func(tx *sql.Tx) error { _, err := tx.Exec(`UPDATE files SET lcmt=0 WHERE id=?`, c.id); return err })
		}
	}
	for _, c := range drop {
		s.removeContent(c.id, c.name, c.kind, s.Trash)
	}
	return res, nil
}

// recalc stoğu ve ortalama fiyatı hareketlerden yeniden yazar. Stok eksiye düştüyse 0'a çeker ve malzemenin adını döndürür.
func recalc(tx *sql.Tx, id int64) (clamped string, err error) {
	it, err := getItem(tx, id)
	if err != nil {
		return "", err
	}
	qty, price, known, err := replay(tx, id)
	if err != nil {
		return "", err
	}
	if !known {
		price = it.UnitPrice
	}
	if qty < 0 {
		if _, err := tx.Exec(`INSERT INTO movements(item_id,kind,qty,unit_price,note,at) VALUES(?,'adjust',?,?,?,?)`,
			id, -qty, price, "Eşitleme düzeltmesi: stoktan fazlası harcanmış", now()); err != nil {
			return "", err
		}
		qty, clamped = 0, it.Name
	}
	if qty != it.Qty || price != it.UnitPrice {
		// Türetilmiş değer: damgayı yenilemesin diye tetikleyiciler durdurulur.
		if _, err := tx.Exec(`UPDATE clock SET paused=1`); err != nil {
			return "", err
		}
		if _, err := tx.Exec(`UPDATE items SET qty=?,unit_price=? WHERE id=?`, qty, price, id); err != nil {
			return "", err
		}
		if _, err := tx.Exec(`UPDATE clock SET paused=0`); err != nil {
			return "", err
		}
	}
	return clamped, capCart(tx, id, qty)
}

// joinSameNames iki cihazda ayrı ayrı açılmış aynı adlı kategori ya da klasörleri tek satırda toplar.
func joinSameNames(tx *sql.Tx, table string) error {
	type row struct {
		id        int64
		uid, name string
	}
	rows, err := tx.Query(`SELECT id,uid,name FROM ` + table + ` ORDER BY uid`)
	if err != nil {
		return err
	}
	groups := map[string][]row{}
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.uid, &r.name); err != nil {
			rows.Close()
			return err
		}
		k := strings.ToLower(strings.ReplaceAll(clean(r.name), "İ", "i"))
		groups[k] = append(groups[k], r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, g := range groups {
		for _, r := range g[1:] {
			for _, t := range synced {
				for col, ref := range t.refs {
					if ref != table {
						continue
					}
					if _, err := tx.Exec(`UPDATE `+t.name+` SET `+col+`=? WHERE `+col+`=?`, g[0].id, r.id); err != nil {
						return err
					}
				}
			}
			if _, err := tx.Exec(`DELETE FROM `+table+` WHERE id=?`, r.id); err != nil {
				return err
			}
		}
	}
	return nil
}

// ---------------------------------------------------------------- dosya içerikleri

// Need bu cihazda içeriği eksik ya da eski olan bir dosyadır.
type Need struct {
	UID  string `json:"uid"`
	CMT  int64  `json:"cmt"`
	Size int64  `json:"size"`
}

// Needs indirilecek dosyaları verir. limit>0 ise ondan büyük dosyalar yalnızca istenmişse listeye girer.
func (s *Store) Needs(limit int64) ([]Need, error) {
	out := []Need{}
	err := s.view(func(q querier) error {
		rows, err := q.Query(`SELECT uid,cmt,size FROM files WHERE lcmt<>cmt AND (kind='photo' OR ?<=0 OR size<=? OR want=1) ORDER BY kind='photo' DESC,size`, limit, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var n Need
			if err := rows.Scan(&n.UID, &n.CMT, &n.Size); err != nil {
				return err
			}
			out = append(out, n)
		}
		return rows.Err()
	})
	return out, err
}

// Content bir dosyanın bu cihazdaki içeriğini verir. İstenen sürüm burada yoksa os.ErrNotExist döner.
func (s *Store) Content(uid string, cmt int64) (path, thumb string, err error) {
	var id, have int64
	var name string
	err = s.view(func(q querier) error {
		return q.QueryRow(`SELECT id,name,lcmt FROM files WHERE uid=?`, uid).Scan(&id, &name, &have)
	})
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (have == 0 || have != cmt)) {
		return "", "", os.ErrNotExist
	}
	if err != nil {
		return "", "", err
	}
	if t, ok := s.ThumbPath(id); ok {
		thumb = t
	}
	return filepath.Join(s.fileDir(id), name), thumb, nil
}

// PutContent diğer cihazdan gelen içeriği yerine koyar. Yarım kalırsa eski içerik olduğu gibi durur.
func (s *Store) PutContent(uid string, cmt int64, r io.Reader) error {
	var id, want, size int64
	var name string
	err := s.view(func(q querier) error {
		return q.QueryRow(`SELECT id,name,cmt,size FROM files WHERE uid=?`, uid).Scan(&id, &name, &want, &size)
	})
	if errors.Is(err, sql.ErrNoRows) || (err == nil && want != cmt) {
		return os.ErrNotExist // bu arada silinmiş ya da değişmiş
	}
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Join(s.dir, FilesDir), ".yukleniyor-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	n, err := io.Copy(tmp, r)
	if err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	if n != size {
		return fmt.Errorf("%s eksik geldi (%d/%d)", name, n, size)
	}
	if err := os.MkdirAll(s.fileDir(id), 0o755); err != nil {
		return err
	}
	dst := filepath.Join(s.fileDir(id), name)
	if err := os.Rename(tmp.Name(), dst); err != nil {
		return err
	}
	at := time.UnixMilli(cmt)
	if err := os.Chtimes(dst, at, at); err != nil {
		return err
	}
	return s.tx(func(tx *sql.Tx) error {
		_, err := tx.Exec(`UPDATE files SET lcmt=?,want=0 WHERE id=?`, cmt, id)
		return err
	})
}

func (s *Store) PutThumb(uid string, r io.Reader) error {
	var id int64
	if err := s.view(func(q querier) error { return q.QueryRow(`SELECT id FROM files WHERE uid=?`, uid).Scan(&id) }); err != nil {
		return os.ErrNotExist
	}
	return s.SaveThumb(id, r)
}
