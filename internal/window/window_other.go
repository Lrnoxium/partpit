//go:build !windows

package window

import "errors"

type State struct {
	L, T, R, B int32
	Max        bool
}
type Frame struct {
	Dark    bool   `json:"dark"`
	Caption string `json:"caption"`
	Back    string `json:"back"`
}
type Options struct {
	Title, Class string
	CacheDir     string
	Frame        Frame
	Saved        *State
	OnReady      func()
	OnClose      func(State)
	URL          string
}

var ErrNoRuntime = errors.New("bu sistemde pencere yok")

func Run(Options) error    { return ErrNoRuntime }
func SetFrame(Frame)       {}
func Existing(string) bool { return false }
func Single(string) bool   { return true }
func Available() string    { return "" }
