// Package shell Windows'a ait küçük işleri yapar: dosya açma, klasörde gösterme, çöp kutusu, uyarı kutusu.
package shell

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"

	"github.com/Lrnoxium/partpit/dil"
	"golang.org/x/sys/windows"
)

type Shell struct{}

var (
	shell32          = windows.NewLazySystemDLL("shell32.dll")
	shFileOperation  = shell32.NewProc("SHFileOperationW")
	errNoAssociation = syscall.Errno(31) // SE_ERR_NOASSOC
)

// withCOM kabuk çağrılarını COM'u hazır bir iş parçacığında çalıştırır.
func withCOM(fn func() error) error {
	ch := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED|windows.COINIT_DISABLE_OLE1DDE); err == nil {
			defer windows.CoUninitialize()
		}
		ch <- fn()
	}()
	return <-ch
}

func execute(verb, target string) error {
	v, _ := windows.UTF16PtrFromString(verb)
	t, err := windows.UTF16PtrFromString(target)
	if err != nil {
		return err
	}
	var dir *uint16
	if filepath.IsAbs(target) {
		dir, _ = windows.UTF16PtrFromString(filepath.Dir(target))
	}
	return windows.ShellExecute(0, v, t, nil, dir, windows.SW_SHOWNORMAL)
}

// Open dosyayı ya da klasörü varsayılan programla açar; program seçilmemişse "Birlikte aç" penceresini getirir.
func (Shell) Open(path string) error {
	return withCOM(func() error {
		err := execute("open", path)
		if errors.Is(err, errNoAssociation) || errors.Is(err, windows.ERROR_NO_ASSOCIATION) {
			err = execute("openas", path)
		}
		if err != nil && !errors.Is(err, windows.ERROR_CANCELLED) {
			return fmt.Errorf(dil.T("dosya açılamadı (%v)"), err)
		}
		return nil
	})
}

func (Shell) OpenURL(url string) error {
	return withCOM(func() error { return execute("open", url) })
}

func (Shell) Reveal(path string) error {
	explorer := filepath.Join(os.Getenv("SystemRoot"), "explorer.exe")
	cmd := exec.Command(explorer)
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `"` + explorer + `" /select,"` + path + `"`}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf(dil.T("klasör açılamadı: %w"), err)
	}
	go cmd.Wait()
	return nil
}

type shFileOpStruct struct {
	hwnd          uintptr
	wFunc         uint32
	from, to      *uint16
	flags         uint16
	aborted       int32
	nameMappings  uintptr
	progressTitle *uint16
}

// Trash dosyayı Geri Dönüşüm Kutusu'na gönderir.
func (Shell) Trash(path string) error {
	from, err := windows.UTF16FromString(path)
	if err != nil {
		return err
	}
	from = append(from, 0) // çift sıfırla biten liste
	const foDelete, silent, noConfirm, allowUndo, noErrorUI = 3, 0x4, 0x10, 0x40, 0x400
	return withCOM(func() error {
		op := shFileOpStruct{wFunc: foDelete, from: &from[0], flags: silent | noConfirm | allowUndo | noErrorUI}
		r, _, _ := shFileOperation.Call(uintptr(unsafe.Pointer(&op)))
		runtime.KeepAlive(from)
		if r != 0 || op.aborted != 0 {
			return fmt.Errorf(dil.T("çöp kutusuna taşınamadı (%#x)"), r)
		}
		return nil
	})
}

// Language Windows'un görüntü dilini verir: Türkçe değilse uygulama İngilizce açılır.
func Language() string {
	l, err := windows.GetUserPreferredUILanguages(windows.MUI_LANGUAGE_NAME)
	if err != nil || len(l) == 0 || strings.HasPrefix(strings.ToLower(l[0]), "tr") {
		return "tr"
	}
	return "en"
}

// Alert uygulama penceresi açılamadığında basit bir ileti kutusu gösterir.
func Alert(title, text string) {
	t, _ := windows.UTF16PtrFromString(title)
	x, _ := windows.UTF16PtrFromString(text)
	windows.MessageBox(0, x, t, windows.MB_OK|windows.MB_ICONWARNING|windows.MB_SETFOREGROUND)
}

// AppWindow WebView2 kullanılamadığında adresi Edge'in uygulama penceresinde, o da yoksa varsayılan tarayıcıda açar.
func AppWindow(url, profileDir string) error {
	for _, base := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")} {
		if base == "" {
			continue
		}
		p := filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe")
		if _, err := os.Stat(p); err != nil {
			continue
		}
		cmd := exec.Command(p, "--app="+url, "--user-data-dir="+profileDir, "--window-size=1320,860", "--no-first-run", "--no-default-browser-check")
		if err := cmd.Start(); err == nil {
			go cmd.Wait()
			return nil
		}
	}
	return Shell{}.OpenURL(url)
}

// DefaultDataDir veriler için kullanıcının yerel uygulama klasörünü seçer.
func DefaultDataDir() (string, error) {
	base, err := windows.KnownFolderPath(windows.FOLDERID_LocalAppData, 0)
	if err != nil || base == "" {
		base = os.Getenv("LocalAppData")
	}
	if base == "" {
		return "", errors.New(dil.T("kullanıcı klasörü bulunamadı"))
	}
	return filepath.Join(base, "Atolyem"), nil
}

// CacheDir tarayıcı bileşeninin geçici dosyaları içindir; yedeğe girmez.
func CacheDir(name string) string {
	base, err := windows.KnownFolderPath(windows.FOLDERID_LocalAppData, 0)
	if err != nil || base == "" {
		base = os.TempDir()
	}
	return filepath.Join(base, "Atolyem Pencere", name)
}
