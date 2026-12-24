package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/Lrnoxium/partpit/dil"
)

type CartLine struct {
	ItemID int64   `json:"itemId"`
	Qty    float64 `json:"qty"`
}

func listCart(q querier) ([]CartLine, error) {
	rows, err := q.Query(`SELECT c.item_id,c.qty FROM cart c JOIN items i ON i.id=c.item_id WHERE i.deleted_at='' ORDER BY c.added_at,c.item_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CartLine{}
	for rows.Next() {
		var l CartLine
		if err := rows.Scan(&l.ItemID, &l.Qty); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// SetCart sepetteki miktarı yazar; 0 satırı kaldırır. Eldekinden fazlası sepete girmez.
func (s *Store) SetCart(itemID int64, qty float64) error {
	if !validNumber(qty) || qty < 0 {
		return bad("Miktar sıfırdan küçük olamaz.")
	}
	qty = round3(qty)
	return s.tx(func(tx *sql.Tx) error {
		if qty == 0 {
			_, err := tx.Exec(`DELETE FROM cart WHERE item_id=?`, itemID)
			return err
		}
		it, err := getItem(tx, itemID)
		if err != nil {
			return err
		}
		if it.Deleted {
			return notFound("Malzeme")
		}
		if it.Qty <= 0 {
			return conflict("%s stokta kalmadı.", it.Name)
		}
		if qty > it.Qty {
			return conflict("%s için stokta %s %s var.", it.Name, fmtQty(it.Qty), dil.Unit(it.Unit))
		}
		_, err = tx.Exec(`INSERT INTO cart(item_id,qty,added_at) VALUES(?,?,?) ON CONFLICT(item_id) DO UPDATE SET qty=excluded.qty`, itemID, qty, now())
		return err
	})
}

func (s *Store) ClearCart() error {
	return s.tx(func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM cart`)
		return err
	})
}

type SpendInput struct {
	ProjectID  int64  `json:"projectId"`
	NewProject string `json:"newProject"`
	Note       string `json:"note"`
}

type SpendResult struct {
	Batch     string  `json:"batch"`
	ProjectID int64   `json:"projectId"`
	Project   string  `json:"project"`
	Lines     int     `json:"lines"`
	Cost      float64 `json:"cost"`
}

// Spend sepetteki her şeyi seçilen projede harcar: stoktan düşer, hareket yazar, sepeti boşaltır.
// Bir satırın bile stoğu yetmezse hiçbir şey değişmez.
func (s *Store) Spend(in SpendInput) (SpendResult, error) {
	in.NewProject, in.Note = clean(in.NewProject), clean(in.Note)
	var res SpendResult
	err := s.tx(func(tx *sql.Tx) error {
		type line struct {
			it  Item
			qty float64
		}
		cart, err := listCart(tx)
		if err != nil {
			return err
		}
		if len(cart) == 0 {
			return bad("Sepet boş. Önce malzeme ekle.")
		}
		lines := make([]line, 0, len(cart))
		var short []string
		for _, c := range cart {
			it, err := getItem(tx, c.ItemID)
			if err != nil {
				return err
			}
			if it.Qty < c.Qty {
				short = append(short, it.Name+fmt.Sprintf(dil.T(" (stokta %s, sepette %s)"), fmtQty(it.Qty), fmtQty(c.Qty)))
			}
			lines = append(lines, line{it, c.Qty})
		}
		if len(short) > 0 {
			return conflict("Stok yetmiyor: %s", strings.Join(short, "; "))
		}

		t := now()
		switch {
		case in.NewProject != "":
			p, err := insertProject(tx, ProjectInput{Name: in.NewProject, Status: "active"})
			if err != nil {
				return err
			}
			res.ProjectID, res.Project = p, in.NewProject
		case in.ProjectID != 0:
			err := tx.QueryRow(`SELECT id,name FROM projects WHERE id=?`, in.ProjectID).Scan(&res.ProjectID, &res.Project)
			if errors.Is(err, sql.ErrNoRows) {
				return notFound("Proje")
			}
			if err != nil {
				return err
			}
		default:
			return bad("Malzemelerin hangi projede harcanacağını seç.")
		}

		res.Batch = newBatch()
		for _, l := range lines {
			if _, err := tx.Exec(`INSERT INTO movements(batch,item_id,project_id,project_name,kind,qty,unit_price,note,at) VALUES(?,?,?,?,'spend',?,?,?,?)`,
				res.Batch, l.it.ID, res.ProjectID, res.Project, -l.qty, l.it.UnitPrice, in.Note, t); err != nil {
				return err
			}
			if _, err := recalc(tx, l.it.ID); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE items SET updated_at=? WHERE id=?`, t, l.it.ID); err != nil {
				return err
			}
			res.Lines++
			res.Cost += l.qty * l.it.UnitPrice
		}
		if _, err := tx.Exec(`DELETE FROM cart`); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE projects SET updated_at=? WHERE id=?`, t, res.ProjectID)
		return err
	})
	return res, err
}

// UndoSpend bir "Harca" işlemini hiç yapılmamış gibi geri alır ve malzemeleri sepete koyar.
func (s *Store) UndoSpend(batch string) error {
	return s.tx(func(tx *sql.Tx) error {
		type mv struct {
			id, item int64
			project  *int64
			qty      float64
			price    float64
		}
		rows, err := tx.Query(`SELECT id,item_id,project_id,qty,unit_price FROM movements WHERE batch=? AND kind='spend' AND batch<>''`, batch)
		if err != nil {
			return err
		}
		var list []mv
		for rows.Next() {
			var m mv
			if err := rows.Scan(&m.id, &m.item, &m.project, &m.qty, &m.price); err != nil {
				rows.Close()
				return err
			}
			list = append(list, m)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if len(list) == 0 {
			return conflict("Bu harcama zaten geri alınmış.")
		}
		for _, m := range list {
			if m.project != nil {
				used, _, err := usedInProject(tx, *m.project, m.item)
				if err != nil {
					return err
				}
				if used < -m.qty {
					return conflict("Bu harcamanın bir kısmı stoğa iade edilmiş. Kalanını proje sayfasından iade et.")
				}
			}
			if _, err := tx.Exec(`DELETE FROM movements WHERE id=?`, m.id); err != nil {
				return err
			}
			if err := revive(tx, m.item); err != nil {
				return err
			}
			if _, err := tx.Exec(`INSERT INTO cart(item_id,qty,added_at) VALUES(?,?,?) ON CONFLICT(item_id) DO UPDATE SET qty=round(qty+excluded.qty,3)`,
				m.item, -m.qty, now()); err != nil {
				return err
			}
			it, err := getItem(tx, m.item)
			if err != nil {
				return err
			}
			if err := capCart(tx, m.item, it.Qty); err != nil {
				return err
			}
		}
		return nil
	})
}
