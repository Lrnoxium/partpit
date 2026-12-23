package store

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"
)

// esitle gerçek eşitlemenin yaptığını yapar: a (bilgisayar) önce b'yi (telefon) alır, sonra sonucu ona verir.
func esitle(t testing.TB, a, b *Store) *MergeResult {
	t.Helper()
	wire := func(s *Snapshot) *Snapshot { // ağdan geçmiş gibi: JSON'a çevir ve geri oku
		j, err := json.Marshal(s)
		if err != nil {
			t.Fatal(err)
		}
		var out Snapshot
		if err := json.Unmarshal(j, &out); err != nil {
			t.Fatal(err)
		}
		return &out
	}
	res, err := a.Merge(wire(must(b.Snapshot())))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.Merge(wire(must(a.Snapshot()))); err != nil {
		t.Fatal(err)
	}
	for _, p := range [][2]*Store{{a, b}, {b, a}} {
		for _, n := range must(p[0].Needs(0)) {
			path, thumb, err := p[1].Content(n.UID, n.CMT)
			if err != nil {
				t.Fatalf("içerik yok: %+v %v", n, err)
			}
			f, _ := os.Open(path)
			err = p[0].PutContent(n.UID, n.CMT, f)
			f.Close()
			if err != nil {
				t.Fatal(err)
			}
			if thumb != "" {
				f, _ := os.Open(thumb)
				p[0].PutThumb(n.UID, f)
				f.Close()
			}
		}
	}
	return res
}

// dokum cihaza özgü numaralar dışında her şeyi karşılaştırılabilir metne döker.
func dokum(t testing.TB, s *Store) string {
	t.Helper()
	st := must(s.State())
	cat, proj, item, folder := map[int64]string{}, map[int64]string{}, map[int64]string{}, map[int64]string{}
	var out []string
	for _, c := range st.Categories {
		cat[c.ID] = c.Name
		out = append(out, fmt.Sprintf("kategori %s %s %d", c.Name, c.Icon, c.Position))
	}
	for _, f := range st.Folders {
		folder[f.ID] = f.Name
		out = append(out, "klasör "+f.Name)
	}
	for _, p := range st.Projects {
		proj[p.ID] = p.Name
		out = append(out, fmt.Sprintf("proje %s|%s|%s|%s|%s", p.Name, p.Status, p.Notes, p.Description, p.FinishedOn))
	}
	ref := func(m map[int64]string, id *int64) string {
		if id == nil {
			return "-"
		}
		return m[*id]
	}
	for _, i := range st.Items {
		item[i.ID] = i.Name
		out = append(out, fmt.Sprintf("malzeme %s|%s|%v|%.4f|%s|%v|%v|foto:%v", i.Name, ref(cat, i.CategoryID), i.Qty, i.UnitPrice, i.Location, i.MinQty, i.Deleted, i.PhotoID != nil))
	}
	for _, u := range st.Uses {
		out = append(out, fmt.Sprintf("kullanım %s|%s|%v|%.3f", proj[u.ProjectID], item[u.ItemID], u.Qty, u.Cost))
	}
	for _, m := range must(s.Movements(MovementFilter{})) {
		out = append(out, fmt.Sprintf("hareket %s|%s|%s|%v|%.4f|%s", m.ItemName, m.Kind, m.ProjectName, m.Qty, m.UnitPrice, m.Note))
	}
	for _, f := range st.Files {
		body := "yok"
		if _, p, err := s.FilePath(f.ID); err == nil {
			b, _ := os.ReadFile(p)
			body = string(b)
		}
		out = append(out, fmt.Sprintf("dosya %s|%s|%d|%s|%s|%s|%s|küçük:%v", f.Name, f.Kind, f.Size, ref(folder, f.FolderID), ref(proj, f.ProjectID), ref(item, f.ItemID), body, f.HasThumb))
	}
	sort.Strings(out)
	return strings.Join(out, "\n")
}

func same(t testing.TB, a, b *Store) {
	t.Helper()
	x, y := dokum(t, a), dokum(t, b)
	if x != y {
		xs, ys := strings.Split(x, "\n"), strings.Split(y, "\n")
		in := func(l []string, s string) bool { i := sort.SearchStrings(l, s); return i < len(l) && l[i] == s }
		for _, l := range xs {
			if !in(ys, l) {
				t.Errorf("yalnız A: %s", l)
			}
		}
		for _, l := range ys {
			if !in(xs, l) {
				t.Errorf("yalnız B: %s", l)
			}
		}
		t.FailNow()
	}
	if fa, fb := must(a.Fingerprint()), must(b.Fingerprint()); fa != fb {
		t.Fatalf("özetler farklı: %s %s", fa, fb)
	}
	checkLedger(t.(*testing.T), a)
	checkLedger(t.(*testing.T), b)
}

