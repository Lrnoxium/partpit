package link

import (
	"context"
	"crypto/hmac"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/Lrnoxium/partpit/dil"
	"github.com/Lrnoxium/partpit/internal/store"
)

const (
	Port       = 47615
	proto      = 1
	phoneLimit = 25 << 20 // bundan büyük dosyalar telefona istenince iner
	codeLife   = 10 * time.Minute
)

type Role string

const (
	PC    Role = "pc"
	Phone Role = "phone"
)

type Progress struct {
	Done  int    `json:"done"`
	Total int    `json:"total"`
	Name  string `json:"name"`
}

type PeerStatus struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Addr     string   `json:"addr"`
	LastSync int64    `json:"lastSync"`
	Online   bool     `json:"online"`
	Error    string   `json:"error"`
	Clamped  []string `json:"clamped"`
}

type Status struct {
	Role      Role         `json:"role"`
	Name      string       `json:"name"`
	Port      int          `json:"port"`
	Error     string       `json:"error"`
	Code      string       `json:"code"`
	CodeUntil int64        `json:"codeUntil"`
	Addresses []string     `json:"addresses"`
	Peers     []PeerStatus `json:"peers"`
	Busy      bool         `json:"busy"`
	Progress  *Progress    `json:"progress"`
}

type live struct {
	online   bool
	err      string
	clamped  []string
	lastSeen time.Time
}

type Manager struct {
	st      *store.Store
	role    Role
	name    string
	port    int
	OnEvent func(kind string) // "degisti": kayıtlar değişti, "baglanti": durum değişti

	mu        sync.Mutex
	id        *identity
	live      map[string]*live
	code      string
	codeUntil time.Time
	tries     int
	srv       *http.Server
	srvErr    string
	busy      bool
	progress  *Progress
	skip      map[string]time.Time // içeriği iki tarafta da bulunamayan dosyalar: bir süre yeniden denenmez
	look      bool                 // kullanıcı eşitleme ekranında: uzaktaki telefonu yeniden ara
	swept     time.Time            // ağın son tarandığı an

	syncMu sync.Mutex // aynı anda tek eşitleme
	kick   chan struct{}
	ctx    context.Context
	stop   context.CancelFunc
}

func New(st *store.Store, role Role, name string, port int) (*Manager, error) {
	id, err := loadIdentity(st.Dir())
	if err != nil {
		return nil, err
	}
	if port == 0 {
		port = Port
	}
	m := &Manager{st: st, role: role, name: name, port: port, id: id, live: map[string]*live{}, skip: map[string]time.Time{}, kick: make(chan struct{}, 1)}
	m.ctx, m.stop = context.WithCancel(context.Background())
	return m, nil
}

// Start telefonda (bağlı bilgisayar varsa) dinlemeyi, bilgisayarda arka plan eşitlemesini başlatır.
func (m *Manager) Start() {
	if m.role == Phone {
		m.listenIfNeeded()
		return
	}
	go m.loop()
}

func (m *Manager) Stop() {
	m.stop()
	m.mu.Lock()
	srv := m.srv
	m.srv = nil
	m.mu.Unlock()
	if srv != nil {
		srv.Close()
	}
}

// Changed bu cihazda bir şey değişince çağrılır; bağlıysa birazdan eşitlenir.
func (m *Manager) Changed() {
	select {
	case m.kick <- struct{}{}:
	default:
	}
}

// Look eşitleme durumuna bakıldığını bildirir: telefon uzaktaysa adresi değişmiş olabilir, ağda yeniden aranır.
func (m *Manager) Look() {
	if m.role != PC {
		return
	}
	m.mu.Lock()
	ask := !m.look && time.Since(m.swept) > 30*time.Second
	for _, p := range m.id.Peers {
		ask = ask && !m.liveOf(p.ID).online
	}
	ask = ask && len(m.id.Peers) > 0
	m.look = m.look || ask
	m.mu.Unlock()
	if ask {
		m.Changed()
	}
}

func (m *Manager) event(kind string) {
	if m.OnEvent != nil {
		m.OnEvent(kind)
	}
}

func (m *Manager) liveOf(id string) *live {
	l := m.live[id]
	if l == nil {
		l = &live{}
		m.live[id] = l
	}
	return l
}

func (m *Manager) Status() Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	s := Status{Role: m.role, Name: m.name, Port: m.port, Error: m.srvErr, Peers: []PeerStatus{}, Addresses: []string{}, Busy: m.busy}
	if m.progress != nil {
		p := *m.progress
		s.Progress = &p
	}
	if m.code != "" && time.Now().Before(m.codeUntil) {
		s.Code, s.CodeUntil = m.code, m.codeUntil.UnixMilli()
	}
	for _, p := range m.id.Peers {
		l := m.liveOf(p.ID)
		on := l.online
		if m.role == Phone {
			on = time.Since(l.lastSeen) < 25*time.Second
		}
		s.Peers = append(s.Peers, PeerStatus{ID: p.ID, Name: p.Name, Addr: p.Addr, LastSync: p.LastSync, Online: on, Error: l.err, Clamped: append([]string{}, l.clamped...)})
	}
	if m.role == Phone {
		if ip := outboundIP(); ip != "" {
			s.Addresses = append(s.Addresses, ip)
		}
	}
	return s
}

