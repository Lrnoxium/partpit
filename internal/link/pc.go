package link

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/hmac"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/Lrnoxium/partpit/dil"
	"github.com/Lrnoxium/partpit/internal/store"
)

// Bilgisayar tarafı: telefonu bulur, eşleştirir ve iki yönlü eşitler.

type conn struct {
	m    *Manager
	addr string
	fp   string // telefondan görülen sertifika
	http *http.Client
}

type httpError struct {
	status int
	msg    string
}

func (e *httpError) Error() string { return fmt.Sprintf("%s (%d)", e.msg, e.status) }

// dial telefona bağlanır. want verilirse yalnızca o sertifika kabul edilir.
func (m *Manager) dial(addr, want string, timeout time.Duration) *conn {
	c := &conn{m: m, addr: addr}
	var mu sync.Mutex
	cfg := &tls.Config{Certificates: []tls.Certificate{m.id.tls}, MinVersion: tls.VersionTLS13, ServerName: "atolyem",
		InsecureSkipVerify: true, // güven, eşleştirmede doğrulanan parmak izinden gelir
		VerifyPeerCertificate: func(raw [][]byte, _ [][]*x509.Certificate) error {
			if len(raw) == 0 {
				return errors.New("sertifika yok")
			}
			fp := fingerprint(raw[0])
			if want != "" && !hmac.Equal([]byte(fp), []byte(want)) {
				return errors.New("başka bir cihaz")
			}
			mu.Lock()
			c.fp = fp
			mu.Unlock()
			return nil
		}}
	d := &net.Dialer{Timeout: timeout}
	c.http = &http.Client{Transport: &http.Transport{Proxy: nil, TLSClientConfig: cfg, DialContext: d.DialContext, TLSHandshakeTimeout: 6 * time.Second,
		ResponseHeaderTimeout: 90 * time.Second, IdleConnTimeout: 20 * time.Second, MaxIdleConnsPerHost: 2, ForceAttemptHTTP2: false, DisableCompression: true}}
	return c
}

func (c *conn) close() { c.http.CloseIdleConnections() }

func (c *conn) do(ctx context.Context, method, path string, body io.Reader, size int64) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, "https://"+c.addr+"/v1"+path, body)
	if err != nil {
		return nil, err
	}
	if size >= 0 && body != nil {
		req.ContentLength = size
	}
	res, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != 200 {
		defer res.Body.Close()
		var e struct{ Error string }
		json.NewDecoder(io.LimitReader(res.Body, 1<<14)).Decode(&e)
		return nil, &httpError{res.StatusCode, e.Error}
	}
	return res, nil
}

func (c *conn) json(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	size := int64(-1)
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body, size = bytes.NewReader(b), int64(len(b))
	}
	res, err := c.do(ctx, method, path, body, size)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if out == nil {
		io.Copy(io.Discard, res.Body)
		return nil
	}
	return json.NewDecoder(res.Body).Decode(out)
}

func (c *conn) hello(ctx context.Context, timeout time.Duration) (hello, error) {
	var h hello
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	if err := c.json(ctx, "GET", "/merhaba", nil, &h); err != nil {
		return h, err
	}
	if h.App != "atolyem" {
		return h, errors.New("Partpit değil")
	}
	return h, nil
}

type found struct {
	addr string
	fp   string
	h    hello
}

// sweep yerel ağda telefonları arar. Yalnızca dışarı bağlantı açar, güvenlik duvarı izni gerektirmez.
func (m *Manager) sweep(ctx context.Context) []found {
	m.mu.Lock()
	m.swept = time.Now()
	m.mu.Unlock()
	return m.scan(ctx, neighbours())
}