func byName(t testing.TB, s *Store, name string) Item {
	t.Helper()
	for _, i := range must(s.State()).Items {
		if i.Name == name {
			return i
		}
	}
	t.Fatalf("%s bulunamadı", name)
	return Item{}
}

func TestMergeBasics(t *testing.T) {
	pc, tel := open(t), open(t)
	tel.SetSide(true)
	if must(pc.Fingerprint()) != must(tel.Fingerprint()) {
		t.Fatal("iki yeni kurulum birbirinin aynısı olmalı")
	}
	cat := must(pc.State()).Categories[0].ID
	r := must(pc.AddItem(ItemInput{Name: "10k direnç", Qty: 100, UnitPrice: 0.1, CategoryID: &cat}))
	p := must(pc.AddProject(ProjectInput{Name: "Robot"}))
	pc.SetCart(r.ID, 10)
	must(pc.Spend(SpendInput{ProjectID: p.ID}))
	must(pc.AddFile(strings.NewReader("şema"), FileInput{Name: "şema.txt", ProjectID: &p.ID}))
	foto := must(pc.AddFile(strings.NewReader("jpg"), FileInput{Name: "foto.webp", Kind: "photo", ItemID: &r.ID}))
	pc.SaveThumb(foto.ID, strings.NewReader("küçük"))
	must(pc.SetPhoto(r.ID, foto.ID))
	esitle(t, pc, tel)
	same(t, pc, tel)
	if n := len(must(tel.State()).Categories); n != len(DefaultCategories) {
		t.Fatal("kategoriler ikilendi", n)
	}

	// Aynı anda iki yerde: telefonda harcama ve ad değişikliği, bilgisayarda alış ve konum değişikliği.
	ti := byName(t, tel, "10k direnç")
	tp := must(tel.State()).Projects[0]
	tel.SetCart(ti.ID, 20)
	must(tel.Spend(SpendInput{ProjectID: tp.ID, Note: "atölyede"}))
	must(tel.AddItem(ItemInput{Name: "Sensör", Qty: 2, UnitPrice: 50}))
	must(pc.StockUp(r.ID, StockIn{Qty: 90, UnitPrice: 0.3}))
	must(pc.UpdateProject(p.ID, ProjectInput{Name: "Robot kol", Status: "active"}))
	esitle(t, pc, tel)
	same(t, pc, tel)
	it := byName(t, pc, "10k direnç")
	if it.Qty != 160 { // 100-10-20+90
		t.Fatal(it.Qty)
	}
	u := must(tel.State()).Uses
	if len(u) != 1 || u[0].Qty != 30 {
		t.Fatalf("%+v", u)
	}
	// Eşitlendikten sonra değişiklik yoksa ikinci tur hiçbir şey yazmaz.
	if res := esitle(t, pc, tel); res.Changed != 0 {
		t.Fatal("boş eşitleme satır değiştirdi", res.Changed)
	}
}

