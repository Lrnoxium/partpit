package store

import (
	"bytes"
	"math/rand"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func open(t *testing.T) *Store {
	t.Helper()
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

func item(t *testing.T, s *Store, id int64) Item {
	t.Helper()
	var it Item
	if err := s.view(func(q querier) (err error) { it, err = getItem(q, id); return }); err != nil {
		t.Fatal(err)
	}
	return it
}

// invariant: stok her zaman hareketlerin toplamına eşit.
func checkLedger(t *testing.T, s *Store) {
	t.Helper()
	s.view(func(q querier) error {
		rows, err := q.Query(`SELECT i.name,i.qty,round(coalesce((SELECT sum(qty) FROM movements WHERE item_id=i.id),0),3) FROM items i`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		for rows.Next() {
			var n string
			var a, b float64
			rows.Scan(&n, &a, &b)
			if a != b {
				t.Fatalf("%s: stok %v, hareket toplamı %v", n, a, b)
			}
		}
		return nil
	})
}

func TestSpendReducesStock(t *testing.T) {
	s := open(t)
	r := must(s.AddItem(ItemInput{Name: "10k direnç", Qty: 100, UnitPrice: 0.25, RecordedOn: "2026-12-01"}))
	e := must(s.AddItem(ItemInput{Name: "ESP32", Qty: 3, UnitPrice: 180}))
	if r.RecordedOn != "2026-12-01" || e.RecordedOn != today() {
		t.Fatal("kayıt tarihi yanlış", r.RecordedOn, e.RecordedOn)
	}
	p := must(s.AddProject(ProjectInput{Name: "Robot kol"}))
	if err := s.SetCart(r.ID, 12); err != nil {
		t.Fatal(err)
	}
	if err := s.SetCart(e.ID, 1); err != nil {
		t.Fatal(err)
	}
	if err := s.SetCart(e.ID, 4); err == nil {
		t.Fatal("stoktan fazlası sepete girdi")
	}
	res := must(s.Spend(SpendInput{ProjectID: p.ID, Note: "ilk montaj"}))
	if res.Lines != 2 || res.Cost != 183 {
		t.Fatalf("%+v", res)
	}
	if q := item(t, s, r.ID).Qty; q != 88 {
		t.Fatal(q)
	}
	if q := item(t, s, e.ID).Qty; q != 2 {
		t.Fatal(q)
	}
	st := must(s.State())
	if len(st.Cart) != 0 || len(st.Uses) != 2 {
		t.Fatalf("sepet %v, kullanım %v", st.Cart, st.Uses)
	}
	checkLedger(t, s)
	if _, err := s.Spend(SpendInput{ProjectID: p.ID}); err == nil {
		t.Fatal("boş sepet harcandı")
	}

	// geri al: stok döner, malzemeler sepete geri gelir
	if err := s.UndoSpend(res.Batch); err != nil {
		t.Fatal(err)
	}
	st = must(s.State())
	if item(t, s, r.ID).Qty != 100 || item(t, s, e.ID).Qty != 3 || len(st.Cart) != 2 || len(st.Uses) != 0 {
		t.Fatalf("geri alma eksik: %+v %+v", st.Cart, st.Uses)
	}
	if item(t, s, r.ID).UnitPrice != 0.25 {
		t.Fatal("fiyat bozuldu")
	}
	if err := s.UndoSpend(res.Batch); err == nil {
		t.Fatal("ikinci kez geri alındı")
	}
	checkLedger(t, s)
}

func TestSpendIsAllOrNothing(t *testing.T) {
	s := open(t)
	a := must(s.AddItem(ItemInput{Name: "A", Qty: 5, UnitPrice: 1}))
	b := must(s.AddItem(ItemInput{Name: "B", Qty: 5, UnitPrice: 1}))
	s.SetCart(a.ID, 5)
	s.SetCart(b.ID, 5)
	// Sepet dolduktan sonra stok düşerse sepet de kendini uydurur.
	must(s.AdjustItem(b.ID, 2, ""))
	st := must(s.State())
	for _, l := range st.Cart {
		if l.ItemID == b.ID && l.Qty != 2 {
			t.Fatal("sepet stokla uyumlu değil", l.Qty)
		}
	}
	// Doğrudan bozulmuş bir durum: yarım harcama olmamalı.
	s.db.Exec(`UPDATE items SET qty=1 WHERE id=?`, b.ID)
	_, err := s.Spend(SpendInput{NewProject: "X"})
	if err == nil || !strings.Contains(err.Error(), "B (stokta 1, sepette 2)") {
		t.Fatal(err)
	}
	if item(t, s, a.ID).Qty != 5 {
		t.Fatal("yarım harcama yapıldı")
	}
	if n := len(must(s.State()).Projects); n != 0 {
		t.Fatal("başarısız harcama proje bıraktı")
	}
}

func TestReturnAndAverageCost(t *testing.T) {
	s := open(t)
	a := must(s.AddItem(ItemInput{Name: "Servo", Qty: 10, UnitPrice: 100}))
	s.SetCart(a.ID, 4)
	res := must(s.Spend(SpendInput{NewProject: "Kol"}))
	up := must(s.StockUp(a.ID, StockIn{Qty: 6, UnitPrice: 200})) // 6x100 + 6x200 -> 150
	if up.Qty != 12 || up.UnitPrice != 150 {
		t.Fatalf("%+v", up)
	}
	if err := s.ReturnToStock(res.ProjectID, a.ID, 5, ""); err == nil {
		t.Fatal("kullanılandan fazlası iade edildi")
	}
	if err := s.ReturnToStock(res.ProjectID, a.ID, 1, ""); err != nil {
		t.Fatal(err)
	}
	it := item(t, s, a.ID)
	if it.Qty != 13 || it.UnitPrice != round6((12*150.0+100)/13) {
		t.Fatalf("%+v", it)
	}
	u := must(s.State()).Uses
	if len(u) != 1 || u[0].Qty != 3 || u[0].Cost != 300 {
		t.Fatalf("%+v", u)
	}
	if err := s.UndoSpend(res.Batch); err == nil {
		t.Fatal("bir kısmı iade edilmiş harcama tümden geri alındı")
	}
	checkLedger(t, s)

	// Silinen malzeme projeden iade edilince geri gelir.
	s.DeleteItem(a.ID)
	if !item(t, s, a.ID).Deleted {
		t.Fatal("silinmedi")
	}
	if err := s.DeleteProject(res.ProjectID, true); err != nil {
		t.Fatal(err)
	}
	it = item(t, s, a.ID)
	if it.Deleted || it.Qty != 16 {
		t.Fatalf("%+v", it)
	}
	checkLedger(t, s)
	mv := must(s.Movements(MovementFilter{ItemID: a.ID}))
	if mv[0].ProjectName != "Kol" || mv[0].ProjectID != nil {
		t.Fatalf("%+v", mv[0])
	}
}

func TestPriceCorrectionRewritesSinglePurchase(t *testing.T) {
	s := open(t)
	a := must(s.AddItem(ItemInput{Name: "LED", Qty: 50, UnitPrice: 20})) // 2,0 yerine 20 yazılmış
	s.SetCart(a.ID, 10)
	res := must(s.Spend(SpendInput{NewProject: "Lamba"}))
	must(s.UpdateItem(a.ID, ItemInput{Name: "LED", Qty: 40, UnitPrice: 2}))
	if c := must(s.State()).Uses[0].Cost; c != 20 {
		t.Fatal("proje maliyeti düzelmedi", c)
	}
	must(s.StockUp(a.ID, StockIn{Qty: 40, UnitPrice: 4}))
	must(s.UpdateItem(a.ID, ItemInput{Name: "LED", Qty: 80, UnitPrice: 5}))
	if c := must(s.State()).Uses[0].Cost; c != 20 {
		t.Fatal("birden çok alışta geçmiş değişti", c)
	}
	_ = res
	// düzenlemede miktar değişince sayım düzeltmesi yazılır
	it := must(s.UpdateItem(a.ID, ItemInput{Name: "LED", Qty: 75.5, UnitPrice: 5, Unit: "metre"}))
	if it.Qty != 75.5 || it.Unit != "metre" {
		t.Fatalf("%+v", it)
	}
	checkLedger(t, s)
}

func TestDecimalsDoNotDrift(t *testing.T) {
	s := open(t)
	a := must(s.AddItem(ItemInput{Name: "Lehim teli", Unit: "gram", Qty: 0.3, UnitPrice: 1}))
	for range 3 {
		if err := s.SetCart(a.ID, 0.1); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Spend(SpendInput{NewProject: newBatch()}); err != nil {
			t.Fatal(err)
		}
	}
	if q := item(t, s, a.ID).Qty; q != 0 {
		t.Fatal(q)
	}
	checkLedger(t, s)
}

func TestRandomOperationsKeepLedger(t *testing.T) {
	s := open(t)
	r := rand.New(rand.NewSource(7))
	var ids []int64
	for i := range 12 {
		ids = append(ids, must(s.AddItem(ItemInput{Name: string(rune('A' + i)), Qty: float64(r.Intn(40)), UnitPrice: r.Float64() * 90})).ID)
	}
	p1 := must(s.AddProject(ProjectInput{Name: "P1"})).ID
	p2 := must(s.AddProject(ProjectInput{Name: "P2"})).ID
	var batches []string
	for range 600 {
		id := ids[r.Intn(len(ids))]
		p := p1
		if r.Intn(2) == 0 {
			p = p2
		}
		switch r.Intn(7) {
		case 0:
			s.StockUp(id, StockIn{Qty: float64(1 + r.Intn(20)), UnitPrice: r.Float64() * 50})
		case 1, 2:
			s.SetCart(id, float64(1+r.Intn(6)))
		case 3:
			if res, err := s.Spend(SpendInput{ProjectID: p}); err == nil {
				batches = append(batches, res.Batch)
			}
		case 4:
			s.ReturnToStock(p, id, float64(1+r.Intn(4)), "")
		case 5:
			if len(batches) > 0 {
				s.UndoSpend(batches[r.Intn(len(batches))])
			}
		case 6:
			s.AdjustItem(id, float64(r.Intn(30)), "")
		}
	}
	checkLedger(t, s)
	for _, u := range must(s.State()).Uses {
		if u.Qty <= 0 || u.Cost < -0.01 {
			t.Fatalf("%+v", u)
		}
	}
}

func TestFilesAndBackup(t *testing.T) {
	s := open(t)
	it := must(s.AddItem(ItemInput{Name: "Sensör", Qty: 2, UnitPrice: 40}))
	p := must(s.AddProject(ProjectInput{Name: "Sera"}))
	f := must(s.AddFile(strings.NewReader("şema"), FileInput{Name: `C:\x\Güç katı: "v2".pdf`, ProjectID: &p.ID}))
	if f.Name != "Güç katı_ _v2_.pdf" || f.Size != 5 || f.Mime != "application/pdf" {
		t.Fatalf("%+v", f)
	}
	f = must(s.UpdateFile(f.ID, FileInput{Name: "Güç katı.pdf", ProjectID: &p.ID, ItemID: &it.ID}))
	_, path, err := s.FilePath(f.ID)
	if err != nil || filepath.Base(path) != "Güç katı.pdf" {
		t.Fatal(path, err)
	}
	if err := s.SaveThumb(f.ID, bytes.NewReader([]byte("webp"))); err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	if err := s.WriteBackup(&buf); err != nil {
		t.Fatal(err)
	}
	zp := filepath.Join(t.TempDir(), "yedek.zip")
	os.WriteFile(zp, buf.Bytes(), 0o644)

	// yedekten sonra her şeyi boz
	if err := s.DeleteFile(f.ID, nil); err != nil {
		t.Fatal(err)
	}
	s.AdjustItem(it.ID, 0, "")
	s.DeleteProject(p.ID, false)
	if err := s.Restore(zp); err != nil {
		t.Fatal(err)
	}
	st := must(s.State())
	if len(st.Files) != 1 || st.Files[0].Missing || !st.Files[0].HasThumb || len(st.Projects) != 1 || item(t, s, it.ID).Qty != 2 {
		t.Fatalf("%+v", st)
	}
	if b, _ := os.ReadFile(path); string(b) != "şema" {
		t.Fatalf("dosya geri gelmedi: %q", b)
	}
	// bozuk ve yabancı dosyalar reddedilir, veri yerinde kalır
	os.WriteFile(zp, []byte("zip değil"), 0o644)
	if err := s.Restore(zp); err == nil {
		t.Fatal("bozuk yedek kabul edildi")
	}
	if len(must(s.State()).Files) != 1 {
		t.Fatal("bozuk yedek veriyi etkiledi")
	}
	if err := s.AutoBackup(); err != nil || s.LastAutoBackup() != today() {
		t.Fatal(err, s.LastAutoBackup())
	}
}

func TestSafeName(t *testing.T) {
	for in, want := range map[string]string{
		"../../etc/passwd": "passwd", "con.txt": "_con.txt", "  .. ": "dosya", "a/b\\ç.ino": "ç.ino",
		"şema?.kicad_sch": "şema_.kicad_sch", "nokta.": "nokta",
	} {
		if got := SafeName(in); got != want {
			t.Errorf("%q -> %q, beklenen %q", in, got, want)
		}
	}
	long := SafeName(strings.Repeat("ğ", 400) + ".stl")
	if !strings.HasSuffix(long, ".stl") || len(long) > 230 {
		t.Error(len(long))
	}
}

func TestReopenKeepsData(t *testing.T) {
	dir := filepath.Join(t.TempDir(), ".gizli", "Deniz Öğretmen #1 %20 veri; a&b=c")
	s := must(Open(dir))
	must(s.AddItem(ItemInput{Name: "x", Qty: 1}))
	s.Close()
	s = must(Open(dir))
	defer s.Close()
	st := must(s.State())
	if len(st.Items) != 1 || len(st.Categories) != len(DefaultCategories) {
		t.Fatal(len(st.Items), len(st.Categories))
	}
}
