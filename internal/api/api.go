// Package api, arayüzün konuştuğu yerel HTTP katmanıdır. Yalnızca bu bilgisayara (127.0.0.1)
// açıktır ve her açılışta üretilen bir anahtar olmadan hiçbir isteğe yanıt vermez.
package api

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Lrnoxium/partpit/dil"
	"github.com/Lrnoxium/partpit/internal/link"
	"github.com/Lrnoxium/partpit/internal/store"
)

// Shell işletim sistemine ait işlerdir (dosya açma, klasörde gösterme...).
type Shell interface {
	Open(path string) error
	Reveal(path string) error
	OpenURL(url string) error
	Trash(path string) error
}

type Server struct {
	st      *store.Store
	sh      Shell
	ui      fs.FS
	version string
	token   string
	host    string
	live    atomic.Int64
	seen    atomic.Bool
	OnFrame func(raw json.RawMessage) // pencere çerçevesi arayüzle aynı renge geçsin

	Platform string        // "windows" ya da "android"
	Link     *link.Manager // telefon-bilgisayar eşitlemesi
	subsMu   sync.Mutex
	subs     map[chan string]bool
}

const cookieName = "atolyem"

func New(st *store.Store, sh Shell, ui fs.FS, version string) *Server {
	b := make([]byte, 24)
	rand.Read(b)
	return &Server{st: st, sh: sh, ui: ui, version: version, token: hex.EncodeToString(b), Platform: "windows", subs: map[chan string]bool{}}
}

// Notify açık arayüzlere haber verir: "degisti" (kayıtları yeniden oku) ya da "baglanti" (eşitleme durumu).
func (s *Server) Notify(kind string) {
	s.subsMu.Lock()
	defer s.subsMu.Unlock()
	for ch := range s.subs {
		select {
		case ch <- kind:
		default:
		}
	}
}

// StartURL uygulama penceresinin açacağı adrestir.
func (s *Server) StartURL(host string) string {
	s.host = host
	return "http://" + host + "/?anahtar=" + s.token
}

// Live açık arayüz sayısını ve hiç bağlanan olup olmadığını verir (tarayıcı yedeği için).
func (s *Server) Live() (n int64, seen bool) { return s.live.Load(), s.seen.Load() }

type handler func(r *http.Request) (any, error)

func fail(format string, a ...any) error {
	return &store.UserError{Msg: fmt.Sprintf(dil.T(format), a...), Status: 400}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, r *http.Request, err error) {
	var ue *store.UserError
	if errors.As(err, &ue) {
		writeJSON(w, ue.Status, map[string]string{"error": ue.Msg})
		return
	}
	log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
	writeJSON(w, 500, map[string]string{"error": fmt.Sprintf(dil.T("İşlem tamamlanamadı: %v"), err)})
}

func body(r *http.Request, dst any) error {
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(dst); err != nil {
		return fail("Gönderilen bilgiler okunamadı.")
	}
	return nil
}

func id(r *http.Request) (int64, error) {
	n, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || n <= 0 {
		return 0, fail("Kayıt numarası geçersiz.")
	}
	return n, nil
}