func TestMergeDeletesAndConflicts(t *testing.T) {
	pc, tel := open(t), open(t)
	tel.SetSide(true)
	r := must(pc.AddItem(ItemInput{Name: "Servo", Qty: 3, UnitPrice: 50}))
	p := must(pc.AddProject(ProjectInput{Name: "Kol"}))
	q := must(pc.AddProject(ProjectInput{Name: "Sera"}))
	f := must(pc.AddFile(strings.NewReader("a"), FileInput{Name: "a.txt", ProjectID: &p.ID}))
	must(pc.SaveFolder(0, "Fişler"))
	esitle(t, pc, tel)

	// İki taraf da son parçaları harcıyor: 2 + 2 > 3
	pc.SetCart(r.ID, 2)
	res := must(pc.Spend(SpendInput{ProjectID: p.ID}))
	ti := byName(t, tel, "Servo")
	tel.SetCart(ti.ID, 2)
	var tq int64
	for _, x := range must(tel.State()).Projects {
		if x.Name == "Sera" {
			tq = x.ID
		}
	}
	must(tel.Spend(SpendInput{ProjectID: tq}))
	m := esitle(t, pc, tel)
	same(t, pc, tel)
	if len(m.Clamped) != 1 || m.Clamped[0] != "Servo" || byName(t, tel, "Servo").Qty != 0 {
		t.Fatalf("%+v %v", m, byName(t, tel, "Servo").Qty)
	}

	// Geri alma, dosya ve proje silme karşıya geçer.
	if err := pc.UndoSpend(res.Batch); err != nil {
		t.Fatal(err)
	}
	pc.DeleteFile(f.ID, nil)
	pc.DeleteProject(q.ID, true)
	esitle(t, pc, tel)
	same(t, pc, tel)
	if st := must(tel.State()); len(st.Files) != 0 || len(st.Projects) != 1 {
		t.Fatalf("%+v", st)
	}

	// Bilgisayarda silinen proje telefonda sonradan değiştirildiyse kalır.
	tk := must(tel.State()).Projects[0]
	pc.DeleteProject(p.ID, false)
	time.Sleep(3 * time.Millisecond)
	tel.SetProjectNotes(tk.ID, "önemli")
	esitle(t, pc, tel)
	same(t, pc, tel)
	if st := must(pc.State()); len(st.Projects) != 1 || st.Projects[0].Notes != "önemli" {
		t.Fatalf("%+v", st.Projects)
	}
	// Tersi: önce değiştirildi, sonra silindi: silinir.
	tel.SetProjectNotes(tk.ID, "eski")
	time.Sleep(3 * time.Millisecond)
	pc.DeleteProject(must(pc.State()).Projects[0].ID, false)
	esitle(t, pc, tel)
	same(t, pc, tel)
	if len(must(tel.State()).Projects) != 0 {
		t.Fatal("silinen proje geri geldi")
	}

	// İki cihazda ayrı açılan aynı adlı klasör ve kategori tek olur.
	a := must(pc.SaveFolder(0, "Faturalar"))
	b := must(tel.SaveFolder(0, "Faturalar"))
	must(pc.AddFile(strings.NewReader("1"), FileInput{Name: "1.txt", FolderID: &a.ID}))
	must(tel.AddFile(strings.NewReader("2"), FileInput{Name: "2.txt", FolderID: &b.ID}))
	esitle(t, pc, tel)
	same(t, pc, tel)
	n := 0
	for _, x := range must(pc.State()).Folders {
		if x.Name == "Faturalar" {
			n++
		}
	}
	if n != 1 {
		t.Fatal("klasör ikilendi", n)
	}
}

func TestMergeFileEditedOutside(t *testing.T) {
	pc, tel := open(t), open(t)
	tel.SetSide(true)
	f := must(pc.AddFile(strings.NewReader("ilk"), FileInput{Name: "kod.ino"}))
	esitle(t, pc, tel)
	_, path, _ := pc.FilePath(f.ID)
	time.Sleep(5 * time.Millisecond)
	os.WriteFile(path, []byte("düzenlenmiş sürüm"), 0o644) // Arduino IDE'de kaydedildi
	os.Chtimes(path, time.Now().Add(5*time.Second), time.Now().Add(5*time.Second))
	esitle(t, pc, tel)
	same(t, pc, tel)
	// telefonda adı değişti
	tf := must(tel.State()).Files[0]
	must(tel.UpdateFile(tf.ID, FileInput{Name: "ana kod.ino"}))
	esitle(t, pc, tel)
	same(t, pc, tel)
	if _, p, err := pc.FilePath(f.ID); err != nil || filepath.Base(p) != "ana kod.ino" {
		t.Fatal(p, err)
	}
	// diskten kaybolan dosya diğer cihazdan geri gelir
	_, p, _ := pc.FilePath(f.ID)
	os.Remove(p)
	esitle(t, pc, tel)
	same(t, pc, tel)
	// büyük dosya telefona kendiliğinden inmez, istenince gelir
	big := must(pc.AddFile(strings.NewReader(strings.Repeat("x", 5000)), FileInput{Name: "video.mp4"}))
	tel.Merge(must(pc.Snapshot()))
	if n := must(tel.Needs(1000)); len(n) != 0 {
		t.Fatalf("%+v", n)
	}
	for _, x := range must(tel.State()).Files {
		if x.Name == "video.mp4" {
			if !x.Missing {
				t.Fatal("yok görünmeli")
			}
			tel.WantFile(x.ID, true)
		}
	}
	if n := must(tel.Needs(1000)); len(n) != 1 || n[0].Size != 5000 {
		t.Fatalf("%+v", n)
	}
	_ = big
}

