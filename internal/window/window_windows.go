// Package window uygulamanın Windows penceresidir: sade bir Win32 penceresi ve içinde WebView2.
package window

import (
	"errors"
	"fmt"
	"log"
	"os"
	"runtime"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"github.com/Lrnoxium/partpit/internal/webview2/edge"
	"github.com/Lrnoxium/partpit/internal/webview2/webviewloader"

	"golang.org/x/sys/windows"
)

func init() { runtime.LockOSThread() } // pencere ana iş parçacığında yaşar

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	gdi32    = windows.NewLazySystemDLL("gdi32.dll")
	dwmapi   = windows.NewLazySystemDLL("dwmapi.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")

	pLoadImage          = user32.NewProc("LoadImageW")
	pLoadCursor         = user32.NewProc("LoadCursorW")
	pGetSystemMetrics   = user32.NewProc("GetSystemMetrics")
	pRegisterClassEx    = user32.NewProc("RegisterClassExW")
	pCreateWindowEx     = user32.NewProc("CreateWindowExW")
	pDefWindowProc      = user32.NewProc("DefWindowProcW")
	pDestroyWindow      = user32.NewProc("DestroyWindow")
	pShowWindow         = user32.NewProc("ShowWindow")
	pUpdateWindow       = user32.NewProc("UpdateWindow")
	pGetMessage         = user32.NewProc("GetMessageW")
	pTranslateMessage   = user32.NewProc("TranslateMessage")
	pDispatchMessage    = user32.NewProc("DispatchMessageW")
	pPostMessage        = user32.NewProc("PostMessageW")
	pPostQuitMessage    = user32.NewProc("PostQuitMessage")
	pSetWindowPos       = user32.NewProc("SetWindowPos")
	pGetWindowPlacement = user32.NewProc("GetWindowPlacement")
	pSetWindowPlacement = user32.NewProc("SetWindowPlacement")
	pFindWindow         = user32.NewProc("FindWindowW")
	pIsIconic           = user32.NewProc("IsIconic")
	pSetForeground      = user32.NewProc("SetForegroundWindow")
	pGetDpiForWindow    = user32.NewProc("GetDpiForWindow")
	pGetDpiForSystem    = user32.NewProc("GetDpiForSystem")
	pSystemParameters   = user32.NewProc("SystemParametersInfoW")
	pInvalidateRect     = user32.NewProc("InvalidateRect")
	pFillRect           = user32.NewProc("FillRect")
	pSetTimer           = user32.NewProc("SetTimer")
	pGetClientRect      = user32.NewProc("GetClientRect")
	pCreateSolidBrush   = gdi32.NewProc("CreateSolidBrush")
	pDeleteObject       = gdi32.NewProc("DeleteObject")
	pDwmSetAttribute    = dwmapi.NewProc("DwmSetWindowAttribute")
	pGetModuleHandle    = kernel32.NewProc("GetModuleHandleW")
)

const (
	wmDestroy       = 0x0002
	wmMove          = 0x0003
	wmSize          = 0x0005
	wmSetFocus      = 0x0007
	wmClose         = 0x0010
	wmEraseBkgnd    = 0x0014
	wmEndSession    = 0x0016
	wmGetMinMaxInfo = 0x0024
	wmTimer         = 0x0113
	wmMoving        = 0x0216
	wmDpiChanged    = 0x02E0
	wmFrame         = 0x8000 + 1 // WM_APP+1: çerçeve rengi değişti

	wsOverlappedWindow = 0x00CF0000
	wsClipChildren     = 0x02000000
	cwUseDefault       = 0x80000000

	swHide          = 0
	swShowNormal    = 1
	swShowMinimized = 2
	swShowMaximized = 3
	swRestore       = 9
)

type (
	point struct{ X, Y int32 }
	rect  struct{ Left, Top, Right, Bottom int32 }
	msg   struct {
		Hwnd    uintptr
		Message uint32
		WParam  uintptr
		LParam  uintptr
		Time    uint32
		Pt      point
		Private uint32
	}
	minMaxInfo struct{ Reserved, MaxSize, MaxPosition, MinTrack, MaxTrack point }
	wndClassEx struct {
		Size, Style            uint32
		WndProc                uintptr
		ClsExtra, WndExtra     int32
		Instance, Icon, Cursor uintptr
		Background             uintptr
		MenuName, ClassName    *uint16
		IconSm                 uintptr
	}
	placement struct {
		Length, Flags, ShowCmd uint32
		MinPosition, MaxPos    point
		Normal                 rect
	}
)