func (m *Manager) scan(ctx context.Context, hosts []string) []found {
	jobs, out := make(chan string), []found{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for range 160 {
		wg.Go(func() {
			for h := range jobs {
				addr := net.JoinHostPort(h, fmt.Sprint(m.port))
				d := net.Dialer{Timeout: 900 * time.Millisecond}
				k, err := d.DialContext(ctx, "tcp4", addr)
				if err != nil {
					continue
				}
				k.Close()
				c := m.dial(addr, "", 2*time.Second)
				if h, err := c.hello(ctx, 5*time.Second); err == nil {
					mu.Lock()
					out = append(out, found{addr, c.fp, h})
					mu.Unlock()
				}
				c.close()
			}
		})
	}
	for _, h := range hosts {
		select {
		case jobs <- h:
		case <-ctx.Done():
		}
	}
	close(jobs)
	wg.Wait()
	return out
}

func (m *Manager) withPort(addr string) string {
	addr = strings.TrimSpace(addr)
	if _, _, err := net.SplitHostPort(addr); err != nil {
		return net.JoinHostPort(addr, fmt.Sprint(m.port))
	}
	return addr
}

const notFoundMsg = "Telefon bulunamadı. Telefonda kod ekranı açık mı ve iki cihaz aynı Wi-Fi’de mi? Yine bulamazsa telefonda yazan adresi gir."

// Pair telefonda görünen kodla eşleştirir ve ilk eşitlemeyi başlatır.
func (m *Manager) Pair(ctx context.Context, code, addr string) (Peer, error) {
	if m.role != PC {
		return Peer{}, userErr("Kod bilgisayara yazılır.")
	}
	code = cleanCode(code)
	if len(code) != 8 {
		return Peer{}, userErr("Kod 8 karakter olmalı. Telefondaki kodu olduğu gibi yaz.")
	}
	var list []found
	if strings.TrimSpace(addr) != "" {
		a := m.withPort(addr)
		c := m.dial(a, "", 4*time.Second)
		h, err := c.hello(ctx, 8*time.Second)
		c.close()
		if err != nil {
			log.Printf("eşleştirme %s: %v", a, err)
			return Peer{}, userErr("Bu adresteki telefona ulaşılamadı. Adresi kontrol et ve iki cihazın aynı Wi-Fi’de olduğundan emin ol.")
		}
		list = []found{{a, c.fp, h}}
	} else {
		list = m.sweep(ctx)
	}
	if len(list) == 0 {
		return Peer{}, userErr(notFoundMsg)
	}
	wrong, seen := false, false
	for _, f := range list {
		if f.h.Proto != proto {
			return Peer{}, userErr("İki cihazdaki Partpit sürümü farklı. İkisini de güncelle.")
		}
		if !f.h.Pairing {
			continue
		}
		seen = true
		c := m.dial(f.addr, f.fp, 4*time.Second)
		mine, err := proof(code, "bilgisayar", f.fp, m.id.fp)
		if err != nil {
			return Peer{}, err
		}
		var out pairMsg
		err = c.json(ctx, "POST", "/esles", pairMsg{ID: m.id.ID, Name: m.name, Proof: mine}, &out)
		c.close()
		var he *httpError
		if errors.As(err, &he) && (he.status == 403 || he.status == 410) {
			wrong = true
			continue
		}
		if err != nil {
			return Peer{}, userErr("Telefonla bağlantı yarıda kesildi. Yeniden dene.")
		}
		theirs, err := proof(code, "telefon", f.fp, m.id.fp)
		if err != nil || !hmac.Equal([]byte(theirs), []byte(out.Proof)) {
			return Peer{}, userErr("Telefon doğrulanamadı. Telefonda yeni kod al ve yeniden dene.")
		}
		p := Peer{ID: out.ID, Name: out.Name, FP: f.fp, Addr: f.addr}
		if err := m.addPeer(p); err != nil {
			return Peer{}, err
		}
		m.event("baglanti")
		m.Changed()
		return p, nil
	}
	if wrong {
		return Peer{}, userErr("Kod yanlış ya da süresi dolmuş. Telefondaki kodu kontrol et.")
	}
	if !seen {
		return Peer{}, userErr("Telefon bulundu ama kod ekranı kapalı. Telefonda “Bilgisayara bağla”ya dokun.")
	}
	return Peer{}, userErr(notFoundMsg)
}

func (m *Manager) farewell(p Peer) {
	if p.Addr == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c := m.dial(p.Addr, p.FP, 2*time.Second)
	defer c.close()
	c.json(ctx, "POST", "/ayril", nil, nil)
}

// loop bağlı telefonları izler; değişiklik olunca birkaç saniye içinde eşitler.
func (m *Manager) loop() {
	nets, first := "", true
	for {
		online, search := false, false
		ps := m.peers()
		if len(ps) > 0 {
			// Uygulama yeni açıldı, ağ değişti, kullanıcı bekliyor ya da telefon epeydir uzakta: adresi eskimiş olabilir.
			n := localNets()
			m.mu.Lock()
			search = n != nets || first || m.look || time.Since(m.swept) > 10*time.Minute
			m.look = false
			m.mu.Unlock()
			nets, first = n, false
		}
		for _, p := range ps {
			if m.syncPeer(m.ctx, p, search) == nil {
				online = true
			}
		}
		wait := 8 * time.Second
		if online {
			wait = 4 * time.Second
		}
		select {
		case <-m.ctx.Done():
			return
		case <-time.After(wait):
		case <-m.kick:
			select { // art arda gelen değişiklikleri topla
			case <-m.ctx.Done():
				return
			case <-time.After(700 * time.Millisecond):
			}
			select {
			case <-m.kick:
			default:
			}
		}
	}
}

// SyncNow kullanıcının isteğiyle eşitler; telefonu ağda yeniden arar.
func (m *Manager) SyncNow(ctx context.Context) error {
	ps := m.peers()
	if len(ps) == 0 {
		return userErr("Bağlı telefon yok.")
	}
	var last error
	for _, p := range ps {
		last = m.syncPeer(ctx, p, true)
	}
	return last
}

func (m *Manager) syncPeer(ctx context.Context, p Peer, search bool) (err error) {
	m.syncMu.Lock()
	defer m.syncMu.Unlock()
	c, h, err := m.reach(ctx, p, search)
	if err != nil {
		was := false
		m.updatePeer(p.ID, func(_ *Peer, l *live) { was, l.online = l.online, false })
		if was {
			m.event("baglanti")
		}
		if errors.Is(err, errGone) {
			m.updatePeer(p.ID, func(_ *Peer, l *live) {
				l.err = dil.T("Telefondaki bağlantı kaldırılmış. Bağlantıyı kaldırıp yeniden bağla.")
			})
			m.event("baglanti")
			return userErr("Telefondaki bağlantı kaldırılmış. Bağlantıyı kaldırıp yeniden bağla.")
		}
		return userErr("Telefona ulaşılamadı. Telefonda Partpit açık mı ve iki cihaz aynı Wi-Fi’de mi?")
	}
	defer c.close()
	fresh := false
	m.updatePeer(p.ID, func(q *Peer, l *live) {
		fresh = !l.online || l.err != ""
		l.online, l.err = true, ""
		q.Name, q.Addr = h.Name, c.addr
	})
	if fresh {
		m.event("baglanti")
	}
	worked, err := m.exchange(ctx, c, h, p)
	if worked {
		m.setProgress(false, nil)
	}
	if err != nil {
		msg := dil.T("Eşitleme yarıda kaldı, birazdan yeniden denenecek.")
		var ue *store.UserError
		var he *httpError
		if errors.As(err, &ue) {
			msg = ue.Msg
		} else if errors.As(err, &he) && he.status < 500 && he.status != 404 {
			msg = he.msg
		}
		log.Printf("eşitleme: %v", err)
		m.updatePeer(p.ID, func(_ *Peer, l *live) { l.err = msg })
		m.event("baglanti")
		return userErr("%s", msg)
	}
	return nil
}

// reach telefona bilinen adresinden, olmazsa ağı tarayarak ulaşır.
func (m *Manager) reach(ctx context.Context, p Peer, search bool) (*conn, hello, error) {
	try := func(addr string) (*conn, hello, error) {
		c := m.dial(addr, p.FP, 2500*time.Millisecond)
		h, err := c.hello(ctx, 8*time.Second)
		if err != nil {
			c.close()
			return nil, h, err
		}
		if !h.Paired {
			c.close()
			return nil, h, errGone
		}
		return c, h, nil
	}
	var err error = os.ErrNotExist
	if p.Addr != "" {
		c, h, e := try(p.Addr)
		if e == nil || errors.Is(e, errGone) {
			return c, h, e
		}
		err = e
	}
	if search {
		for _, f := range m.sweep(ctx) {
			if f.fp == p.FP {
				return try(f.addr)
			}
		}
	}
	return nil, hello{}, err
}

// exchange kayıtları ve dosyaları iki yönde taşır. worked, gerçekten bir şey taşındığını söyler.
func (m *Manager) exchange(ctx context.Context, c *conn, h hello, p Peer) (worked bool, err error) {
	begin := func() {
		if !worked {
			worked = true
			m.setProgress(true, nil)
		}
	}
	mine, err := m.st.Fingerprint()
	if err != nil {
		return worked, err
	}
	var needs []store.Need
	if mine != h.State {
		begin()
		res, err := c.do(ctx, "GET", "/durum", nil, -1)
		if err != nil {
			return worked, err
		}
		z, err := gzip.NewReader(res.Body)
		if err != nil {
			res.Body.Close()
			return worked, err
		}
		var theirs store.Snapshot
		err = json.NewDecoder(z).Decode(&theirs)
		res.Body.Close()
		if err != nil {
			return worked, err
		}
		merged, err := m.st.Merge(&theirs)
		if err != nil {
			return worked, err
		}
		if merged.Changed > 0 {
			m.event("degisti")
		}
		if len(merged.Clamped) > 0 {
			m.updatePeer(p.ID, func(_ *Peer, l *live) { l.clamped = merged.Clamped })
		}
		snap, err := m.st.Snapshot()
		if err != nil {
			return worked, err
		}
		var buf bytes.Buffer
		w := gzip.NewWriter(&buf)
		if err := json.NewEncoder(w).Encode(snap); err != nil {
			return worked, err
		}
		w.Close()
		out, err := c.do(ctx, "POST", "/durum", &buf, int64(buf.Len()))
		if err != nil {
			return worked, err
		}
		var rep pushReply
		err = json.NewDecoder(out.Body).Decode(&rep)
		out.Body.Close()
		if err != nil {
			return worked, err
		}
		needs = rep.Needs
	} else {
		var rep pushReply
		if err := c.json(ctx, "GET", "/eksik", nil, &rep); err != nil {
			return worked, err
		}
		needs = rep.Needs
	}

	all, err := m.st.Needs(0)
	if err != nil {
		return worked, err
	}
	pull := all[:0]
	for _, n := range all {
		if time.Since(m.skip[n.UID]) > 10*time.Minute {
			pull = append(pull, n)
		}
	}
	total := len(pull) + len(needs)
	step := 0
	for _, n := range pull {
		begin()
		step++
		m.setProgress(true, &Progress{step, total, ""})
		if err := m.pull(ctx, c, n); missing(err) {
			m.skip[n.UID] = time.Now()
			continue
		} else if err != nil {
			return worked, err
		}
		delete(m.skip, n.UID)
		m.event("degisti")
	}
	for _, n := range needs {
		path, thumb, err := m.st.Content(n.UID, n.CMT)
		if err != nil {
			continue // içerik bu bilgisayarda da yok
		}
		begin()
		step++
		m.setProgress(true, &Progress{step, total, ""})
		if err := m.push(ctx, c, n, path, thumb); err != nil && !missing(err) {
			return worked, err
		}
	}
	if worked || p.LastSync == 0 || time.Since(time.UnixMilli(p.LastSync)) > time.Minute {
		if err := c.json(ctx, "POST", "/bitti", nil, nil); err != nil {
			return worked, err
		}
		m.updatePeer(p.ID, func(q *Peer, _ *live) { q.LastSync = time.Now().UnixMilli() })
		m.event("baglanti")
	}
	return worked, nil
}

func missing(err error) bool {
	if err == nil {
		return false
	}
	var he *httpError
	return errors.Is(err, os.ErrNotExist) || (errors.As(err, &he) && he.status == 404)
}

func (m *Manager) pull(ctx context.Context, c *conn, n store.Need) error {
	q := fmt.Sprintf("/%s?cmt=%d", n.UID, n.CMT)
	res, err := c.do(ctx, "GET", "/dosya"+q, nil, -1)
	if err != nil {
		return err
	}
	err = m.st.PutContent(n.UID, n.CMT, res.Body)
	res.Body.Close()
	if err != nil {
		return err
	}
	if t, err := c.do(ctx, "GET", "/kucuk"+q, nil, -1); err == nil {
		m.st.PutThumb(n.UID, t.Body)
		t.Body.Close()
	}
	return nil
}

func (m *Manager) push(ctx context.Context, c *conn, n store.Need, path, thumb string) error {
	put := func(kind, p string) error {
		f, err := os.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			return err
		}
		res, err := c.do(ctx, "PUT", fmt.Sprintf("/%s/%s?cmt=%d", kind, n.UID, n.CMT), f, st.Size())
		if err != nil {
			return err
		}
		io.Copy(io.Discard, res.Body)
		return res.Body.Close()
	}
	if thumb != "" { // önce küçük resim: dosya gelince liste hemen doğru görünür
		if err := put("kucuk", thumb); err != nil && !missing(err) {
			return err
		}
	}
	return put("dosya", path)
}