// Saati geri kalmış telefonda yapılan değişiklik, daha önce görülen bilgisayar değişikliğini ezebilmeli.
func TestMergeSurvivesClockSkew(t *testing.T) {
	pc, tel := open(t), open(t)
	tel.SetSide(true)
	pc.db.Exec(`UPDATE clock SET last=last+7200000+?`, time.Now().UnixMilli()) // bilgisayar 2 saat ileride
	r := must(pc.AddItem(ItemInput{Name: "Röle", Qty: 1, UnitPrice: 1}))
	esitle(t, pc, tel)
	ti := byName(t, tel, "Röle")
	must(tel.UpdateItem(ti.ID, ItemInput{Name: "Röle", Qty: 1, UnitPrice: 1, Location: "Çekmece 3"}))
	esitle(t, pc, tel)
	same(t, pc, tel)
	if l := item(t, pc, r.ID).Location; l != "Çekmece 3" {
		t.Fatalf("telefondaki değişiklik kayboldu: %q", l)
	}
}

// Saat bir kez ileri kaçıp düzelince iki cihaz da "son damga + 1" verir; aynı satır ikisinde de değişse bile eşitlenmeli.
func TestMergeSameStamp(t *testing.T) {
	pc, tel := open(t), open(t)
	tel.SetSide(true)
	must(pc.AddItem(ItemInput{Name: "Röle", Qty: 1, UnitPrice: 1}))
	esitle(t, pc, tel)
	for _, s := range []*Store{pc, tel} {
		must(s.db.Exec(`UPDATE clock SET last=?`, time.Now().UnixMilli()+3600_000))
	}
	for round := range 6 {
		for i, s := range []*Store{pc, tel} {
			must(s.UpdateItem(byName(t, s, "Röle").ID, ItemInput{Name: "Röle", Qty: 1, UnitPrice: 1, Location: fmt.Sprintf("Kutu %d-%d", round, i)}))
		}
		esitle(t, pc, tel)
		same(t, pc, tel)
	}
}

func TestMergeRandom(t *testing.T) {
	for seed := int64(1); seed <= 12; seed++ {
		r := rand.New(rand.NewSource(seed))
		dev := []*Store{open(t), open(t)}
		dev[1].SetSide(true)
		batches := []string{}
		for round := 0; round < 14; round++ {
			for step := 0; step < 18; step++ {
				s := dev[r.Intn(2)]
				st := must(s.State())
				var it *Item
				if len(st.Items) > 0 {
					it = &st.Items[r.Intn(len(st.Items))]
				}
				var p *Project
				if len(st.Projects) > 0 {
					p = &st.Projects[r.Intn(len(st.Projects))]
				}
				tag := fmt.Sprintf("%d-%d-%d", seed, round, step)
				switch k := r.Intn(17); {
				case k <= 1 || it == nil:
					c := st.Categories[r.Intn(len(st.Categories))].ID
					must(s.AddItem(ItemInput{Name: "M" + tag, Qty: float64(r.Intn(20)), UnitPrice: float64(r.Intn(900)) / 7, CategoryID: &c}))
				case k == 2 || p == nil:
					must(s.AddProject(ProjectInput{Name: "P" + tag}))
				case k <= 5:
					s.SetCart(it.ID, float64(1+r.Intn(5)))
					if res, err := s.Spend(SpendInput{ProjectID: p.ID}); err == nil {
						batches = append(batches, res.Batch)
					}
				case k == 6:
					must(s.StockUp(it.ID, StockIn{Qty: float64(1 + r.Intn(9)), UnitPrice: float64(r.Intn(500)) / 3}))
				case k == 7:
					s.ReturnToStock(p.ID, it.ID, float64(1+r.Intn(3)), "")
				case k == 8 && len(batches) > 0:
					s.UndoSpend(batches[r.Intn(len(batches))])
				case k == 9:
					must(s.AdjustItem(it.ID, float64(r.Intn(15)), "sayım"))
				case k == 10:
					must(s.UpdateItem(it.ID, ItemInput{Name: it.Name, Qty: it.Qty, UnitPrice: float64(r.Intn(100)), Location: "K" + tag}))
				case k == 11:
					s.DeleteItem(it.ID)
				case k == 12:
					s.DeleteProject(p.ID, r.Intn(2) == 0)
				case k == 13:
					must(s.AddFile(strings.NewReader(tag), FileInput{Name: "d" + tag + ".txt", ProjectID: &p.ID, ItemID: &it.ID}))
				case k == 14 && len(st.Files) > 0:
					s.DeleteFile(st.Files[r.Intn(len(st.Files))].ID, nil)
				case k == 15:
					s.SetProjectNotes(p.ID, "not "+tag)
				case k == 16:
					s.SaveCategory(st.Categories[r.Intn(len(st.Categories))].ID, "Kat"+tag, "box")
				}
			}
			esitle(t, dev[0], dev[1])
			same(t, dev[0], dev[1])
		}
	}
}

