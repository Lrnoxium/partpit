// Partpit: elektronik malzeme, proje ve dosya takibi. Veriler yalnızca bu bilgisayarda durur.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/Lrnoxium/partpit/dil"
	"github.com/Lrnoxium/partpit/internal/api"
	"github.com/Lrnoxium/partpit/internal/link"
	"github.com/Lrnoxium/partpit/internal/shell"
	"github.com/Lrnoxium/partpit/internal/store"
	"github.com/Lrnoxium/partpit/internal/window"
	"github.com/Lrnoxium/partpit/ui"
)

var version = "1.4.0"

// exe'nin yanında bu klasörlerden biri varsa veriler orada tutulur (USB bellek için).
// Partpit'in adı 1.2'ye kadar Atölyem'di; eski klasör, veri yolu ve kimlikler kayıtlar kaybolmasın diye tanınmaya devam eder.
var portableDirs = []string{"Partpit Verileri", "Atolyem Verileri"}

func main() {
	dataFlag := flag.String("veri", "", "veri klasörü")
	serve := flag.Bool("sunucu", false, "pencere açmadan çalış ve adresi yaz")
	browser := flag.Bool("tarayici", false, "kendi penceresi yerine tarayıcıda aç")
	addr := flag.String("adres", "127.0.0.1:0", "dinlenecek yerel adres")
	uiDir := flag.String("arayuz", "", "geliştirme: arayüzü bu klasörden oku")
	phone := flag.Bool("telefon", false, "Android uygulamasının içinde çalışıyor")
	device := flag.String("ad", "", "diğer cihazda görünecek ad")
	zone := flag.String("saat", "", "saat dilimi (Android bunu programa kendiliğinden bildirmez)")
	linkPort := flag.Int("eslesme-kapisi", 0, "deneme: eşitleme bağlantı noktası")
	language := flag.String("dil", shell.Language(), "ayarlarda dil seçilene kadar kullanılacak dil (tr, en)")
	flag.Parse()
	dil.Set(*language)
	if *zone != "" {
		if l, err := time.LoadLocation(*zone); err == nil {
			time.Local = l
		} else if t, err := time.Parse("GMT-07:00", *zone); err == nil { // "GMT+03:00" gibi elle kurulmuş saat
			_, off := t.Zone()
			time.Local = time.FixedZone(*zone, off)
		}
	}

	dir, err := dataDir(*dataFlag)
	if err != nil {
		fatal(dil.T("Veri klasörü bulunamadı."), err)
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fatal(fmt.Sprintf(dil.T("Veri klasörü oluşturulamadı:\n%s"), dir), err)
	}
	sum := sha256.Sum256([]byte(strings.ToLower(dir)))
	class := "AtolyemPencere-" /* eski ad: 1.2 ve öncesiyle aynı anda açılmasın */ + hex.EncodeToString(sum[:4])
	addrFile := filepath.Join(dir, "acik-adres.txt")
	if !window.Single(class) {
		// Zaten açık: onu öne getir. Diğer kopya yeni açılıyorsa penceresi için biraz bekle.
		for range 20 {
			if window.Existing(class) {
				return
			}
			if b, err := os.ReadFile(addrFile); err == nil {
				shell.AppWindow(string(b), shell.CacheDir("Edge"))
				return
			}
			time.Sleep(200 * time.Millisecond)
		}
		return
	}
	os.Remove(addrFile) // önceki açılıştan kalmış olabilir
	defer startLog(dir)()
	log.Printf("Partpit %s, %s/%s, veri: %s", version, runtime.GOOS, runtime.GOARCH, dir)

	st, err := store.Open(dir)
	if err != nil {
		fatal(fmt.Sprintf(dil.T("Kayıtlar açılamadı.\n\nVeri klasörü: %s\nGünlük yedekler bu klasördeki “yedekler” klasöründe duruyor."), dir), err)
	}
	defer st.Close()
	if err := st.SetSide(*phone); err != nil {
		fatal(dil.T("Kayıtlar açılamadı."), err)
	}
	go keepBackups(st)

	files := ui.FS()
	if *uiDir != "" {
		files = os.DirFS(*uiDir)
	}
	srv := api.New(st, shell.Shell{}, files, version)
	srv.OnFrame = func(raw json.RawMessage) {
		var f window.Frame
		if json.Unmarshal(raw, &f) == nil {
			window.SetFrame(f)
			st.SetSettingJSON("frame", f)
		}
	}
	role, name := link.PC, *device
	if *phone {
		role, srv.Platform = link.Phone, "android"
	} else {
		st.Trash = shell.Shell{}.Trash
	}
	if name == "" {
		if name, _ = os.Hostname(); name == "" {
			name = "Partpit"
		}
	}
	lm, err := link.New(st, role, name, *linkPort)
	if err != nil {
		log.Printf("eşitleme kullanılamıyor: %v", err)
	} else {
		srv.Link, lm.OnEvent, st.OnChange = lm, srv.Notify, lm.Changed
		lm.Start()
		defer lm.Stop()
	}

	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		fatal(dil.T("Uygulama başlatılamadı."), err)
	}
	url := srv.StartURL(ln.Addr().String())
	hs := &http.Server{Handler: srv.Handler(), ReadHeaderTimeout: 10 * time.Second, ErrorLog: log.Default()}
	go hs.Serve(ln)
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		hs.Shutdown(ctx)
		hs.Close()
	}()

	if *serve {
		fmt.Println(url)
		stop := make(chan os.Signal, 1)
		signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
		if *phone { // Android uygulaması kapanınca bu kanal da kapanır
			go func() {
				io.Copy(io.Discard, os.Stdin)
				stop <- os.Interrupt
			}()
		}
		<-stop
		return
	}
	if !*browser {
		if err = openWindow(st, url, class); err == nil {
			return
		}
		log.Printf("pencere açılamadı, tarayıcıya geçiliyor: %v", err)
	}
	os.WriteFile(addrFile, []byte(url), 0o600)
	defer os.Remove(addrFile)
	if err := shell.AppWindow(url, shell.CacheDir("Edge")); err != nil {
		fatal(dil.T("Uygulama penceresi açılamadı. Microsoft Edge ya da WebView2 kurulu olmalı."), err)
	}
	waitBrowser(srv)
}

