package window

import (
	"os"
	"runtime"
	"testing"
	"time"
	"unsafe"
)

// Pencere kabuğunu WebView2 olmadan dener: açılış, boyut, çerçeve rengi, konumun saklanması, kapanış.
func TestWindowShell(t *testing.T) {
	runtime.LockOSThread() // uygulamada ana iş parçacığı init içinde kilitlenir; test kendi goroutine'inde çalışır
	defer runtime.UnlockOSThread()
	var got *State
	o := Options{Title: "Partpit", Class: "PartpitDeneme", Frame: Frame{Caption: "#17305c", Back: "#f3f5f9"},
		Saved: &State{L: 60, T: 40, R: 1060, B: 740}, OnClose: func(s State) { got = &s }}
	a := &app{o: o}
	a.frame.Store(&o.Frame)
	current = a
	if err := a.create(); err != nil {
		t.Fatal(err)
	}
	s, ok := a.state()
	t.Logf("durum %+v %v dpi %d", s, ok, dpi(a.hwnd))
	if s.R-s.L != 1000 || s.B-s.T != 700 {
		t.Fatalf("kayıtlı boyut uygulanmadı: %+v", s)
	}
	if !Existing("PartpitDeneme") || Existing("BoyleBirPencereYok") {
		t.Fatal("açık pencere bulunamadı")
	}
	if !Single("PartpitDenemeKilit") || Single("PartpitDenemeKilit") {
		t.Fatal("tek kopya kilidi çalışmıyor")
	}
	if v := Available(); v != "" {
		t.Logf("WebView2 %s", v)
	}
	go func() {
		time.Sleep(700 * time.Millisecond)
		SetFrame(Frame{Dark: true, Caption: "#0e1a33", Back: "#0f141d"})
		time.Sleep(700 * time.Millisecond)
		if f := os.Getenv("BEKLE"); f != "" {
			time.Sleep(4 * time.Second)
		}
		pPostMessage.Call(a.hwnd, wmClose, 0, 0)
	}()
	var m msg
	for {
		if r, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(r) <= 0 {
			break
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	if got == nil || got.R-got.L != 1000 {
		t.Fatalf("kapanışta konum saklanmadı: %+v", got)
	}
}
