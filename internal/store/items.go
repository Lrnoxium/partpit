package store

import (
	"database/sql"
	"errors"
	"net/url"
	"strings"
)

type Category struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Icon     string `json:"icon"`
	Position int    `json:"position"`
	Base     string `json:"base"` // hazır kategorinin ilk adı; kullanıcının açtıklarında boş
}

type Item struct {
	ID         int64   `json:"id"`
	Name       string  `json:"name"`
	CategoryID *int64  `json:"categoryId"`
	PartNo     string  `json:"partNo"`
	Qty        float64 `json:"qty"`
	Unit       string  `json:"unit"`
	MinQty     float64 `json:"minQty"`
	UnitPrice  float64 `json:"unitPrice"`
	Location   string  `json:"location"`
	Supplier   string  `json:"supplier"`
	Link       string  `json:"link"`
	Notes      string  `json:"notes"`
	PhotoID    *int64  `json:"photoId"`
	RecordedOn string  `json:"recordedOn"`
	CreatedAt  string  `json:"createdAt"`
	UpdatedAt  string  `json:"updatedAt"`
	Deleted    bool    `json:"deleted"`

	Type  string      `json:"type"`
	Specs [][2]string `json:"specs"`
}

// ItemInput hem yeni kayıt hem düzenleme formundan gelir.
type ItemInput struct {
	Name       string  `json:"name"`
	CategoryID *int64  `json:"categoryId"`
	PartNo     string  `json:"partNo"`
	Qty        float64 `json:"qty"`
	Unit       string  `json:"unit"`
	MinQty     float64 `json:"minQty"`
	UnitPrice  float64 `json:"unitPrice"`
	Location   string  `json:"location"`
	Supplier   string  `json:"supplier"`
	Link       string  `json:"link"`
	Notes      string  `json:"notes"`
	RecordedOn string  `json:"recordedOn"`

	Type  string      `json:"type"`
	Specs [][2]string `json:"specs"`
}

func (in *ItemInput) check() error {
	in.Name = clean(in.Name)
	if in.Name == "" {
		return bad("Malzemenin adını yaz.")
	}
	in.PartNo, in.Location, in.Supplier = clean(in.PartNo), clean(in.Location), clean(in.Supplier)
	in.Notes = strings.TrimRight(in.Notes, " \n\t")
	in.Unit = clean(in.Unit)
	if in.Unit == "" {
		in.Unit = "adet"
	}
	if !validNumber(in.Qty) || !validNumber(in.MinQty) || !validNumber(in.UnitPrice) {
		return bad("Miktar ya da fiyat geçerli bir sayı değil.")
	}
	if in.Qty < 0 || in.MinQty < 0 {
		return bad("Miktar sıfırdan küçük olamaz.")
	}
	if in.UnitPrice < 0 {
		return bad("Fiyat sıfırdan küçük olamaz.")
	}
	in.Qty, in.MinQty, in.UnitPrice = round3(in.Qty), round3(in.MinQty), round6(in.UnitPrice)
	d, err := day(in.RecordedOn)
	if err != nil {
		return err
	}
	in.RecordedOn = d
	in.Type = clean(in.Type)
	if len(in.Type) > 60 {
		return bad("Malzemenin türü anlaşılamadı.")
	}
	if in.Specs, err = packSpecs(in.Specs); err != nil {
		return err
	}
	in.Link = clean(in.Link)
	if in.Link != "" {
		if !strings.Contains(in.Link, "://") {
			in.Link = "https://" + in.Link
		}
		u, err := url.Parse(in.Link)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return bad("Ürün linki http ya da https ile başlayan bir adres olmalı.")
		}
	}
	return nil
}

const itemCols = `id,name,category_id,part_no,qty,unit,min_qty,unit_price,location,supplier,link,notes,photo_id,recorded_on,created_at,updated_at,deleted_at<>'',type,specs`

func scanItem(r interface{ Scan(...any) error }) (Item, error) {
	var it Item
	var specs string
	err := r.Scan(&it.ID, &it.Name, &it.CategoryID, &it.PartNo, &it.Qty, &it.Unit, &it.MinQty, &it.UnitPrice,
		&it.Location, &it.Supplier, &it.Link, &it.Notes, &it.PhotoID, &it.RecordedOn, &it.CreatedAt, &it.UpdatedAt, &it.Deleted, &it.Type, &specs)
	it.Specs = parseSpecs(specs)
	return it, err
}

