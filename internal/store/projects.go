package store

import (
	"database/sql"
	"errors"
	"strings"

	"github.com/Lrnoxium/partpit/dil"
)

type Project struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Notes       string `json:"notes"`
	Status      string `json:"status"`
	StartedOn   string `json:"startedOn"`
	FinishedOn  string `json:"finishedOn"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
}

type ProjectInput struct {
	Name        string  `json:"name"`
	Description string  `json:"description"`
	Notes       *string `json:"notes"`
	Status      string  `json:"status"`
	StartedOn   string  `json:"startedOn"`
	FinishedOn  string  `json:"finishedOn"`
}

// ProjectUse bir projede harcanmış ve hâlâ iade edilmemiş malzeme toplamıdır.
type ProjectUse struct {
	ProjectID int64   `json:"projectId"`
	ItemID    int64   `json:"itemId"`
	Qty       float64 `json:"qty"`
	Cost      float64 `json:"cost"`
	LastAt    string  `json:"lastAt"`
}

var statuses = map[string]bool{"planned": true, "active": true, "paused": true, "done": true}

func (in *ProjectInput) check() error {
	in.Name, in.Description = clean(in.Name), clean(in.Description)
	if in.Name == "" {
		return bad("Projeye bir ad ver.")
	}
	if in.Status == "" {
		in.Status = "active"
	}
	if !statuses[in.Status] {
		return bad("Proje durumu anlaşılamadı.")
	}
	d, err := day(in.StartedOn)
	if err != nil {
		return err
	}
	in.StartedOn = d
	in.FinishedOn = clean(in.FinishedOn)
	if in.FinishedOn != "" {
		if in.FinishedOn, err = day(in.FinishedOn); err != nil {
			return err
		}
	}
	return nil
}

const projectCols = `id,name,description,notes,status,started_on,finished_on,created_at,updated_at`

func scanProject(r interface{ Scan(...any) error }) (Project, error) {
	var p Project
	err := r.Scan(&p.ID, &p.Name, &p.Description, &p.Notes, &p.Status, &p.StartedOn, &p.FinishedOn, &p.CreatedAt, &p.UpdatedAt)
	return p, err
}

func getProject(q querier, id int64) (Project, error) {
	p, err := scanProject(q.QueryRow(`SELECT `+projectCols+` FROM projects WHERE id=?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return p, notFound("Proje")
	}
	return p, err
}