// Unpair bağlantıyı kaldırır. Kayıtlar iki cihazda da olduğu gibi kalır.
func (m *Manager) Unpair(id string) {
	m.mu.Lock()
	var gone *Peer
	keep := []Peer{}
	for _, p := range m.id.Peers {
		if p.ID == id || id == "" {
			q := p
			gone = &q
			delete(m.live, p.ID)
			if m.role == PC {
				go m.farewell(q)
			}
			continue
		}
		keep = append(keep, p)
	}
	m.id.Peers = keep
	if gone != nil {
		if err := m.id.save(); err != nil {
			log.Printf("eşleştirme kaydedilemedi: %v", err)
		}
	}
	m.mu.Unlock()
	m.listenIfNeeded()
	m.event("baglanti")
}

func (m *Manager) addPeer(p Peer) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	keep := []Peer{}
	for _, x := range m.id.Peers {
		if x.ID != p.ID && x.FP != p.FP {
			keep = append(keep, x)
		}
	}
	m.id.Peers = append(keep, p)
	m.live[p.ID] = &live{online: true, lastSeen: time.Now()}
	return m.id.save()
}

func (m *Manager) updatePeer(id string, fn func(p *Peer, l *live)) {
	m.mu.Lock()
	for i := range m.id.Peers {
		if m.id.Peers[i].ID == id {
			before := m.id.Peers[i]
			fn(&m.id.Peers[i], m.liveOf(id))
			if m.id.Peers[i] != before {
				if err := m.id.save(); err != nil {
					log.Printf("eşleştirme kaydedilemedi: %v", err)
				}
			}
		}
	}
	m.mu.Unlock()
}

func (m *Manager) peers() []Peer {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]Peer{}, m.id.Peers...)
}

func (m *Manager) peerByFP(fp string) (Peer, bool) {
	for _, p := range m.peers() {
		if hmac.Equal([]byte(p.FP), []byte(fp)) {
			return p, true
		}
	}
	return Peer{}, false
}

func (m *Manager) setProgress(busy bool, p *Progress) {
	m.mu.Lock()
	m.busy, m.progress = busy, p
	m.mu.Unlock()
	m.event("baglanti")
}

func userErr(format string, a ...any) error {
	return &store.UserError{Msg: fmt.Sprintf(dil.T(format), a...), Status: 409}
}

// ---------------------------------------------------------------- ağ yardımcıları

// outboundIP paket göndermeden, yerel ağa çıkan adresi bulur.
func outboundIP() string {
	c, err := net.Dial("udp4", "192.0.2.1:9")
	if err != nil {
		return ""
	}
	defer c.Close()
	ip := c.LocalAddr().(*net.UDPAddr).IP
	if ip.IsPrivate() {
		return ip.String()
	}
	return ""
}

// localIPv4 yerel ağ adreslerini verir. Arayüz listesi alınamazsa dışarı çıkan adresin /24 ağı varsayılır.
func localIPv4() []*net.IPNet {
	var out []*net.IPNet
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() {
			out = append(out, &net.IPNet{IP: n.IP.To4(), Mask: n.Mask})
		}
	}
	if len(out) == 0 {
		if ip := net.ParseIP(outboundIP()).To4(); ip != nil {
			out = append(out, &net.IPNet{IP: ip, Mask: net.CIDRMask(24, 32)})
		}
	}
	return out
}

// neighbours bilgisayarın bulunduğu yerel ağlardaki adresleri sıralar.
func neighbours() []string {
	seen, own := map[string]bool{}, map[string]bool{}
	var near, far []string
	add := func(list *[]string, base, count uint32) {
		for i := uint32(1); i < count-1; i++ {
			v := base + i
			s := net.IPv4(byte(v>>24), byte(v>>16), byte(v>>8), byte(v)).String()
			if !seen[s] {
				seen[s] = true
				*list = append(*list, s)
			}
		}
	}
	for _, n := range localIPv4() {
		own[n.IP.String()] = true
		v := uint32(n.IP[0])<<24 | uint32(n.IP[1])<<16 | uint32(n.IP[2])<<8 | uint32(n.IP[3])
		add(&near, v&^255, 256)
		if ones, _ := n.Mask.Size(); ones >= 22 && ones < 24 {
			size := uint32(1) << (32 - ones)
			add(&far, v&^(size-1), size)
		}
	}
	out := []string{}
	for _, s := range append(near, far...) {
		if !own[s] {
			out = append(out, s)
		}
	}
	return out
}

func localNets() string {
	var l []string
	for _, n := range localIPv4() {
		l = append(l, n.String())
	}
	sort.Strings(l)
	return strings.Join(l, " ")
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func (m *Manager) tlsServer() *tls.Config {
	return &tls.Config{Certificates: []tls.Certificate{m.id.tls}, MinVersion: tls.VersionTLS13, ClientAuth: tls.RequireAnyClientCert}
}

var errGone = errors.New("bağlantı kaldırılmış")
