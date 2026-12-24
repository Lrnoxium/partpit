package link

import (
	"compress/gzip"
	"crypto/hmac"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/Lrnoxium/partpit/dil"
	"github.com/Lrnoxium/partpit/internal/store"
)

// Telefon tarafı: bilgisayarın bağlandığı küçük sunucu.

type hello struct {
	App     string `json:"app"`
	Proto   int    `json:"proto"`
	ID      string `json:"id"`
	Name    string `json:"name"`
	Pairing bool   `json:"pairing"`
	Paired  bool   `json:"paired"`
	State   string `json:"state,omitempty"`
}

type pairMsg struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Proof string `json:"proof"`
}

type pushReply struct {
	Changed int          `json:"changed"`
	Needs   []store.Need `json:"needs"`
}

// ShowCode yeni bir eşleştirme kodu üretir ve bilgisayarı beklemeye başlar.
func (m *Manager) ShowCode() (Status, error) {
	if m.role != Phone {
		return Status{}, userErr("Kod telefonda gösterilir.")
	}
	m.mu.Lock()
	m.code, m.codeUntil, m.tries = newCode(), time.Now().Add(codeLife), 0
	code := m.code
	m.mu.Unlock()
	time.AfterFunc(codeLife, func() { // süresi dolan kod ağa açık kalmasın
		m.mu.Lock()
		mine := m.code == code
		m.mu.Unlock()
		if mine {
			m.HideCode()
			m.event("baglanti")
		}
	})
	m.listenIfNeeded()
	s := m.Status()
	if s.Error != "" {
		return s, userErr("%s", s.Error)
	}
	return s, nil
}

func (m *Manager) HideCode() {
	m.mu.Lock()
	m.code = ""
	m.mu.Unlock()
	m.listenIfNeeded()
}