// 1.0 programının ürettiği gerçek veriyle yükseltme.
func TestUpgradeFromRelease1(t *testing.T) {
	bin := os.Getenv("PARTPIT_1_0")
	if bin == "" {
		t.Skip("PARTPIT_1_0 verilmedi")
	}
	dir := os.Getenv("PARTPIT_1_0_VERI")
	tmp := t.TempDir()
	if out, err := exec.Command("cp", "-a", dir+"/.", tmp).CombinedOutput(); err != nil {
		t.Fatal(string(out))
	}
	s := must(Open(tmp))
	defer s.Close()
	checkLedger(t, s)
	st := must(s.State())
	if len(st.Items) < 20 || len(st.Projects) < 3 || len(st.Files) == 0 {
		t.Fatal(len(st.Items), len(st.Projects), len(st.Files))
	}
	for _, i := range st.Items {
		qty, price, known, err := replay(s.db, i.ID)
		if err != nil || qty != i.Qty || (known && price != i.UnitPrice) {
			t.Fatalf("%s: %v/%v, hareketlerden %v/%v %v", i.Name, i.Qty, i.UnitPrice, qty, price, err)
		}
	}
	for _, f := range st.Files {
		if f.Missing {
			t.Fatal("dosya kayboldu", f.Name)
		}
	}
	if m, _ := filepath.Glob(filepath.Join(tmp, BackupsDir, "yukseltme-oncesi-*.db")); len(m) != 1 {
		t.Fatal("yükseltme öncesi yedek yok")
	}
	tel := open(t)
	esitle(t, s, tel)
	same(t, s, tel)
	t.Logf("%d malzeme, %d proje, %d dosya yükseltildi", len(st.Items), len(st.Projects), len(st.Files))
}

func TestSpecs(t *testing.T) {
	pc, tel := open(t), open(t)
	tel.SetSide(true)
	esitle(t, pc, tel)
	st := must(pc.State())
	var pil *Category
	for i := range st.Categories {
		if st.Categories[i].Base == "Güç ve pil" {
			pil = &st.Categories[i]
		}
	}
	if pil == nil {
		t.Fatal("hazır kategori tanınmadı")
	}
	in := ItemInput{Name: "LiPo pil 4S", Qty: 2, UnitPrice: 900, CategoryID: &pil.ID, Type: "lipo",
		Specs: [][2]string{{"Hücre", "4S (14,8 V)"}, {"Kapasite", " 1500 mAh "}, {"", "x"}, {"Boş", " "}, {"Hücre", "6S (22,2 V)"}}}
	it := must(pc.AddItem(in))
	want := [][2]string{{"Hücre", "6S (22,2 V)"}, {"Kapasite", "1500 mAh"}}
	if it.Type != "lipo" || !reflect.DeepEqual(it.Specs, want) {
		t.Fatalf("%q %v", it.Type, it.Specs)
	}
	esitle(t, pc, tel)
	same(t, pc, tel)
	other := must(tel.State()).Items[0]
	if other.Type != "lipo" || !reflect.DeepEqual(other.Specs, want) {
		t.Fatalf("telefonda %q %v", other.Type, other.Specs)
	}
	// Yalnızca özellik değişince de karşıya geçmeli
	in.Specs = [][2]string{{"Hücre", "4S (14,8 V)"}}
	must(tel.UpdateItem(other.ID, in))
	esitle(t, pc, tel)
	same(t, pc, tel)
	if got := must(pc.State()).Items[0].Specs; len(got) != 1 || got[0][1] != "4S (14,8 V)" {
		t.Fatal(got)
	}
	// Adı değişen hazır kategori kataloğunu korur, yeni açılanın kataloğu yoktur
	if c := must(pc.SaveCategory(pil.ID, "Bataryalar", "battery")); c.Base != "Güç ve pil" {
		t.Fatal(c)
	}
	if c := must(pc.SaveCategory(0, "Drone", "box")); c.Base != "" {
		t.Fatal(c)
	}
	many := in
	for i := range maxSpecs + 1 {
		many.Specs = append(many.Specs, [2]string{fmt.Sprint("ö", i), "1"})
	}
	if _, err := pc.AddItem(many); err == nil {
		t.Fatal("özellik sınırı işlemedi")
	}
}