func openWindow(st *store.Store, url, class string) error {
	o := window.Options{Title: "Partpit", Class: class, CacheDir: shell.CacheDir("WebView2"), URL: url,
		Frame:   window.Frame{Caption: "#17305c", Back: "#f3f5f9"},
		OnClose: func(s window.State) { st.SetSettingJSON("window", s) },
	}
	// Pencere açılırken uygulama çökerse iz kalır; bir sonraki açılış doğrudan tarayıcı yolunu kullanır.
	guard := filepath.Join(st.Dir(), "pencere-deneniyor.txt")
	if _, err := os.Stat(guard); err == nil {
		os.Remove(guard)
		return errors.New("önceki açılışta pencere tamamlanamamış")
	}
	os.WriteFile(guard, []byte(time.Now().Format(time.RFC3339)), 0o644)
	defer os.Remove(guard)
	o.OnReady = func() { os.Remove(guard) }
	st.SettingJSON("frame", &o.Frame)
	var saved window.State
	if st.SettingJSON("window", &saved) {
		o.Saved = &saved
	}
	return window.Run(o)
}

// waitBrowser arayüz tarayıcıda açıkken bekler; sekme kapanınca uygulama da kapanır.
func waitBrowser(srv *api.Server) {
	started, idle := time.Now(), time.Time{}
	for {
		time.Sleep(time.Second)
		n, seen := srv.Live()
		switch {
		case n > 0:
			idle = time.Time{}
		case !seen:
			if time.Since(started) > 3*time.Minute {
				return
			}
		case idle.IsZero():
			idle = time.Now()
		case time.Since(idle) > 8*time.Second:
			return
		}
	}
}

func dataDir(flagged string) (string, error) {
	if flagged != "" {
		return filepath.Abs(flagged)
	}
	if exe, err := os.Executable(); err == nil {
		for _, name := range portableDirs {
			p := filepath.Join(filepath.Dir(exe), name)
			if s, err := os.Stat(p); err == nil && s.IsDir() {
				return p, nil
			}
		}
	}
	return shell.DefaultDataDir()
}

func keepBackups(st *store.Store) {
	time.Sleep(3 * time.Second) // açılışı yavaşlatmasın
	for {
		if err := st.AutoBackup(); err != nil {
			log.Printf("otomatik yedek alınamadı: %v", err)
		}
		time.Sleep(3 * time.Hour)
	}
}

func startLog(dir string) func() {
	p := filepath.Join(dir, "gunluk.txt")
	if s, err := os.Stat(p); err == nil && s.Size() > 1<<20 {
		os.Rename(p, filepath.Join(dir, "gunluk-eski.txt"))
	}
	f, err := os.OpenFile(p, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return func() {}
	}
	log.SetOutput(io.MultiWriter(f, os.Stderr))
	return func() { log.SetOutput(os.Stderr); f.Close() }
}

func fatal(text string, err error) {
	if err != nil {
		log.Printf("%s: %v", text, err)
		if !errors.Is(err, os.ErrNotExist) {
			text += "\n\n" + err.Error()
		}
	}
	shell.Alert("Partpit", text)
	os.Exit(1)
}