func (s *Server) Handler() http.Handler {
	m := http.NewServeMux()
	on := func(pattern string, fn handler) {
		m.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			v, err := fn(r)
			if err != nil {
				writeErr(w, r, err)
				return
			}
			if v == nil {
				v = map[string]bool{"ok": true}
			}
			writeJSON(w, 200, v)
		})
	}
	withID := func(fn func(r *http.Request, id int64) (any, error)) handler {
		return func(r *http.Request) (any, error) {
			n, err := id(r)
			if err != nil {
				return nil, err
			}
			return fn(r, n)
		}
	}

	on("GET /api/state", func(r *http.Request) (any, error) {
		st, err := s.st.State()
		if err != nil {
			return nil, err
		}
		return struct {
			*store.State
			Info map[string]string `json:"info"`
		}{st, map[string]string{"version": s.version, "dataDir": s.st.Dir(), "lastBackup": s.st.LastAutoBackup(), "platform": s.Platform}}, nil
	})

	// malzemeler
	on("POST /api/items", func(r *http.Request) (any, error) {
		var in store.ItemInput
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return s.st.AddItem(in)
	})
	on("PUT /api/items/{id}", withID(func(r *http.Request, id int64) (any, error) {
		var in store.ItemInput
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return s.st.UpdateItem(id, in)
	}))
	on("DELETE /api/items/{id}", withID(func(r *http.Request, id int64) (any, error) { return nil, s.st.DeleteItem(id) }))
	on("POST /api/items/{id}/restore", withID(func(r *http.Request, id int64) (any, error) { return nil, s.st.RestoreItem(id) }))
	on("POST /api/items/{id}/stock", withID(func(r *http.Request, id int64) (any, error) {
		var in store.StockIn
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return s.st.StockUp(id, in)
	}))
	on("POST /api/items/{id}/count", withID(func(r *http.Request, id int64) (any, error) {
		var in struct {
			Qty  *float64 `json:"qty"`
			Note string   `json:"note"`
		}
		if err := body(r, &in); err != nil {
			return nil, err
		}
		if in.Qty == nil {
			return nil, fail("Saydığın miktarı yaz.")
		}
		return s.st.AdjustItem(id, *in.Qty, in.Note)
	}))
	on("POST /api/items/{id}/photo", withID(func(r *http.Request, id int64) (any, error) {
		f, err := s.receive(r, &store.FileInput{Kind: "photo", ItemID: &id})
		if err != nil {
			return nil, err
		}
		return f, s.setPhoto(id, f.ID)
	}))
	on("DELETE /api/items/{id}/photo", withID(func(r *http.Request, id int64) (any, error) { return nil, s.setPhoto(id, 0) }))

	// sepet
	on("PUT /api/cart/{id}", withID(func(r *http.Request, id int64) (any, error) {
		var in struct {
			Qty float64 `json:"qty"`
		}
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return nil, s.st.SetCart(id, in.Qty)
	}))
	on("DELETE /api/cart", func(r *http.Request) (any, error) { return nil, s.st.ClearCart() })
	on("POST /api/spend", func(r *http.Request) (any, error) {
		var in store.SpendInput
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return s.st.Spend(in)
	})
	on("POST /api/spend/{batch}/undo", func(r *http.Request) (any, error) { return nil, s.st.UndoSpend(r.PathValue("batch")) })

	// projeler
	on("POST /api/projects", func(r *http.Request) (any, error) {
		var in store.ProjectInput
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return s.st.AddProject(in)
	})
	on("PUT /api/projects/{id}", withID(func(r *http.Request, id int64) (any, error) {
		var in store.ProjectInput
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return s.st.UpdateProject(id, in)
	}))
	on("PUT /api/projects/{id}/notes", withID(func(r *http.Request, id int64) (any, error) {
		var in struct {
			Notes string `json:"notes"`
		}
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return nil, s.st.SetProjectNotes(id, in.Notes)
	}))
	on("POST /api/projects/{id}/return", withID(func(r *http.Request, id int64) (any, error) {
		var in struct {
			ItemID int64   `json:"itemId"`
			Qty    float64 `json:"qty"`
			Note   string  `json:"note"`
		}
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return nil, s.st.ReturnToStock(id, in.ItemID, in.Qty, in.Note)
	}))
	on("DELETE /api/projects/{id}", withID(func(r *http.Request, id int64) (any, error) {
		q := r.URL.Query()
		var files []int64
		if q.Get("files") == "1" {
			var err error
			if files, err = s.st.ProjectFileIDs(id); err != nil {
				return nil, err
			}
		}
		if err := s.st.DeleteProject(id, q.Get("return") == "1"); err != nil {
			return nil, err
		}
		for _, f := range files {
			if err := s.st.DeleteFile(f, s.sh.Trash); err != nil {
				return nil, err
			}
		}
		return nil, nil
	}))

	// hareketler
	on("GET /api/movements", func(r *http.Request) (any, error) {
		q := r.URL.Query()
		num := func(k string) int64 { n, _ := strconv.ParseInt(q.Get(k), 10, 64); return n }
		return s.st.Movements(store.MovementFilter{ItemID: num("item"), ProjectID: num("project"), Kind: q.Get("kind"),
			From: q.Get("from"), To: q.Get("to"), Limit: int(num("limit"))})
	})

	// dosyalar
	on("POST /api/files", func(r *http.Request) (any, error) { return s.receive(r, nil) })
	on("PUT /api/files/{id}", withID(func(r *http.Request, id int64) (any, error) {
		var in store.FileInput
		if err := body(r, &in); err != nil {
			return nil, err
		}
		return s.st.UpdateFile(id, in)
	}))
	on("DELETE /api/files/{id}", withID(func(r *http.Request, id int64) (any, error) { return nil, s.st.DeleteFile(id, s.sh.Trash) }))
	on("POST /api/files/{id}/open", withID(func(r *http.Request, id int64) (any, error) {
		_, p, err := s.st.FilePath(id)
		if err != nil {
			return nil, err
		}
		if runnable[strings.ToLower(filepath.Ext(p))] {
			// Çalıştırılabilir dosyalar uygulamadan başlatılmaz, klasörde gösterilir.
			return map[string]string{"opened": "folder"}, s.sh.Reveal(p)
		}
		return map[string]string{"opened": "file"}, s.sh.Open(p)
	}))
	on("POST /api/files/{id}/reveal", withID(func(r *http.Request, id int64) (any, error) {
		_, p, err := s.st.FilePath(id)
		if err != nil {
			return nil, err
		}
		return nil, s.sh.Reveal(p)
	}))
	on("POST /api/files/{id}/want", withID(func(r *http.Request, id int64) (any, error) { return nil, s.st.WantFile(id, true) }))
	if s.Platform == "android" { // dosyayı başka uygulamaya veren Android kabuğu yerini sorar
		on("GET /api/files/{id}/path", withID(func(r *http.Request, id int64) (any, error) {
			_, p, err := s.st.FilePath(id)
			if err != nil {
				return nil, err
			}
			rel, err := filepath.Rel(s.st.Dir(), p)
			return map[string]string{"path": filepath.ToSlash(rel)}, err
		}))
	}
	m.HandleFunc("GET /api/files/{id}/content", s.serveFile)
	m.HandleFunc("GET /api/files/{id}/thumb", s.serveThumb)

	// klasör ve kategoriler
	on("POST /api/folders", s.saveNamed(func(id int64, name, _ string) (any, error) { return s.st.SaveFolder(id, name) }))
	on("PUT /api/folders/{id}", s.saveNamed(func(id int64, name, _ string) (any, error) { return s.st.SaveFolder(id, name) }))
	on("DELETE /api/folders/{id}", withID(func(r *http.Request, id int64) (any, error) { return nil, s.st.DeleteFolder(id) }))
	on("POST /api/categories", s.saveNamed(func(id int64, name, icon string) (any, error) { return s.st.SaveCategory(id, name, icon) }))
	on("PUT /api/categories/{id}", s.saveNamed(func(id int64, name, icon string) (any, error) { return s.st.SaveCategory(id, name, icon) }))
	on("DELETE /api/categories/{id}", withID(func(r *http.Request, id int64) (any, error) { return nil, s.st.DeleteCategory(id) }))

	// ayarlar, yedek, dışa aktarma
	on("PUT /api/settings", func(r *http.Request) (any, error) {
		in := map[string]string{}
		if err := body(r, &in); err != nil {
			return nil, err
		}
		for k, v := range in {
			if !uiSettings[k] || len(v) > 200 {
				return nil, fail("Bilinmeyen ayar: %s", k)
			}
		}
		return nil, s.st.SetSettings(in)
	})
	on("PUT /api/frame", func(r *http.Request) (any, error) {
		var raw json.RawMessage
		if err := body(r, &raw); err != nil || len(raw) > 500 {
			return nil, fail("Çerçeve rengi okunamadı.")
		}
		if s.OnFrame != nil {
			s.OnFrame(raw)
		}
		return nil, nil
	})
	m.HandleFunc("GET /api/backup", func(w http.ResponseWriter, r *http.Request) {
		attach(w, fmt.Sprintf(dil.T("Partpit yedek %s.zip"), time.Now().Format("2006-01-02")), "application/zip")
		if err := s.st.WriteBackup(w); err != nil {
			log.Printf("yedek yazılamadı: %v", err)
			panic(http.ErrAbortHandler) // yarım yedek tamamlanmış görünmesin
		}
	})
	m.HandleFunc("GET /api/export.xlsx", func(w http.ResponseWriter, r *http.Request) {
		attach(w, fmt.Sprintf(dil.T("Partpit stok listesi %s.xlsx"), time.Now().Format("2006-01-02")), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		if err := s.st.ExportXLSX(w); err != nil {
			log.Printf("excel yazılamadı: %v", err)
			panic(http.ErrAbortHandler)
		}
	})
	on("POST /api/restore", func(r *http.Request) (any, error) {
		tmp, err := os.CreateTemp("", "partpit-geri-*.zip")
		if err != nil {
			return nil, err
		}
		defer os.Remove(tmp.Name())
		_, err = io.Copy(tmp, r.Body)
		if cerr := tmp.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			return nil, err
		}
		if err := s.st.Restore(tmp.Name()); err != nil {
			return nil, err
		}
		// Eski bir yedek, bağlı cihazdaki yeni kayıtlarla hemen ezilmesin.
		unpaired := s.Link != nil && len(s.Link.Status().Peers) > 0
		if unpaired {
			s.Link.Unpair("")
		}
		return map[string]bool{"unpaired": unpaired}, nil
	})

	// telefon-bilgisayar eşitlemesi
	if s.Link != nil {
		on("GET /api/link", func(r *http.Request) (any, error) {
			if r.URL.Query().Get("look") == "1" {
				s.Link.Look()
			}
			return s.Link.Status(), nil
		})
		on("POST /api/link/code", func(r *http.Request) (any, error) { return s.Link.ShowCode() })
		on("DELETE /api/link/code", func(r *http.Request) (any, error) { s.Link.HideCode(); return nil, nil })
		on("POST /api/link/pair", func(r *http.Request) (any, error) {
			var in struct{ Code, Addr string }
			if err := body(r, &in); err != nil {
				return nil, err
			}
			return s.Link.Pair(r.Context(), in.Code, in.Addr)
		})
		on("POST /api/link/sync", func(r *http.Request) (any, error) { return nil, s.Link.SyncNow(r.Context()) })
		on("DELETE /api/link/peers/{peer}", func(r *http.Request) (any, error) { s.Link.Unpair(r.PathValue("peer")); return nil, nil })
	}

	// işletim sistemi
	on("POST /api/open-data-dir", func(r *http.Request) (any, error) { return nil, s.sh.Open(s.st.Dir()) })
	on("POST /api/open-url", func(r *http.Request) (any, error) {
		var in struct {
			URL string `json:"url"`
		}
		if err := body(r, &in); err != nil {
			return nil, err
		}
		u, err := url.Parse(in.URL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return nil, fail("Bu link açılamıyor.")
		}
		return nil, s.sh.OpenURL(u.String())
	})
	m.HandleFunc("GET /api/live", s.liveStream)

	// arayüz dosyaları
	static := http.FileServerFS(s.ui)
	m.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		if strings.HasPrefix(r.URL.Path, "/foto/") { // genel malzeme fotoğrafları yalnızca yeni sürümle değişir
			w.Header().Set("Cache-Control", "private, max-age=604800")
		}
		// Türü biz söyleriz: Windows kayıt defterinde .js başka bir türe bağlanmış olabiliyor.
		if t := staticTypes[path.Ext(r.URL.Path)]; t != "" {
			w.Header().Set("Content-Type", t)
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		static.ServeHTTP(w, r)
	})
	return s.guard(m)
}

