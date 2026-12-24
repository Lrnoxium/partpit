package store

import (
	"archive/zip"
	"encoding/xml"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Lrnoxium/partpit/dil"
)

// Excel çıktısı: ek kütüphane olmadan üç sayfalık sade bir .xlsx yazar.

type cellKind int

const (
	cText cellKind = iota
	cNum
	cMoney
	cDate
	cTime
)

type column struct {
	title string
	width float64
	kind  cellKind
}

type sheet struct {
	name string
	cols []column
	rows [][]any
}

func excelSerial(t time.Time) float64 {
	base := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)
	u := time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), t.Second(), 0, time.UTC)
	return u.Sub(base).Hours() / 24
}

func colName(i int) string {
	s := ""
	for i++; i > 0; i = (i - 1) / 26 {
		s = string(rune('A'+(i-1)%26)) + s
	}
	return s
}

func esc(s string) string {
	var b strings.Builder
	// XML'de yasak olan denetim karakterlerini at
	s = strings.Map(func(r rune) rune {
		if r < 32 && r != '\n' && r != '\t' {
			return -1
		}
		return r
	}, s)
	xml.EscapeText(&b, []byte(s))
	return b.String()
}

func (sh sheet) write(w io.Writer) error {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`)
	for i, c := range sh.cols {
		fmt.Fprintf(&b, `<col min="%d" max="%d" width="%g" customWidth="1"/>`, i+1, i+1, c.width)
	}
	b.WriteString(`</cols><sheetData><row r="1">`)
	for i, c := range sh.cols {
		fmt.Fprintf(&b, `<c r="%s1" t="inlineStr" s="1"><is><t>%s</t></is></c>`, colName(i), esc(dil.T(c.title)))
	}
	b.WriteString(`</row>`)
	for ri, row := range sh.rows {
		r := ri + 2
		fmt.Fprintf(&b, `<row r="%d">`, r)
		for i, v := range row {
			ref := colName(i) + strconv.Itoa(r)
			kind := sh.cols[i].kind
			switch x := v.(type) {
			case string:
				if x == "" {
					continue
				}
				if kind == cDate || kind == cTime {
					layout, style := "2006-01-02", 4
					if kind == cTime {
						layout, style = "2006-01-02T15:04:05Z07:00", 5
					}
					if t, err := time.Parse(layout, x); err == nil {
						fmt.Fprintf(&b, `<c r="%s" s="%d"><v>%s</v></c>`, ref, style, strconv.FormatFloat(excelSerial(t), 'f', -1, 64))
						continue
					}
				}
				fmt.Fprintf(&b, `<c r="%s" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`, ref, esc(x))
			case float64:
				style := 2
				if kind == cMoney {
					style = 3
				}
				fmt.Fprintf(&b, `<c r="%s" s="%d"><v>%s</v></c>`, ref, style, strconv.FormatFloat(x, 'f', -1, 64))
			}
		}
		b.WriteString(`</row>`)
	}
	b.WriteString(`</sheetData>`)
	fmt.Fprintf(&b, `<autoFilter ref="A1:%s%d"/>`, colName(len(sh.cols)-1), len(sh.rows)+1)
	b.WriteString(`</worksheet>`)
	_, err := io.WriteString(w, b.String())
	return err
}

func writeXLSX(w io.Writer, currency string, sheets []sheet) error {
	z := zip.NewWriter(w)
	put := func(name, body string) error {
		f, err := z.Create(name)
		if err != nil {
			return err
		}
		_, err = io.WriteString(f, body)
		return err
	}
	const head = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
	var ct, wb, rel strings.Builder
	for i, sh := range sheets {
		n := i + 1
		fmt.Fprintf(&ct, `<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`, n)
		fmt.Fprintf(&wb, `<sheet name="%s" sheetId="%d" r:id="rId%d"/>`, esc(dil.T(sh.name)), n, n)
		fmt.Fprintf(&rel, `<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet%d.xml"/>`, n, n)
	}
	for _, p := range [][2]string{
		{"[Content_Types].xml", head + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` + ct.String() + `</Types>`},
		{"_rels/.rels", head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
		{"xl/workbook.xml", head + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` + wb.String() + `</sheets></workbook>`},
		{"xl/_rels/workbook.xml.rels", head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` + rel.String() + `<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`},
		{"xl/styles.xml", head + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00##\ &quot;` + esc(currency) + `&quot;"/><numFmt numFmtId="165" formatCode="#,##0.###"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`},
	} {
		if err := put(p[0], p[1]); err != nil {
			return err
		}
	}
	for i, sh := range sheets {
		f, err := z.Create(fmt.Sprintf("xl/worksheets/sheet%d.xml", i+1))
		if err != nil {
			return err
		}
		if err := sh.write(f); err != nil {
			return err
		}
	}
	return z.Close()
}

