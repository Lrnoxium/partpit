// Package link telefon ile bilgisayarı aynı yerel ağda eşitler. İnternet ya da hesap gerekmez.
//
// Telefon dinler, bilgisayar bağlanır: Windows güvenlik duvarı dışarı giden bağlantıya karışmadığı için
// kullanıcıya izin sorulmaz. Her cihazın kendi sertifikası vardır; eşleştirme sırasında telefonda görünen
// kod bilgisayara yazılır ve iki taraf kodla birbirinin sertifikasını doğrular. Sonraki bağlantılar
// yalnızca bu sertifikalarla ve şifreli kurulur.
package link

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// FileName kimlik ve eşleştirme bilgisidir; yedeklere girmez, başka cihaza taşınmaz.
const FileName = "esitleme.json"

type Peer struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	FP       string `json:"fp"` // sertifika parmak izi
	Addr     string `json:"addr,omitempty"`
	LastSync int64  `json:"lastSync"`
}

type identity struct {
	ID    string `json:"id"`
	Cert  string `json:"cert"`
	Key   string `json:"key"`
	Peers []Peer `json:"peers"`

	path string
	tls  tls.Certificate
	fp   string
}

func loadIdentity(dir string) (*identity, error) {
	id := &identity{path: filepath.Join(dir, FileName)}
	if b, err := os.ReadFile(id.path); err == nil {
		if json.Unmarshal(b, id) == nil && id.use() == nil {
			return id, nil
		}
		os.Rename(id.path, id.path+".bozuk")
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	raw := make([]byte, 8)
	rand.Read(raw)
	tpl := &x509.Certificate{SerialNumber: big.NewInt(time.Now().UnixNano()), Subject: pkix.Name{CommonName: "atolyem"},
		NotBefore: time.Unix(0, 0), NotAfter: time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC), DNSNames: []string{"atolyem"},
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth, x509.ExtKeyUsageClientAuth}}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if err != nil {
		return nil, err
	}
	kb, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, err
	}
	*id = identity{path: id.path, ID: hex.EncodeToString(raw), Peers: []Peer{},
		Cert: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})),
		Key:  string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: kb}))}
	if err := id.use(); err != nil {
		return nil, err
	}
	return id, id.save()
}

func (id *identity) use() (err error) {
	if id.tls, err = tls.X509KeyPair([]byte(id.Cert), []byte(id.Key)); err != nil {
		return err
	}
	if id.ID == "" || len(id.tls.Certificate) == 0 {
		return errors.New("kimlik eksik")
	}
	id.fp = fingerprint(id.tls.Certificate[0])
	return nil
}

func (id *identity) save() error {
	b, err := json.MarshalIndent(id, "", " ")
	if err != nil {
		return err
	}
	tmp := id.path + ".yeni"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, id.path)
}

func fingerprint(der []byte) string {
	h := sha256.Sum256(der)
	return hex.EncodeToString(h[:])
}

// ---------------------------------------------------------------- kod

const alphabet = "23456789ABCDEFGHJKMNPQRSTVWXYZ" // karışan harfler yok: 0/O, 1/I/L, U

func newCode() string {
	b := make([]byte, 8)
	for i := range b {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		if err != nil {
			panic(err)
		}
		b[i] = alphabet[n.Int64()]
	}
	return string(b)
}

func cleanCode(s string) string {
	return strings.Map(func(r rune) rune {
		if strings.ContainsRune(alphabet, r) {
			return r
		}
		return -1
	}, strings.ToUpper(strings.NewReplacer("ı", "I", "i", "I").Replace(s)))
}

// proof kodu bilen tarafın, gördüğü iki sertifikaya bağlı kanıtıdır. Araya giren biri kendi
// sertifikasını göstereceği için aynı kanıtı üretemez.
func proof(code, side, phoneFP, pcFP string) (string, error) {
	k, err := pbkdf2.Key(sha256.New, code, []byte("atolyem-esle-1"+phoneFP+pcFP), 120_000, 32)
	if err != nil {
		return "", err
	}
	m := hmac.New(sha256.New, k)
	m.Write([]byte(side + "|" + phoneFP + "|" + pcFP))
	return hex.EncodeToString(m.Sum(nil)), nil
}
