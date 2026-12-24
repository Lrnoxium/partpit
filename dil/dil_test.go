package dil

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// Çekirdekteki her iletinin en.json'da karşılığı olmalı; biçim işaretleri aynı sırada kalmalı.
func TestCoreComplete(t *testing.T) {
	call := regexp.MustCompile(`(?:dil\.T|\bbad|\bconflict|\bnotFound|\buserErr|\bfail)\(("(?:[^"\\]|\\.)*")`)
	column := regexp.MustCompile(`\{("(?:[^"\\]|\\.)*"), \d+, c(?:Text|Num|Money|Date|Time)\}|sheet\{name: ("[^"]*")`)
	verbs := regexp.MustCompile(`%[#+]?[a-z]`)
	seen, n := map[string]bool{"%s": true}, 0
	err := filepath.WalkDir("..", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && (d.Name() == "node_modules" || d.Name() == "webview2" || d.Name() == "android") {
			return filepath.SkipDir
		}
		if !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		var found []string
		for _, m := range call.FindAllStringSubmatch(string(b), -1) {
			found = append(found, m[1])
		}
		for _, m := range column.FindAllStringSubmatch(string(b), -1) {
			found = append(found, m[1]+m[2])
		}
		for _, q := range found {
			s, err := strconv.Unquote(q)
			if err != nil {
				t.Fatal(p, q, err)
			}
			if seen[s] {
				continue
			}
			seen[s] = true
			n++
			e, ok := en.Core[s]
			if !ok {
				t.Errorf("%s: en.json'da yok: %q", p, s)
			} else if a, b := verbs.FindAllString(s, -1), verbs.FindAllString(e, -1); strings.Join(a, "") != strings.Join(b, "") {
				t.Errorf("biçim uyuşmuyor: %q -> %q", s, e)
			}
		}
		return nil
	})
	if err != nil || n < 90 {
		t.Fatal(n, err)
	}
	for _, m := range []map[string]string{en.Core, en.Units, en.Categories, en.Folders, en.Notes, en.Words} {
		for k, v := range m {
			if v == "" {
				t.Errorf("boş çeviri: %q", k)
			}
		}
	}
}

func TestSpec(t *testing.T) {
	defer Set("tr")
	if l, v := Spec("Hücre", "4S (14,8 V)"); l != "Hücre" || v != "4S (14,8 V)" {
		t.Fatal(l, v)
	}
	Set("en")
	for _, c := range [][4]string{
		{"Hücre", "4S (14,8 V)", "Cells", "4S (14.8 V)"}, {"Renk", "Kırmızı", "Color", "Red"}, {"Tolerans", "%0,1", "Tolerance", "0.1%"},
		{"Kanat", "3 kanat", "Blades", "3-blade"}, {"Adet", "5'li", "Pack", "Pack of 5"}, {"Pin sayısı", "5'li", "Pins", "5-pin"},
		{"Tip", "Kapalı (ekranlı)", "Type", "Enclosed (shielded)"}, {"Ölçü", "2,5x100 mm", "Size", "2.5x100 mm"},
		{"Benim alanım", "1,2,3", "Benim alanım", "1,2,3"}, {"Boyut", "1,28 inç (yuvarlak)", "Size", "1.28 inch (round)"},
	} {
		if l, v := Spec(c[0], c[1]); l != c[2] || v != c[3] {
			t.Errorf("%s: %s -> %s: %s", c[0], c[1], l, v)
		}
	}
	if T("Sepet boş. Önce malzeme ekle.") == "Sepet boş. Önce malzeme ekle." || T("bilinmeyen") != "bilinmeyen" {
		t.Fatal("T")
	}
}