func getItem(q querier, id int64) (Item, error) {
	it, err := scanItem(q.QueryRow(`SELECT `+itemCols+` FROM items WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return it, notFound("Malzeme")
	}
	return it, err
}

func listItems(q querier) ([]Item, error) {
	rows, err := q.Query(`SELECT ` + itemCols + ` FROM items ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Item{}
	for rows.Next() {
		it, err := scanItem(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

func checkCategory(q querier, id *int64) error {
	if id == nil {
		return nil
	}
	var n int
	if err := q.QueryRow(`SELECT count(*) FROM categories WHERE id=?`, *id).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return notFound("Kategori")
	}
	return nil
}

// AddItem yeni malzemeyi kaydeder; ilk miktar bir "giriş" hareketi olur.
func (s *Store) AddItem(in ItemInput) (Item, error) {
	if err := in.check(); err != nil {
		return Item{}, err
	}
	var out Item
	err := s.tx(func(tx *sql.Tx) error {
		if err := checkCategory(tx, in.CategoryID); err != nil {
			return err
		}
		t := now()
		res, err := tx.Exec(`INSERT INTO items(name,category_id,part_no,qty,unit,min_qty,unit_price,location,supplier,link,notes,recorded_on,created_at,updated_at,type,specs)
			VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			in.Name, in.CategoryID, in.PartNo, in.Qty, in.Unit, in.MinQty, in.UnitPrice, in.Location, in.Supplier, in.Link, in.Notes, in.RecordedOn, t, t, in.Type, specsText(in.Specs))
		if err != nil {
			return err
		}
		id, _ := res.LastInsertId()
		if in.Qty > 0 {
			if _, err := tx.Exec(`INSERT INTO movements(item_id,kind,qty,unit_price,note,at) VALUES(?,'in',?,?,?,?)`,
				id, in.Qty, in.UnitPrice, "İlk kayıt", atDay(in.RecordedOn)); err != nil {
				return err
			}
		}
		out, err = getItem(tx, id)
		return err
	})
	return out, err
}

// UpdateItem bilgileri değiştirir. Miktar değiştiyse sayım düzeltmesi yazar.
func (s *Store) UpdateItem(id int64, in ItemInput) (Item, error) {
	if err := in.check(); err != nil {
		return Item{}, err
	}
	var out Item
	err := s.tx(func(tx *sql.Tx) error {
		old, err := getItem(tx, id)
		if err != nil {
			return err
		}
		if err := checkCategory(tx, in.CategoryID); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE items SET name=?,category_id=?,part_no=?,unit=?,min_qty=?,unit_price=?,location=?,supplier=?,link=?,notes=?,recorded_on=?,updated_at=?,type=?,specs=? WHERE id=?`,
			in.Name, in.CategoryID, in.PartNo, in.Unit, in.MinQty, in.UnitPrice, in.Location, in.Supplier, in.Link, in.Notes, in.RecordedOn, now(), in.Type, specsText(in.Specs), id); err != nil {
			return err
		}
		if in.UnitPrice != old.UnitPrice {
			// Tek alış varsa bu bir fiyat düzeltmesidir: geçmişteki kayıtlar da doğru fiyata çekilir.
			var buys int
			if err := tx.QueryRow(`SELECT count(*) FROM movements WHERE item_id=? AND kind='in'`, id).Scan(&buys); err != nil {
				return err
			}
			if buys <= 1 {
				if _, err := tx.Exec(`UPDATE movements SET unit_price=? WHERE item_id=?`, in.UnitPrice, id); err != nil {
					return err
				}
			} else if err := markPrice(tx, id, in.UnitPrice); err != nil {
				return err
			}
		}
		if in.Qty != old.Qty {
			if err := setCount(tx, id, old.Qty, in.Qty, in.UnitPrice, "Sayım düzeltmesi"); err != nil {
				return err
			}
		}
		if _, err := recalc(tx, id); err != nil {
			return err
		}
		out, err = getItem(tx, id)
		return err
	})
	return out, err
}

func setCount(tx *sql.Tx, id int64, oldQty, newQty, price float64, note string) error {
	if _, err := tx.Exec(`INSERT INTO movements(item_id,kind,qty,unit_price,note,at) VALUES(?,'adjust',?,?,?,?)`,
		id, round3(newQty-oldQty), price, note, now()); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE items SET updated_at=? WHERE id=?`, now(), id); err != nil {
		return err
	}
	_, err := recalc(tx, id)
	return err
}

// capCart sepetteki miktarı eldeki stoğa indirir.
func capCart(tx *sql.Tx, id int64, qty float64) error {
	if qty <= 0 {
		_, err := tx.Exec(`DELETE FROM cart WHERE item_id=?`, id)
		return err
	}
	_, err := tx.Exec(`UPDATE cart SET qty=? WHERE item_id=? AND qty>?`, qty, id, qty)
	return err
}

// AdjustItem elle yapılan sayımı işler: yeni miktar yazılır, fark harekete düşer.
func (s *Store) AdjustItem(id int64, qty float64, note string) (Item, error) {
	if !validNumber(qty) || qty < 0 {
		return Item{}, bad("Miktar sıfırdan küçük olamaz.")
	}
	qty = round3(qty)
	note = clean(note)
	if note == "" {
		note = "Sayım düzeltmesi"
	}
	var out Item
	err := s.tx(func(tx *sql.Tx) error {
		old, err := getItem(tx, id)
		if err != nil {
			return err
		}
		if old.Qty != qty {
			if err := setCount(tx, id, old.Qty, qty, old.UnitPrice, note); err != nil {
				return err
			}
		}
		out, err = getItem(tx, id)
		return err
	})
	return out, err
}

type StockIn struct {
	Qty       float64 `json:"qty"`
	UnitPrice float64 `json:"unitPrice"`
	Day       string  `json:"day"`
	Note      string  `json:"note"`
}

// revive silinmiş malzemeyi listeye geri koyar ve stoğu, ağırlıklı ortalama fiyatı hareketlerden yeniler.
// Stok ve fiyat her yerde aynı yoldan (replay) hesaplanır; bu yüzden iki cihaz her zaman aynı sonuca varır.
func revive(tx *sql.Tx, id int64) error {
	if _, err := tx.Exec(`UPDATE items SET deleted_at='',updated_at=? WHERE id=?`, now(), id); err != nil {
		return err
	}
	_, err := recalc(tx, id)
	return err
}

// StockUp yeni alışı stoğa ekler.
func (s *Store) StockUp(id int64, in StockIn) (Item, error) {
	if !validNumber(in.Qty) || in.Qty <= 0 {
		return Item{}, bad("Eklenecek miktarı yaz.")
	}
	if !validNumber(in.UnitPrice) || in.UnitPrice < 0 {
		return Item{}, bad("Fiyat sıfırdan küçük olamaz.")
	}
	in.Qty, in.UnitPrice = round3(in.Qty), round6(in.UnitPrice)
	d, err := day(in.Day)
	if err != nil {
		return Item{}, err
	}
	var out Item
	err = s.tx(func(tx *sql.Tx) error {
		if _, err := getItem(tx, id); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO movements(item_id,kind,qty,unit_price,note,at) VALUES(?,'in',?,?,?,?)`,
			id, in.Qty, in.UnitPrice, clean(in.Note), atDay(d)); err != nil {
			return err
		}
		if err := revive(tx, id); err != nil {
			return err
		}
		out, err = getItem(tx, id)
		return err
	})
	return out, err
}

// SetPhoto malzemenin fotoğrafını değiştirir (fileID 0 ise kaldırır) ve eski fotoğrafın numarasını döndürür.
func (s *Store) SetPhoto(itemID, fileID int64) (old int64, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		it, err := getItem(tx, itemID)
		if err != nil {
			return err
		}
		if it.PhotoID != nil && *it.PhotoID != fileID {
			old = *it.PhotoID
		}
		var v any
		if fileID != 0 {
			v = fileID
		}
		_, err = tx.Exec(`UPDATE items SET photo_id=?,updated_at=? WHERE id=?`, v, now(), itemID)
		return err
	})
	return
}

