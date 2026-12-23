package link

import (
	"context"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Lrnoxium/partpit/internal/store"
)

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

func freePort() int {
	l := must(net.Listen("tcp4", "127.0.0.1:0"))
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

func device(t *testing.T, role Role, name string, port int) (*store.Store, *Manager) {
	st := must(store.Open(t.TempDir()))
	m := must(New(st, role, name, port))
	st.OnChange = m.Changed
	m.Start()
	t.Cleanup(func() { m.Stop(); time.Sleep(50 * time.Millisecond); st.Close() })
	return st, m
}

func until(t *testing.T, what string, fn func() bool) {
	t.Helper()
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if fn() {
			return
		}
	}
	t.Fatal("zaman aşımı: " + what)
}

func TestPairAndSync(t *testing.T) {
	port := freePort()
	addr := net.JoinHostPort("127.0.0.1", itoa(port))
	telSt, tel := device(t, Phone, "Deniz’in telefonu", port)
	pcSt, pc := device(t, PC, "ATOLYE-PC", port)
	ctx := context.Background()

	// kod ekranı açık değilken telefon ağa kapalıdır
	if _, err := net.DialTimeout("tcp4", addr, time.Second); err == nil {
		t.Fatal("eşleştirme yokken bağlantı noktası açık")
	}
	if _, err := pc.Pair(ctx, "AAAA-BBBB", addr); err == nil {
		t.Fatal("kapalı telefona bağlandı")
	}

	it := must(pcSt.AddItem(store.ItemInput{Name: "ESP32", Qty: 4, UnitPrice: 180}))
	pr := must(pcSt.AddProject(store.ProjectInput{Name: "Sera"}))
	must(pcSt.AddFile(strings.NewReader("şema içeriği"), store.FileInput{Name: "şema.txt", ProjectID: &pr.ID}))
	foto := must(pcSt.AddFile(strings.NewReader("foto"), store.FileInput{Name: "foto.webp", Kind: "photo", ItemID: &it.ID}))
	pcSt.SaveThumb(foto.ID, strings.NewReader("küçük"))
	must(pcSt.SetPhoto(it.ID, foto.ID))

	code := must(tel.ShowCode()).Code
	if len(code) != 8 {
		t.Fatal(code)
	}
	if _, err := pc.Pair(ctx, "2222-3333", addr); err == nil || !strings.Contains(err.Error(), "Kod yanlış") {
		t.Fatal(err)
	}
	p, err := pc.Pair(ctx, strings.ToLower(code[:4])+" - "+code[4:], addr)
	if err != nil || p.Name != "Deniz’in telefonu" {
		t.Fatal(p, err)
	}
	if s := tel.Status(); s.Code != "" || len(s.Peers) != 1 || s.Peers[0].Name != "ATOLYE-PC" {
		t.Fatalf("%+v", s)
	}

	// arka planda kendiliğinden eşitlenir
	until(t, "ilk eşitleme", func() bool {
		st := must(telSt.State())
		return len(st.Items) == 1 && st.Items[0].Qty == 4 && len(st.Files) == 2 && !st.Files[0].Missing && !st.Files[1].Missing
	})
	until(t, "son eşitleme saati", func() bool { return tel.Status().Peers[0].LastSync > 0 && pc.Status().Peers[0].LastSync > 0 })
	st := must(telSt.State())
	for _, f := range st.Files {
		_, path, err := telSt.FilePath(f.ID)
		b, _ := os.ReadFile(path)
		if err != nil || (f.Name == "şema.txt" && string(b) != "şema içeriği") || (f.Kind == "photo" && !f.HasThumb) {
			t.Fatalf("%+v %q %v", f, b, err)
		}
	}

	// telefonda harca: bilgisayara birkaç saniyede geçer
	telSt.SetCart(st.Items[0].ID, 1)
	must(telSt.Spend(store.SpendInput{ProjectID: st.Projects[0].ID}))
	until(t, "telefondaki harcama", func() bool { return must(pcSt.State()).Items[0].Qty == 3 })
	// bilgisayarda değişiklik: telefona geçer
	must(pcSt.StockUp(it.ID, store.StockIn{Qty: 6, UnitPrice: 90}))
	until(t, "bilgisayardaki alış", func() bool { return must(telSt.State()).Items[0].Qty == 9 })
	if a, b := must(pcSt.Fingerprint()), must(telSt.Fingerprint()); a != b {
		t.Fatal(a, b)
	}

	// büyük dosya telefona kendiliğinden inmez, istenince iner
	big := must(pcSt.AddFile(strings.NewReader(strings.Repeat("x", phoneLimit+10)), store.FileInput{Name: "video.mp4"}))
	var tid int64
	until(t, "büyük dosyanın kaydı", func() bool {
		for _, f := range must(telSt.State()).Files {
			if f.Name == "video.mp4" {
				tid = f.ID
				return f.Missing
			}
		}
		return false
	})
	time.Sleep(300 * time.Millisecond)
	if _, _, err := telSt.FilePath(tid); err == nil {
		t.Fatal("büyük dosya istenmeden indi")
	}
	telSt.WantFile(tid, true)
	until(t, "istenen büyük dosya", func() bool { _, _, err := telSt.FilePath(tid); return err == nil })
	_ = big

	// eşleştirilmemiş biri kayıtlara ulaşamaz
	_, stranger := device(t, PC, "YABANCI", port)
	c := stranger.dial(addr, "", time.Second)
	defer c.close()
	for _, path := range []string{"/durum", "/eksik", "/dosya/x", "/kucuk/x"} {
		if err := c.json(ctx, "GET", path, nil, nil); err == nil || !strings.Contains(err.Error(), "403") {
			t.Fatalf("%s: %v", path, err)
		}
	}
	if h, err := c.hello(ctx, time.Second); err != nil || h.Paired || h.State != "" {
		t.Fatalf("%+v %v", h, err)
	}
	if res, err := (&http.Client{Timeout: time.Second}).Get("http://" + addr + "/v1/merhaba"); err == nil && res.StatusCode == 200 {
		t.Fatal("şifresiz bağlantı kabul edildi")
	}

	// bilgisayardan bağlantı kaldırılınca telefon da bırakır ve ağa kapanır
	pc.Unpair(p.ID)
	until(t, "bağlantının kalkması", func() bool { return len(tel.Status().Peers) == 0 })
	until(t, "ağa kapanma", func() bool {
		k, err := net.DialTimeout("tcp4", addr, time.Second)
		if err == nil {
			k.Close()
		}
		return err != nil
	})
}