// State pencerenin son yeri ve boyutudur.
type State struct {
	L, T, R, B int32
	Max        bool
}

// Frame pencere çerçevesinin görünümüdür; arayüz temasıyla birlikte değişir.
type Frame struct {
	Dark    bool   `json:"dark"`
	Caption string `json:"caption"` // "#16325c"
	Back    string `json:"back"`
}

type Options struct {
	Title, Class string
	CacheDir     string
	Frame        Frame
	Saved        *State
	OnReady      func() // WebView2 hazır ve sayfa yükleniyor
	OnClose      func(State)
	URL          string
}

type app struct {
	o      Options
	hwnd   uintptr
	web    *edge.Chromium
	ready  bool
	frame  atomic.Pointer[Frame]
	brush  uintptr
	closed bool
}

var (
	current *app
	// ErrNoRuntime bilgisayarda WebView2 yoksa döner.
	ErrNoRuntime = errors.New("WebView2 çalışma zamanı kurulu değil")
)

func u16(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }

// colorref "#rrggbb" metnini Windows'un 0x00bbggrr biçimine çevirir.
func colorref(s string, def uint32) uint32 {
	var r, g, b uint32
	if n, err := fmt.Sscanf(s, "#%02x%02x%02x", &r, &g, &b); err != nil || n != 3 {
		return def
	}
	return b<<16 | g<<8 | r
}

// Existing açık olan pencereyi öne getirir. Pencere yoksa false döner.
func Existing(class string) bool {
	h, _, _ := pFindWindow.Call(uintptr(unsafe.Pointer(u16(class))), 0)
	if h == 0 {
		return false
	}
	if r, _, _ := pIsIconic.Call(h); r != 0 {
		pShowWindow.Call(h, swRestore)
	}
	pSetForeground.Call(h)
	return true
}

// Available WebView2'nin kurulu sürümünü verir; yoksa boş döner.
func Available() string {
	v, err := webviewloader.GetAvailableCoreWebView2BrowserVersionString("")
	if err != nil {
		log.Printf("WebView2 aranamadı: %v", err)
		return ""
	}
	return v
}