// DeleteItem malzemeyi listeden kaldırır. Geçmiş ve proje kayıtları korunur, geri alınabilir.
func (s *Store) DeleteItem(id int64) error {
	return s.tx(func(tx *sql.Tx) error {
		if _, err := getItem(tx, id); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM cart WHERE item_id=?`, id); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE items SET deleted_at=? WHERE id=?`, now(), id)
		return err
	})
}

func (s *Store) RestoreItem(id int64) error {
	return s.tx(func(tx *sql.Tx) error {
		if _, err := getItem(tx, id); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE items SET deleted_at='' WHERE id=?`, id)
		return err
	})
}

// ---------------------------------------------------------------- kategoriler

func listCategories(q querier) ([]Category, error) {
	rows, err := q.Query(`SELECT id,name,icon,position,uid FROM categories ORDER BY position,id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Category{}
	for rows.Next() {
		var c Category
		var uid string
		if err := rows.Scan(&c.ID, &c.Name, &c.Icon, &c.Position, &uid); err != nil {
			return nil, err
		}
		c.Base = baseCategory(uid)
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) SaveCategory(id int64, name, icon string) (Category, error) {
	name, icon = clean(name), clean(icon)
	if name == "" {
		return Category{}, bad("Kategoriye bir ad ver.")
	}
	if icon == "" {
		icon = "box"
	}
	var c Category
	err := s.tx(func(tx *sql.Tx) error {
		var dup int
		if err := tx.QueryRow(`SELECT count(*) FROM categories WHERE name=? AND id<>?`, name, id).Scan(&dup); err != nil {
			return err
		}
		if dup > 0 {
			return conflict("“%s” adında bir kategori zaten var.", name)
		}
		if id == 0 {
			res, err := tx.Exec(`INSERT INTO categories(name,icon,position) VALUES(?,?,(SELECT coalesce(max(position),0)+1 FROM categories))`, name, icon)
			if err != nil {
				return err
			}
			id, _ = res.LastInsertId()
		} else {
			res, err := tx.Exec(`UPDATE categories SET name=?,icon=? WHERE id=?`, name, icon, id)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 0 {
				return notFound("Kategori")
			}
		}
		var uid string
		if err := tx.QueryRow(`SELECT id,name,icon,position,uid FROM categories WHERE id=?`, id).Scan(&c.ID, &c.Name, &c.Icon, &c.Position, &uid); err != nil {
			return err
		}
		c.Base = baseCategory(uid)
		return nil
	})
	return c, err
}

func (s *Store) DeleteCategory(id int64) error {
	return s.tx(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM categories WHERE id=?`, id)
		return err
	})
}