// listenIfNeeded yalnızca gerektiğinde ağa açılır: kod gösterilirken ya da bağlı bilgisayar varken.
func (m *Manager) listenIfNeeded() {
	if m.role != Phone {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	need := len(m.id.Peers) > 0 || m.code != ""
	if !need {
		if m.srv != nil {
			m.srv.Close()
			m.srv = nil
		}
		m.srvErr = ""
		return
	}
	if m.srv != nil {
		return
	}
	ln, err := net.Listen("tcp4", fmt.Sprintf(":%d", m.port))
	if err != nil {
		m.srvErr = dil.T("Eşitleme başlatılamadı. Uygulamayı kapatıp yeniden aç.")
		log.Printf("eşitleme dinlenemedi: %v", err)
		time.AfterFunc(3*time.Second, func() { // önceki kopya henüz kapanıyor olabilir
			if m.ctx.Err() == nil {
				m.listenIfNeeded()
			}
		})
		return
	}
	m.srvErr = ""
	srv := &http.Server{Handler: m.phoneHandler(), TLSConfig: m.tlsServer(), ReadHeaderTimeout: 10 * time.Second, ErrorLog: log.New(io.Discard, "", 0)}
	m.srv = srv
	go func() {
		err := srv.ServeTLS(ln, "", "")
		if !errors.Is(err, http.ErrServerClosed) {
			log.Printf("eşitleme sunucusu durdu: %v", err)
			m.mu.Lock()
			if m.srv == srv {
				m.srv = nil
			}
			m.mu.Unlock()
		}
	}()
}

func (m *Manager) phoneHandler() http.Handler {
	mux := http.NewServeMux()
	clientFP := func(r *http.Request) string {
		if r.TLS == nil || len(r.TLS.PeerCertificates) == 0 {
			return ""
		}
		return fingerprint(r.TLS.PeerCertificates[0].Raw)
	}
	fail := func(w http.ResponseWriter, status int, msg string) {
		writeJSON(w, status, map[string]string{"error": msg})
	}
	// paired yalnızca eşleştirilmiş bilgisayarın isteklerini geçirir.
	paired := func(fn func(w http.ResponseWriter, r *http.Request, p Peer) error) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			p, ok := m.peerByFP(clientFP(r))
			if !ok {
				fail(w, http.StatusForbidden, "eşleştirilmemiş")
				return
			}
			m.updatePeer(p.ID, func(_ *Peer, l *live) { l.lastSeen = time.Now() })
			if err := fn(w, r, p); err != nil {
				var ue *store.UserError
				switch {
				case errors.Is(err, os.ErrNotExist):
					fail(w, http.StatusNotFound, "yok")
				case errors.As(err, &ue):
					fail(w, ue.Status, ue.Msg)
				default:
					log.Printf("eşitleme %s %s: %v", r.Method, r.URL.Path, err)
					fail(w, http.StatusInternalServerError, err.Error())
				}
			}
		}
	}

	mux.HandleFunc("GET /v1/merhaba", func(w http.ResponseWriter, r *http.Request) {
		m.mu.Lock()
		h := hello{App: "atolyem", Proto: proto, ID: m.id.ID, Name: m.name, Pairing: m.code != "" && time.Now().Before(m.codeUntil)}
		m.mu.Unlock()
		if p, ok := m.peerByFP(clientFP(r)); ok {
			h.Paired = true
			first := false
			m.updatePeer(p.ID, func(_ *Peer, l *live) { first = time.Since(l.lastSeen) > 25*time.Second; l.lastSeen = time.Now() })
			if first {
				m.event("baglanti")
			}
			var err error
			if h.State, err = m.st.Fingerprint(); err != nil {
				fail(w, 500, err.Error())
				return
			}
		}
		writeJSON(w, 200, h)
	})

	mux.HandleFunc("POST /v1/esles", func(w http.ResponseWriter, r *http.Request) {
		var in pairMsg
		if json.NewDecoder(io.LimitReader(r.Body, 1<<14)).Decode(&in) != nil || in.ID == "" {
			fail(w, 400, "anlaşılmadı")
			return
		}
		m.mu.Lock()
		code := m.code
		if !time.Now().Before(m.codeUntil) {
			code = ""
		}
		m.tries++
		if m.tries > 6 { // kod denenerek bulunamasın
			m.code, code = "", ""
			defer func() { go m.listenIfNeeded(); m.event("baglanti") }()
		}
		m.mu.Unlock()
		if code == "" {
			fail(w, http.StatusGone, "kod geçersiz")
			return
		}
		fp := clientFP(r)
		want, err := proof(code, "bilgisayar", m.id.fp, fp)
		if err != nil || !hmac.Equal([]byte(want), []byte(in.Proof)) {
			fail(w, http.StatusForbidden, "kod yanlış")
			return
		}
		mine, err := proof(code, "telefon", m.id.fp, fp)
		if err == nil {
			err = m.addPeer(Peer{ID: in.ID, Name: in.Name, FP: fp})
		}
		if err != nil {
			fail(w, 500, err.Error())
			return
		}
		m.mu.Lock()
		m.code = ""
		m.mu.Unlock()
		writeJSON(w, 200, pairMsg{ID: m.id.ID, Name: m.name, Proof: mine})
		m.event("baglanti")
	})

	mux.HandleFunc("POST /v1/ayril", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		writeJSON(w, 200, map[string]bool{"ok": true})
		go m.Unpair(p.ID)
		return nil
	}))

	mux.HandleFunc("GET /v1/durum", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		s, err := m.st.Snapshot()
		if err != nil {
			return err
		}
		w.Header().Set("Content-Type", "application/gzip")
		z := gzip.NewWriter(w)
		if err := json.NewEncoder(z).Encode(s); err != nil {
			panic(http.ErrAbortHandler)
		}
		return z.Close()
	}))

	mux.HandleFunc("POST /v1/durum", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		z, err := gzip.NewReader(r.Body)
		if err != nil {
			return err
		}
		var s store.Snapshot
		if err := json.NewDecoder(z).Decode(&s); err != nil {
			return err
		}
		res, err := m.st.Merge(&s)
		if err != nil {
			return err
		}
		needs, err := m.st.Needs(phoneLimit)
		if err != nil {
			return err
		}
		writeJSON(w, 200, pushReply{Changed: res.Changed, Needs: needs})
		if res.Changed > 0 {
			m.event("degisti")
		}
		return nil
	}))

	mux.HandleFunc("GET /v1/eksik", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		needs, err := m.st.Needs(phoneLimit)
		if err != nil {
			return err
		}
		writeJSON(w, 200, pushReply{Needs: needs})
		return nil
	}))

	// Bilgisayar her turun sonunda "bitti" der; telefon son eşitleme saatini böyle bilir.
	mux.HandleFunc("POST /v1/bitti", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		m.updatePeer(p.ID, func(q *Peer, _ *live) { q.LastSync = time.Now().UnixMilli() })
		writeJSON(w, 200, map[string]bool{"ok": true})
		m.event("baglanti")
		return nil
	}))

	cmt := func(r *http.Request) int64 { n, _ := strconv.ParseInt(r.URL.Query().Get("cmt"), 10, 64); return n }
	send := func(w http.ResponseWriter, path string) error {
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			return err
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", strconv.FormatInt(st.Size(), 10))
		io.Copy(w, f)
		return nil
	}
	mux.HandleFunc("GET /v1/dosya/{uid}", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		path, _, err := m.st.Content(r.PathValue("uid"), cmt(r))
		if err != nil {
			return err
		}
		return send(w, path)
	}))
	mux.HandleFunc("GET /v1/kucuk/{uid}", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		_, thumb, err := m.st.Content(r.PathValue("uid"), cmt(r))
		if err != nil {
			return err
		}
		if thumb == "" {
			return os.ErrNotExist
		}
		return send(w, thumb)
	}))
	mux.HandleFunc("PUT /v1/dosya/{uid}", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		if err := m.st.PutContent(r.PathValue("uid"), cmt(r), r.Body); err != nil {
			return err
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		m.event("degisti")
		return nil
	}))
	mux.HandleFunc("PUT /v1/kucuk/{uid}", paired(func(w http.ResponseWriter, r *http.Request, p Peer) error {
		if err := m.st.PutThumb(r.PathValue("uid"), r.Body); err != nil {
			return err
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return nil
	}))
	return mux
}