// Run pencereyi açar ve kapanana kadar bekler. WebView2 başlamazsa pencereyi kapatıp hata döner.
func Run(o Options) error {
	if Available() == "" {
		return ErrNoRuntime
	}
	if err := os.MkdirAll(o.CacheDir, 0o755); err != nil {
		return err
	}
	windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
	a := &app{o: o}
	a.frame.Store(&o.Frame)
	current = a
	if err := a.create(); err != nil {
		return err
	}
	a.web = edge.NewChromium()
	a.web.DataPath = o.CacheDir
	a.web.ProcessFailedCallback = a.processFailed
	if err := a.web.Embed(a.hwnd, 25*time.Second); err != nil {
		a.o.OnClose = nil
		pDestroyWindow.Call(a.hwnd)
		// WM_QUIT kuyrukta kalmasın
		var m msg
		for {
			if r, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(r) <= 0 {
				break
			}
		}
		return err
	}
	if s, err := a.web.GetSettings(); err == nil && s != nil {
		s.PutAreDevToolsEnabled(os.Getenv("PARTPIT_GELISTIRICI") != "")
		s.PutIsStatusBarEnabled(false)
		s.PutIsBuiltInErrorPageEnabled(true)
	}
	a.web.PutIsGeneralAutofillEnabled(false)
	a.web.PutIsPasswordAutosaveEnabled(false)
	a.web.PutIsSwipeNavigationEnabled(false)
	a.web.SetGlobalPermission(edge.CoreWebView2PermissionStateDefault)
	a.applyFrame()
	a.ready = true
	a.web.Resize()
	a.web.Navigate(o.URL)
	a.web.Focus()
	if o.OnReady != nil {
		o.OnReady()
	}

	var m msg
	for {
		r, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	return nil
}

// SetFrame başka bir iş parçacığından çağrılabilir; değişiklik pencere iş parçacığında uygulanır.
func SetFrame(f Frame) {
	if a := current; a != nil && a.hwnd != 0 {
		a.frame.Store(&f)
		pPostMessage.Call(a.hwnd, wmFrame, 0, 0)
	}
}

func dpi(hwnd uintptr) int32 {
	if hwnd != 0 && pGetDpiForWindow.Find() == nil {
		if r, _, _ := pGetDpiForWindow.Call(hwnd); r != 0 {
			return int32(r)
		}
	}
	if pGetDpiForSystem.Find() == nil {
		if r, _, _ := pGetDpiForSystem.Call(); r != 0 {
			return int32(r)
		}
	}
	return 96
}

func (a *app) create() error {
	inst, _, _ := pGetModuleHandle.Call(0)
	metric := func(i uintptr) uintptr { r, _, _ := pGetSystemMetrics.Call(i); return r }
	icon := func(cx, cy uintptr) uintptr {
		r, _, _ := pLoadImage.Call(inst, 1, 1, metric(cx), metric(cy), 0)
		return r
	}
	cursor, _, _ := pLoadCursor.Call(0, 32512)
	class := wndClassEx{
		WndProc: syscall.NewCallback(wndProc), Instance: inst, Cursor: cursor,
		Icon: icon(11, 12), IconSm: icon(49, 50), ClassName: u16(a.o.Class),
	}
	class.Size = uint32(unsafe.Sizeof(class))
	if r, _, err := pRegisterClassEx.Call(uintptr(unsafe.Pointer(&class))); r == 0 {
		return fmt.Errorf("pencere sınıfı: %w", err)
	}

	// Çalışma alanına sığan, ekran ölçeğine uygun başlangıç boyutu
	scale := dpi(0)
	var work rect
	pSystemParameters.Call(0x0030, 0, uintptr(unsafe.Pointer(&work)), 0)
	w, h := 1340*scale/96, 860*scale/96
	if ww := work.Right - work.Left; ww > 0 && w > ww {
		w = ww
	}
	if wh := work.Bottom - work.Top; wh > 0 && h > wh {
		h = wh
	}
	x, y := work.Left+(work.Right-work.Left-w)/2, work.Top+(work.Bottom-work.Top-h)/2

	hwnd, _, err := pCreateWindowEx.Call(0, uintptr(unsafe.Pointer(u16(a.o.Class))), uintptr(unsafe.Pointer(u16(a.o.Title))),
		wsOverlappedWindow|wsClipChildren, uintptr(x), uintptr(y), uintptr(w), uintptr(h), 0, 0, inst, 0)
	if hwnd == 0 {
		return fmt.Errorf("pencere açılamadı: %w", err)
	}
	a.hwnd = hwnd
	a.applyFrame()

	show := uintptr(swShowNormal)
	if s := a.o.Saved; s != nil && s.R-s.L > 300 && s.B-s.T > 200 {
		p := placement{ShowCmd: 0, Normal: rect{s.L, s.T, s.R, s.B}}
		p.Length = uint32(unsafe.Sizeof(p))
		pSetWindowPlacement.Call(hwnd, uintptr(unsafe.Pointer(&p)))
		if s.Max {
			show = swShowMaximized
		}
	}
	pShowWindow.Call(hwnd, show)
	pUpdateWindow.Call(hwnd)
	pSetForeground.Call(hwnd)
	return nil
}

func (a *app) applyFrame() {
	f := *a.frame.Load()
	dark := int32(0)
	if f.Dark {
		dark = 1
	}
	set := func(attr uintptr, p unsafe.Pointer) {
		if pDwmSetAttribute.Find() == nil {
			pDwmSetAttribute.Call(a.hwnd, attr, uintptr(p), 4)
		}
	}
	set(19, unsafe.Pointer(&dark)) // eski Windows 10 sürümleri
	set(20, unsafe.Pointer(&dark))
	if f.Caption != "" { // Windows 11: başlık çubuğu yan menüyle aynı renk
		c, t := colorref(f.Caption, 0xFFFFFFFF), uint32(0x00FFFFFF)
		set(35, unsafe.Pointer(&c))
		set(36, unsafe.Pointer(&t))
	}
	back := colorref(f.Back, 0x00F7F3F1)
	if a.brush != 0 {
		pDeleteObject.Call(a.brush)
	}
	a.brush, _, _ = pCreateSolidBrush.Call(uintptr(back))
	if a.web != nil && a.web.GetController() != nil && a.web.HasCapability(edge.BackgroundColor) {
		a.web.SetBackgroundColour(uint8(back), uint8(back>>8), uint8(back>>16), 255)
	}
	pInvalidateRect.Call(a.hwnd, 0, 1)
}

func (a *app) state() (State, bool) {
	var p placement
	p.Length = uint32(unsafe.Sizeof(p))
	if r, _, _ := pGetWindowPlacement.Call(a.hwnd, uintptr(unsafe.Pointer(&p))); r == 0 {
		return State{}, false
	}
	n := p.Normal
	return State{L: n.Left, T: n.Top, R: n.Right, B: n.Bottom, Max: p.ShowCmd == swShowMaximized || (p.ShowCmd == swShowMinimized && p.Flags&2 != 0)}, true
}

func (a *app) finish() {
	if a.closed {
		return
	}
	a.closed = true
	if s, ok := a.state(); ok && a.o.OnClose != nil {
		a.o.OnClose(s)
	}
}

func (a *app) processFailed(_ *edge.ICoreWebView2, args *edge.ICoreWebView2ProcessFailedEventArgs) {
	kind, err := args.GetProcessFailedKind()
	log.Printf("WebView2 süreci durdu: tür %v (%v)", kind, err)
	if a.closed {
		return
	}
	if kind == edge.COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED {
		pPostMessage.Call(a.hwnd, wmClose, 0, 0) // ana bileşen kapandı: temiz çık, veriler zaten kayıtlı
		return
	}
	if kind == edge.COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
		a.web.Navigate(a.o.URL)
	}
}