var staticTypes = map[string]string{"": "text/html; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2"}

var uiSettings = map[string]bool{"theme": true, "accent": true, "itemView": true, "cartProject": true, "sort": true, "lang": true, "currency": true}

var runnable = map[string]bool{".exe": true, ".msi": true, ".bat": true, ".cmd": true, ".com": true, ".scr": true, ".pif": true, ".vbs": true, ".vbe": true,
	".js": true, ".jse": true, ".wsf": true, ".wsh": true, ".hta": true, ".lnk": true, ".reg": true, ".jar": true, ".ps1": true, ".py": true, ".pyw": true, ".msc": true, ".cpl": true, ".url": true}

// guard: istek gerçekten kendi penceremizden mi geliyor?
func (s *Server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.Host != s.host {
			http.Error(w, "yasak", http.StatusForbidden)
			return
		}
		if o := r.Header.Get("Origin"); o != "" && o != "http://"+s.host {
			http.Error(w, "yasak", http.StatusForbidden)
			return
		}
		if k := r.URL.Query().Get("anahtar"); k != "" && r.URL.Path == "/" {
			if subtle.ConstantTimeCompare([]byte(k), []byte(s.token)) == 1 {
				http.SetCookie(w, &http.Cookie{Name: cookieName, Value: s.token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
				http.Redirect(w, r, "/", http.StatusSeeOther)
				return
			}
		}
		c, err := r.Cookie(cookieName)
		if err != nil || subtle.ConstantTimeCompare([]byte(c.Value), []byte(s.token)) != 1 {
			if strings.HasPrefix(r.URL.Path, "/api/") {
				writeJSON(w, 403, map[string]string{"error": dil.T("Uygulama yeniden başlatılmış. Partpit'i kapatıp yeniden aç.")})
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(403)
			io.WriteString(w, `<!doctype html><meta charset=utf-8><title>Partpit</title><p style="font:16px system-ui;margin:3rem">Partpit'i masaüstündeki simgesinden aç.`)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) saveNamed(fn func(id int64, name, icon string) (any, error)) handler {
	return func(r *http.Request) (any, error) {
		var in struct{ Name, Icon string }
		if err := body(r, &in); err != nil {
			return nil, err
		}
		var n int64
		if r.PathValue("id") != "" {
			var err error
			if n, err = id(r); err != nil {
				return nil, err
			}
		}
		return fn(n, in.Name, in.Icon)
	}
}

func (s *Server) setPhoto(itemID, fileID int64) error {
	old, err := s.st.SetPhoto(itemID, fileID)
	if err != nil {
		return err
	}
	if old != 0 {
		if err := s.st.DeleteFile(old, nil); err != nil {
			log.Printf("eski fotoğraf silinemedi: %v", err)
		}
	}
	return nil
}

// receive çok parçalı yüklemeyi belleğe almadan okur: önce "meta", sonra "file", isteğe bağlı "thumb".
func (s *Server) receive(r *http.Request, in *store.FileInput) (store.File, error) {
	var out store.File
	mr, err := r.MultipartReader()
	if err != nil {
		return out, fail("Dosya okunamadı.")
	}
	if in == nil {
		in = &store.FileInput{}
	}
	kind, item := in.Kind, in.ItemID
	for {
		p, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return out, fail("Yükleme yarıda kesildi.")
		}
		switch p.FormName() {
		case "meta":
			if err := json.NewDecoder(io.LimitReader(p, 1<<16)).Decode(in); err != nil {
				return out, fail("Dosya bilgileri okunamadı.")
			}
			if kind != "" {
				in.Kind, in.ItemID = kind, item
			}
		case "file":
			if in.Name == "" {
				in.Name = p.FileName()
			}
			if out, err = s.st.AddFile(p, *in); err != nil {
				return out, err
			}
		case "thumb":
			if out.ID != 0 {
				if err := s.st.SaveThumb(out.ID, p); err == nil {
					out.HasThumb = true
				}
			}
		}
	}
	if out.ID == 0 {
		return out, fail("Yüklenecek dosya bulunamadı.")
	}
	return out, nil
}

func attach(w http.ResponseWriter, name, typ string) {
	w.Header().Set("Content-Type", typ)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
}

func (s *Server) serveFile(w http.ResponseWriter, r *http.Request) {
	n, err := id(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	f, p, err := s.st.FilePath(n)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	h, err := os.Open(p)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	defer h.Close()
	st, err := h.Stat()
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if r.URL.Query().Get("indir") == "1" {
		attach(w, f.Name, "application/octet-stream")
	} else {
		w.Header().Set("Content-Type", f.Mime)
		w.Header().Set("Cache-Control", "private, no-cache")
		w.Header().Set("Content-Disposition", mime.FormatMediaType("inline", map[string]string{"filename": f.Name}))
		if f.Mime != "application/pdf" { // PDF görüntüleyici sandbox içinde çalışmıyor
			w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:")
		}
	}
	http.ServeContent(w, r, "", st.ModTime(), h)
}

func (s *Server) serveThumb(w http.ResponseWriter, r *http.Request) {
	n, err := id(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	p, ok := s.st.ThumbPath(n)
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeFile(w, r, p)
}

// liveStream arayüz açık kaldıkça açık kalır; tarayıcıda açıldığında uygulamanın ne zaman kapanacağını belirler.
func (s *Server) liveStream(w http.ResponseWriter, r *http.Request) {
	fl, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "desteklenmiyor", 500)
		return
	}
	s.live.Add(1)
	s.seen.Store(true)
	defer s.live.Add(-1)
	ch := make(chan string, 16)
	s.subsMu.Lock()
	s.subs[ch] = true
	s.subsMu.Unlock()
	defer func() {
		s.subsMu.Lock()
		delete(s.subs, ch)
		s.subsMu.Unlock()
	}()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	fmt.Fprint(w, ": acik\n\n")
	fl.Flush()
	t := time.NewTicker(15 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case k := <-ch:
			if _, err := fmt.Fprintf(w, "data: %s\n\n", k); err != nil {
				return
			}
			fl.Flush()
		case <-t.C:
			if _, err := fmt.Fprint(w, ": .\n\n"); err != nil {
				return
			}
			fl.Flush()
		}
	}
}