// currencies arayüzdeki seçenekler (ui/src/fmt.ts); ilki varsayılandır.
var currencies = []string{"₺", "$", "€", "£", "₹", "¥"}

var kindNames = map[string]string{"in": "Giriş", "spend": "Harcama", "return": "İade", "adjust": "Sayım"}
var statusNames = map[string]string{"planned": "Planlanıyor", "active": "Devam ediyor", "paused": "Beklemede", "done": "Bitti"}

// ExportXLSX stok listesini, projeleri ve bütün hareketleri Excel dosyasına yazar.
func (s *Store) ExportXLSX(w io.Writer) error {
	st, err := s.State()
	if err != nil {
		return err
	}
	mv, err := s.Movements(MovementFilter{Limit: 1_000_000})
	if err != nil {
		return err
	}
	cat := map[int64]string{}
	for _, c := range st.Categories {
		cat[c.ID] = c.Name
		if c.Name == c.Base {
			cat[c.ID] = dil.Category(c.Name)
		}
	}
	items := sheet{name: "Malzemeler", cols: []column{{"Malzeme", 34, cText}, {"Kategori", 24, cText}, {"Özellikler", 44, cText}, {"Parça no", 18, cText}, {"Stok", 10, cNum}, {"Birim", 9, cText},
		{"Birim fiyat", 14, cMoney}, {"Toplam değer", 15, cMoney}, {"Kritik stok", 11, cNum}, {"Konum", 18, cText}, {"Satıcı", 18, cText}, {"Kayıt tarihi", 13, cDate}, {"Link", 30, cText}, {"Not", 40, cText}}}
	byID := map[int64]Item{}
	for _, it := range st.Items {
		byID[it.ID] = it
		if it.Deleted {
			continue
		}
		c := ""
		if it.CategoryID != nil {
			c = cat[*it.CategoryID]
		}
		items.rows = append(items.rows, []any{it.Name, c, specsLine(it.Specs), it.PartNo, it.Qty, dil.Unit(it.Unit), it.UnitPrice, round6(it.Qty * it.UnitPrice), it.MinQty, it.Location, it.Supplier, it.RecordedOn, it.Link, it.Notes})
	}
	proj := sheet{name: "Projeler", cols: []column{{"Proje", 30, cText}, {"Durum", 14, cText}, {"Başlangıç", 13, cDate}, {"Bitiş", 13, cDate}, {"Malzeme", 34, cText}, {"Miktar", 10, cNum}, {"Birim", 9, cText}, {"Tutar", 14, cMoney}}}
	for _, p := range st.Projects {
		n := 0
		for _, u := range st.Uses {
			if u.ProjectID == p.ID {
				it := byID[u.ItemID]
				proj.rows = append(proj.rows, []any{p.Name, dil.T(statusNames[p.Status]), p.StartedOn, p.FinishedOn, it.Name, u.Qty, dil.Unit(it.Unit), u.Cost})
				n++
			}
		}
		if n == 0 {
			proj.rows = append(proj.rows, []any{p.Name, dil.T(statusNames[p.Status]), p.StartedOn, p.FinishedOn, "", "", "", ""})
		}
	}
	mvs := sheet{name: "Hareketler", cols: []column{{"Tarih", 17, cTime}, {"İşlem", 11, cText}, {"Malzeme", 34, cText}, {"Miktar", 10, cNum}, {"Birim", 9, cText}, {"Birim fiyat", 14, cMoney}, {"Tutar", 14, cMoney}, {"Proje", 28, cText}, {"Not", 36, cText}}}
	for _, m := range mv {
		kind := dil.T(kindNames[m.Kind])
		if m.Kind == "adjust" && m.Qty == 0 {
			kind = dil.T("Fiyat")
		}
		mvs.rows = append(mvs.rows, []any{m.At, kind, m.ItemName, m.Qty, dil.Unit(m.Unit), m.UnitPrice, round6(m.Qty * m.UnitPrice), m.ProjectName, dil.Note(m.Note)})
	}
	currency := s.Setting("currency")
	if !slices.Contains(currencies, currency) {
		currency = currencies[0]
	}
	return writeXLSX(w, currency, []sheet{items, proj, mvs})
}