func wndProc(hwnd, m, w, l uintptr) uintptr {
	a := current
	if a != nil && (a.hwnd == hwnd || a.hwnd == 0) {
		switch uint32(m) {
		case wmSize:
			if a.ready && w != 1 { // 1: simge durumuna küçültüldü
				a.web.Resize()
			}
			return 0
		case wmMove, wmMoving:
			if a.ready {
				a.web.NotifyParentWindowPositionChanged()
			}
		case wmSetFocus:
			if a.ready && !a.closed {
				a.web.Focus()
				return 0
			}
		case wmEraseBkgnd:
			if a.brush != 0 {
				var r rect
				pGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
				pFillRect.Call(w, uintptr(unsafe.Pointer(&r)), a.brush)
				return 1
			}
		case wmGetMinMaxInfo:
			d := dpi(hwnd)
			info := (*minMaxInfo)(ptr(l))
			info.MinTrack = point{860 * d / 96, 540 * d / 96}
			return 0
		case wmDpiChanged:
			r := (*rect)(ptr(l))
			pSetWindowPos.Call(hwnd, 0, uintptr(r.Left), uintptr(r.Top), uintptr(r.Right-r.Left), uintptr(r.Bottom-r.Top), 0x0004|0x0010)
			return 0
		case wmFrame:
			a.applyFrame()
			return 0
		case wmEndSession:
			if w != 0 {
				a.finish()
			}
			return 0
		case wmClose:
			if a.closed {
				return 0
			}
			a.finish()
			if !a.ready {
				pDestroyWindow.Call(hwnd)
				return 0
			}
			// Sayfa, yazılmakta olan notu kaydedebilsin diye pencere gizlenir ve kısa süre sonra kapanır.
			pShowWindow.Call(hwnd, swHide)
			a.web.Eval("dispatchEvent(new Event('kapaniyor'))")
			a.web.ShuttingDown()
			pSetTimer.Call(hwnd, 1, 250, 0)
			return 0
		case wmTimer:
			pDestroyWindow.Call(hwnd)
			return 0
		case wmDestroy:
			pPostQuitMessage.Call(0)
			return 0
		}
	}
	r, _, _ := pDefWindowProc.Call(hwnd, m, w, l)
	return r
}

// ptr Windows'un verdiği adresi işaretçiye çevirir (adres Go belleğine ait değildir).
func ptr(l uintptr) unsafe.Pointer { return *(*unsafe.Pointer)(unsafe.Pointer(&l)) }

// Single aynı veri klasörüyle ikinci bir kopyanın çalışmasını engeller.
func Single(name string) (first bool) {
	_, err := windows.CreateMutex(nil, false, u16(`Local\`+name))
	return !errors.Is(err, windows.ERROR_ALREADY_EXISTS)
}
