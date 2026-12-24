package store

import (
	"database/sql"
	"encoding/json"

	"github.com/Lrnoxium/partpit/dil"
)

// State arayüzün tek seferde çektiği her şeydir.
type State struct {
	Items      []Item            `json:"items"`
	Categories []Category        `json:"categories"`
	Projects   []Project         `json:"projects"`
	Uses       []ProjectUse      `json:"uses"`
	Cart       []CartLine        `json:"cart"`
	Folders    []Folder          `json:"folders"`
	Files      []File            `json:"files"`
	Recent     []Movement        `json:"recent"`
	Settings   map[string]string `json:"settings"`
}

func (s *Store) State() (*State, error) {
	st := &State{Settings: map[string]string{}}
	err := s.view(func(q querier) (err error) {
		if st.Items, err = listItems(q); err != nil {
			return err
		}
		if st.Categories, err = listCategories(q); err != nil {
			return err
		}
		if st.Projects, err = listProjects(q); err != nil {
			return err
		}
		if st.Uses, err = listUses(q); err != nil {
			return err
		}
		if st.Cart, err = listCart(q); err != nil {
			return err
		}
		if st.Folders, err = listFolders(q); err != nil {
			return err
		}
		if st.Files, err = s.listFiles(q); err != nil {
			return err
		}
		if st.Recent, err = listMovements(q, MovementFilter{Limit: 8}); err != nil {
			return err
		}
		rows, err := q.Query(`SELECT key,value FROM settings`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var k, v string
			if err := rows.Scan(&k, &v); err != nil {
				return err
			}
			st.Settings[k] = v
		}
		return rows.Err()
	})
	return st, err
}

func (s *Store) Setting(key string) string {
	var v string
	s.view(func(q querier) error { return q.QueryRow(`SELECT value FROM settings WHERE key=?`, key).Scan(&v) })
	return v
}

func (s *Store) SetSettings(kv map[string]string) error {
	err := s.tx(func(tx *sql.Tx) error {
		for k, v := range kv {
			if v == "" {
				if _, err := tx.Exec(`DELETE FROM settings WHERE key=?`, k); err != nil {
					return err
				}
				continue
			}
			if _, err := tx.Exec(`INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, k, v); err != nil {
				return err
			}
		}
		return nil
	})
	if l := kv["lang"]; err == nil && l != "" {
		dil.Set(l)
	}
	return err
}

// SettingJSON ve SetSettingJSON pencere konumu gibi küçük yapıları saklar.
func (s *Store) SettingJSON(key string, dst any) bool {
	v := s.Setting(key)
	return v != "" && json.Unmarshal([]byte(v), dst) == nil
}
func (s *Store) SetSettingJSON(key string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return s.SetSettings(map[string]string{key: string(b)})
}
