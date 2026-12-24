package store

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Lrnoxium/partpit/dil"
)

func sheets(t *testing.T, s *Store) string {
	t.Helper()
	var b bytes.Buffer
	if err := s.ExportXLSX(&b); err != nil {
		t.Fatal(err)
	}
	z := must(zip.NewReader(bytes.NewReader(b.Bytes()), int64(b.Len())))
	var all strings.Builder
	for _, f := range z.File {
		r := must(f.Open())
		all.Write(must(io.ReadAll(r)))
		r.Close()
	}
	return all.String()
}

// Dil yalnızca gösterimi değiştirir: kayıtlar Türkçe kalır, iletiler ve Excel seçilen dilde çıkar.
func TestLanguage(t *testing.T) {
	defer dil.Set("tr")
	s := open(t)
	cat := must(s.State()).Categories[0]
	it := must(s.AddItem(ItemInput{Name: "Pil", CategoryID: &cat.ID, Qty: 2.5, Unit: "metre", UnitPrice: 40, Type: "lipo", Specs: [][2]string{{"Hücre", "4S (14,8 V)"}, {"Kimya", "LiPo"}}}))
	tr := sheets(t, s)
	for _, w := range []string{"Malzemeler", "Hücre: 4S (14,8 V)", cat.Name, "₺", "metre", "İlk kayıt"} {
		if !strings.Contains(tr, w) {
			t.Error("Türkçe Excel'de yok:", w)
		}
	}
	if err := s.SetSettings(map[string]string{"lang": "en", "currency": "$"}); err != nil {
		t.Fatal(err)
	}
	en := sheets(t, s)
	for _, w := range []string{`name="Parts"`, "Cells: 4S (14.8 V), Chemistry: LiPo", "Resistors", "&quot;$&quot;", "First entry", "Unit price"} {
		if !strings.Contains(en, w) {
			t.Error("İngilizce Excel'de yok:", w)
		}
	}
	if strings.ContainsAny(en, "ğışİ₺") {
		t.Error("İngilizce Excel'de Türkçe kalmış")
	}
	if got := must(s.State()).Items[0]; got.Unit != "metre" || got.Specs[0][0] != "Hücre" {
		t.Errorf("kayıt değişti: %+v", got)
	}
	if err := s.SetCart(it.ID, 5); err == nil || err.Error() != "Pil: only 2.5 m in stock." {
		t.Error(err)
	}
	// Yedek İngilizceyken alınıp Türkçe açık bir uygulamaya yüklenirse dil de gelir; kilitlenmez.
	zipPath := filepath.Join(t.TempDir(), "y.zip")
	var z bytes.Buffer
	if err := s.WriteBackup(&z); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(zipPath, z.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.SetSettings(map[string]string{"lang": "tr"}); err != nil || dil.English() {
		t.Fatal(err)
	}
	if err := s.Restore(zipPath); err != nil || !dil.English() {
		t.Fatal(err)
	}
}