func TestCodeCannotBeGuessed(t *testing.T) {
	port := freePort()
	addr := net.JoinHostPort("127.0.0.1", itoa(port))
	_, tel := device(t, Phone, "T", port)
	_, pc := device(t, PC, "P", port)
	code := must(tel.ShowCode()).Code
	for range 6 {
		if _, err := pc.Pair(context.Background(), "ZZZZZZZZ", addr); err == nil {
			t.Fatal("yanlış kod kabul edildi")
		}
	}
	if _, err := pc.Pair(context.Background(), code, addr); err == nil {
		t.Fatal("çok denemeden sonra kod hâlâ geçerli")
	}
	tel.ShowCode()
	tel.HideCode()
	until(t, "kod kapanınca ağa kapanma", func() bool { _, err := net.DialTimeout("tcp4", addr, time.Second); return err != nil })
}

// Araya giren cihaz kodu bilmediği için iki tarafı kandıramaz: kanıtlar sertifikalara bağlıdır.
func TestProofIsBoundToCertificates(t *testing.T) {
	a := must(proof("ABCDEFGH", "bilgisayar", "tel", "pc"))
	for _, b := range []string{must(proof("ABCDEFGH", "bilgisayar", "aracı", "pc")), must(proof("ABCDEFGH", "bilgisayar", "tel", "aracı")),
		must(proof("ABCDEFGH", "telefon", "tel", "pc")), must(proof("ABCDEFGJ", "bilgisayar", "tel", "pc"))} {
		if a == b {
			t.Fatal("kanıt taklit edilebiliyor")
		}
	}
}

func TestIdentitySurvivesRestart(t *testing.T) {
	dir := t.TempDir()
	a := must(loadIdentity(dir))
	b := must(loadIdentity(dir))
	if a.fp != b.fp || a.ID != b.ID {
		t.Fatal("kimlik değişti")
	}
	os.WriteFile(filepath.Join(dir, FileName), []byte("{bozuk"), 0o600)
	if c := must(loadIdentity(dir)); c.fp == a.fp {
		t.Fatal("bozuk kimlik kullanıldı")
	}
}

func TestNeighbours(t *testing.T) {
	l := neighbours()
	t.Logf("%d adres, ağlar: %s", len(l), localNets())
	if len(l) > 4096 {
		t.Fatal("tarama çok geniş")
	}
}

func itoa(n int) string { return strconv.Itoa(n) }

// Gerçek bir ağda tarama: PARTPIT_AG=192.168.1 go test -run Scan ./internal/link
func TestScan(t *testing.T) {
	base := os.Getenv("PARTPIT_AG")
	if base == "" {
		t.Skip("ağ verilmedi")
	}
	_, pc := device(t, PC, "PC", 0)
	var hosts []string
	for i := 1; i < 255; i++ {
		hosts = append(hosts, base+"."+strconv.Itoa(i))
	}
	at := time.Now()
	l := pc.scan(context.Background(), hosts)
	t.Logf("%d telefon, %v: %+v", len(l), time.Since(at).Round(time.Millisecond), l)
	if len(l) != 1 {
		t.Fatal("telefon bulunamadı")
	}
}
