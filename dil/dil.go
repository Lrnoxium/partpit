// Package dil arayüzle ortak çeviri dosyasını Go çekirdeğine açar.
//
// Kaynak dil Türkçedir: metnin kendisi anahtardır, karşılığı en.json dosyasındadır. Kayıtlarda duran hazır metinler
// (birim, kategori, tür ve özellik adları) hep Türkçe saklanır, dışa yazılırken çevrilir.
package dil

import (
	_ "embed"
	"encoding/json"
	"regexp"
	"strings"
	"sync/atomic"
)

//go:embed en.json
var raw []byte

var en = func() (d struct {
	Units, Categories, Folders, Notes, Words, Counts, Core map[string]string
}) {
	if err := json.Unmarshal(raw, &d); err != nil {
		panic("dil/en.json: " + err.Error())
	}
	return
}()

var english atomic.Bool

// Set çekirdeğin dilini seçer: "en" İngilizce, gerisi Türkçe. Tek kullanıcılı bir uygulama olduğu için süreç boyunca tektir.
func Set(code string) { english.Store(code == "en" || strings.HasPrefix(code, "en-")) }

func English() bool { return english.Load() }

func pick(m map[string]string, s string) string {
	if english.Load() {
		if v, ok := m[s]; ok {
			return v
		}
	}
	return s
}

// T hata iletilerini ve Excel başlıklarını çevirir. fmt biçimleri (%s) aynı sırada kalır.
func T(s string) string        { return pick(en.Core, s) }
func Unit(s string) string     { return pick(en.Units, s) }
func Category(s string) string { return pick(en.Categories, s) }
func Note(s string) string     { return pick(en.Notes, s) }

var (
	paren   = regexp.MustCompile(`^(.+?) \((.+)\)$`)
	counted = regexp.MustCompile(`^([\d.,/]+) (\D+)$`)
	percent = regexp.MustCompile(`^%(\d+(?:,\d+)?)$`)
	number  = regexp.MustCompile(`[\d,]+`)
)

// point "14,8" -> "14.8"; birden çok virgüllü dizilere dokunmaz.
func point(s string) string {
	return number.ReplaceAllStringFunc(s, func(n string) string {
		if i := strings.IndexByte(n, ','); i > 0 && i < len(n)-1 && strings.Count(n, ",") == 1 {
			return n[:i] + "." + n[i+1:]
		}
		return n
	})
}

func value(v, label string) string {
	if e, ok := en.Words[label+": "+v]; ok {
		return e
	}
	if e, ok := en.Words[v]; ok {
		return e
	}
	if m := paren.FindStringSubmatch(v); m != nil {
		return value(m[1], label) + " (" + value(m[2], "") + ")"
	}
	if m := counted.FindStringSubmatch(v); m != nil {
		if unit, ok := en.Counts[m[2]]; ok {
			return point(m[1]) + unit
		}
	}
	return point(percent.ReplaceAllString(v, "$1%"))
}

// Spec bir özelliğin adını ve değerini verir. Arayüzdeki enSpec ile aynı kurallar (ui/src/dil.ts).
func Spec(label, v string) (string, string) {
	if !english.Load() {
		return label, v
	}
	return pick(en.Words, label), value(v, label)
}
