package store

import (
	"database/sql"
	"encoding/json"
	"strings"

	"github.com/Lrnoxium/partpit/dil"
)

// Sürüm 3: malzemenin türü ("lipo", "esp32"…) ve özellikleri (Hücre: 4S, Kapasite: 1500 mAh…).
// Türlerin adı, fotoğrafı ve hazır seçenekleri arayüzdeki katalogdadır; burada yalnızca seçilenler durur.
// Özellikler sırası bozulmasın diye [["Hücre","4S"],…] biçiminde saklanır.

const maxSpecs = 24

// addSpecs sürüm 1'den gelen yükseltmede de çağrılır; sütunlar varsa dokunmaz.
func addSpecs(tx *sql.Tx) error {
	var n int
	if err := tx.QueryRow(`SELECT count(*) FROM pragma_table_info('items') WHERE name='specs'`).Scan(&n); err != nil || n > 0 {
		return err
	}
	_, err := tx.Exec(`ALTER TABLE items ADD COLUMN type TEXT NOT NULL DEFAULT '';
		ALTER TABLE items ADD COLUMN specs TEXT NOT NULL DEFAULT '[]';`)
	return err
}

func migrate3(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := addSpecs(tx); err != nil {
		return err
	}
	// Damga tetikleyicileri yeni sütunları da izlesin
	for _, t := range synced {
		if t.name != "items" {
			continue
		}
		if _, err := tx.Exec(dropTriggers(t) + triggers(t)); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`PRAGMA user_version=3`); err != nil {
		return err
	}
	return tx.Commit()
}

// packSpecs boş satırları atar, aynı adlı özelliğin sonuncusunu tutar.
func packSpecs(in [][2]string) ([][2]string, error) {
	out := [][2]string{}
	for _, p := range in {
		k, v := clean(p[0]), clean(p[1])
		if k == "" || v == "" {
			continue
		}
		if len(k) > 120 || len(v) > 400 {
			return nil, bad("“%s” özelliği çok uzun.", strings.ToValidUTF8(k[:min(len(k), 40)], ""))
		}
		dup := false
		for i := range out {
			if out[i][0] == k {
				out[i][1], dup = v, true
			}
		}
		if !dup {
			out = append(out, [2]string{k, v})
		}
	}
	if len(out) > maxSpecs {
		return nil, bad("Bir malzemeye en çok %d özellik yazılabilir.", maxSpecs)
	}
	return out, nil
}

func specsText(s [][2]string) string {
	if len(s) == 0 {
		return "[]"
	}
	b, _ := json.Marshal(s)
	return string(b)
}

func parseSpecs(s string) [][2]string {
	out := [][2]string{}
	if json.Unmarshal([]byte(s), &out) != nil || out == nil {
		return [][2]string{}
	}
	return out
}

// baseCategory hazır kategorinin ilk adını verir; kullanıcı adını değiştirse de katalog onu tanır.
func baseCategory(uid string) string {
	for _, c := range DefaultCategories {
		if fixedUID("categories", c.Name) == uid {
			return c.Name
		}
	}
	return ""
}

// specsLine Excel hücresi için: "Hücre: 4S, Kapasite: 1500 mAh"
func specsLine(s [][2]string) string {
	parts := make([]string, len(s))
	for i, p := range s {
		label, v := dil.Spec(p[0], p[1])
		parts[i] = label + ": " + v
	}
	return strings.Join(parts, ", ")
}