func listProjects(q querier) ([]Project, error) {
	rows, err := q.Query(`SELECT ` + projectCols + ` FROM projects ORDER BY updated_at DESC,id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Project{}
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func listUses(q querier) ([]ProjectUse, error) {
	rows, err := q.Query(`SELECT project_id,item_id,round(-sum(qty),3),-sum(qty*unit_price),max(at)
		FROM movements WHERE project_id IS NOT NULL AND kind IN ('spend','return')
		GROUP BY project_id,item_id HAVING round(-sum(qty),3)>0 ORDER BY project_id,max(id) DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ProjectUse{}
	for rows.Next() {
		var u ProjectUse
		if err := rows.Scan(&u.ProjectID, &u.ItemID, &u.Qty, &u.Cost, &u.LastAt); err != nil {
			return nil, err
		}
		u.Cost = round6(u.Cost)
		out = append(out, u)
	}
	return out, rows.Err()
}

func usedInProject(q querier, projectID, itemID int64) (qty, cost float64, err error) {
	err = q.QueryRow(`SELECT round(coalesce(-sum(qty),0),3),coalesce(-sum(qty*unit_price),0) FROM movements
		WHERE project_id=? AND item_id=? AND kind IN ('spend','return')`, projectID, itemID).Scan(&qty, &cost)
	return
}

func insertProject(tx *sql.Tx, in ProjectInput) (int64, error) {
	if err := in.check(); err != nil {
		return 0, err
	}
	var dup int
	if err := tx.QueryRow(`SELECT count(*) FROM projects WHERE name=?`, in.Name).Scan(&dup); err != nil {
		return 0, err
	}
	if dup > 0 {
		return 0, conflict("“%s” adında bir proje zaten var.", in.Name)
	}
	notes := ""
	if in.Notes != nil {
		notes = *in.Notes
	}
	if in.Status == "done" && in.FinishedOn == "" {
		in.FinishedOn = today()
	}
	t := now()
	res, err := tx.Exec(`INSERT INTO projects(name,description,notes,status,started_on,finished_on,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`,
		in.Name, in.Description, notes, in.Status, in.StartedOn, in.FinishedOn, t, t)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func (s *Store) AddProject(in ProjectInput) (Project, error) {
	var p Project
	err := s.tx(func(tx *sql.Tx) error {
		id, err := insertProject(tx, in)
		if err != nil {
			return err
		}
		p, err = getProject(tx, id)
		return err
	})
	return p, err
}

func (s *Store) UpdateProject(id int64, in ProjectInput) (Project, error) {
	if err := in.check(); err != nil {
		return Project{}, err
	}
	var p Project
	err := s.tx(func(tx *sql.Tx) error {
		old, err := getProject(tx, id)
		if err != nil {
			return err
		}
		var dup int
		if err := tx.QueryRow(`SELECT count(*) FROM projects WHERE name=? AND id<>?`, in.Name, id).Scan(&dup); err != nil {
			return err
		}
		if dup > 0 {
			return conflict("“%s” adında bir proje zaten var.", in.Name)
		}
		notes := old.Notes
		if in.Notes != nil {
			notes = strings.TrimRight(*in.Notes, " \n\t")
		}
		switch {
		case in.Status != "done":
			in.FinishedOn = ""
		case in.FinishedOn == "" && old.Status == "done" && old.FinishedOn != "":
			in.FinishedOn = old.FinishedOn
		case in.FinishedOn == "":
			in.FinishedOn = today()
		}
		if _, err := tx.Exec(`UPDATE projects SET name=?,description=?,notes=?,status=?,started_on=?,finished_on=?,updated_at=? WHERE id=?`,
			in.Name, in.Description, notes, in.Status, in.StartedOn, in.FinishedOn, now(), id); err != nil {
			return err
		}
		if in.Name != old.Name {
			if _, err := tx.Exec(`UPDATE movements SET project_name=? WHERE project_id=?`, in.Name, id); err != nil {
				return err
			}
		}
		p, err = getProject(tx, id)
		return err
	})
	return p, err
}

// SetProjectNotes proje notlarını kaydeder (yazdıkça otomatik kayıt için).
func (s *Store) SetProjectNotes(id int64, notes string) error {
	return s.tx(func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE projects SET notes=?,updated_at=? WHERE id=?`, notes, now(), id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return notFound("Proje")
		}
		return nil
	})
}

// ReturnToStock projede harcanan malzemenin bir kısmını ya da tamamını stoğa geri koyar.
func (s *Store) ReturnToStock(projectID, itemID int64, qty float64, note string) error {
	if !validNumber(qty) || qty <= 0 {
		return bad("İade edilecek miktarı yaz.")
	}
	return s.tx(func(tx *sql.Tx) error {
		return returnToStock(tx, projectID, itemID, round3(qty), clean(note))
	})
}

func returnToStock(tx *sql.Tx, projectID, itemID int64, qty float64, note string) error {
	p, err := getProject(tx, projectID)
	if err != nil {
		return err
	}
	it, err := getItem(tx, itemID)
	if err != nil {
		return err
	}
	used, cost, err := usedInProject(tx, projectID, itemID)
	if err != nil {
		return err
	}
	if qty > used {
		return conflict("Bu projede %s %s %s kullanılmış, daha fazlası iade edilemez.", fmtQty(used), dil.Unit(it.Unit), it.Name)
	}
	if _, err := tx.Exec(`INSERT INTO movements(item_id,project_id,project_name,kind,qty,unit_price,note,at) VALUES(?,?,?,'return',?,?,?,?)`,
		itemID, projectID, p.Name, qty, round6(cost/used), note, now()); err != nil {
		return err
	}
	if err := revive(tx, itemID); err != nil {
		return err
	}
	_, err = tx.Exec(`UPDATE projects SET updated_at=? WHERE id=?`, now(), projectID)
	return err
}

// DeleteProject projeyi siler. İstenirse malzemeler stoğa döner; dosya silme çağıran tarafta yapılır.
func (s *Store) DeleteProject(id int64, returnItems bool) error {
	return s.tx(func(tx *sql.Tx) error {
		if _, err := getProject(tx, id); err != nil {
			return err
		}
		if returnItems {
			uses, err := listUses(tx)
			if err != nil {
				return err
			}
			for _, u := range uses {
				if u.ProjectID == id {
					if err := returnToStock(tx, id, u.ItemID, u.Qty, "Proje silindi"); err != nil {
						return err
					}
				}
			}
		}
		_, err := tx.Exec(`DELETE FROM projects WHERE id=?`, id)
		return err
	})
}

// ---------------------------------------------------------------- hareketler

type Movement struct {
	ID          int64   `json:"id"`
	Batch       string  `json:"batch"`
	ItemID      int64   `json:"itemId"`
	ItemName    string  `json:"itemName"`
	Unit        string  `json:"unit"`
	ProjectID   *int64  `json:"projectId"`
	ProjectName string  `json:"projectName"`
	Kind        string  `json:"kind"`
	Qty         float64 `json:"qty"`
	UnitPrice   float64 `json:"unitPrice"`
	Note        string  `json:"note"`
	At          string  `json:"at"`
}

type MovementFilter struct {
	ItemID, ProjectID int64
	Kind              string
	From, To          string // YYYY-MM-DD
	Limit             int
}

func listMovements(q querier, f MovementFilter) ([]Movement, error) {
	where, args := []string{"1=1"}, []any{}
	if f.ItemID != 0 {
		where, args = append(where, "m.item_id=?"), append(args, f.ItemID)
	}
	if f.ProjectID != 0 {
		where, args = append(where, "m.project_id=?"), append(args, f.ProjectID)
	}
	if f.Kind != "" {
		where, args = append(where, "m.kind=?"), append(args, f.Kind)
	}
	if f.From != "" {
		where, args = append(where, "substr(m.at,1,10)>=?"), append(args, f.From)
	}
	if f.To != "" {
		where, args = append(where, "substr(m.at,1,10)<=?"), append(args, f.To)
	}
	if f.Limit <= 0 {
		f.Limit = 200_000
	}
	args = append(args, f.Limit)
	rows, err := q.Query(`SELECT m.id,m.batch,m.item_id,i.name,i.unit,m.project_id,m.project_name,m.kind,m.qty,m.unit_price,m.note,m.at
		FROM movements m JOIN items i ON i.id=m.item_id WHERE `+strings.Join(where, " AND ")+` ORDER BY m.at DESC,m.id DESC LIMIT ?`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Movement{}
	for rows.Next() {
		var m Movement
		if err := rows.Scan(&m.ID, &m.Batch, &m.ItemID, &m.ItemName, &m.Unit, &m.ProjectID, &m.ProjectName, &m.Kind, &m.Qty, &m.UnitPrice, &m.Note, &m.At); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) Movements(f MovementFilter) (out []Movement, err error) {
	err = s.view(func(q querier) error { out, err = listMovements(q, f); return err })
	return
}
