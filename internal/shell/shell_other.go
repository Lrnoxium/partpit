//go:build !windows

package shell

import (
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
)

// Geliştirme ve deneme için: gerçek işletim sistemi çağrıları yerine günlüğe yazar.
type Shell struct{}

func (Shell) Open(path string) error   { log.Println("SHELL open", path); return nil }
func (Shell) Reveal(path string) error { log.Println("SHELL reveal", path); return nil }
func (Shell) OpenURL(url string) error { log.Println("SHELL url", url); return nil }
func (Shell) Trash(path string) error  { log.Println("SHELL trash", path); return errors.New("yok") }
func Alert(title, text string)         { fmt.Fprintln(os.Stderr, title+": "+text) }
func AppWindow(url, _ string) error    { fmt.Println(url); return nil }
func DefaultDataDir() (string, error)  { return filepath.Join(os.TempDir(), "partpit-veri"), nil }
func Language() string                 { return "tr" }
func CacheDir(name string) string      { return filepath.Join(os.TempDir(), "partpit-pencere", name) }
