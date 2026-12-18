//go:build !windows

package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// copyToClipboard copies text to the system clipboard on macOS/Linux:
// pbcopy on darwin; wl-copy (Wayland), xclip, xsel on Linux — tried in
// order, and a tool that exists but fails (e.g. xclip with no X display
// on Wayland) falls through to the next candidate instead of aborting.
//
// Final fallback on Linux: python3 + PyGObject (GTK), which talks to the
// desktop clipboard directly. It matters on stock GNOME Wayland machines
// that ship NEITHER wl-clipboard NOR xclip (verified on a real Ubuntu
// GNOME box where Copy Address failed with "no clipboard tool
// available") — python3-gi is part of every GNOME desktop, so it is the
// most universal last resort.
//
// Note: wl-copy self-daemonizes (its parent exits after the fork, the
// child keeps serving the selection), and xclip backgrounds itself the
// same way by default, so a plain cmd.Run() returns promptly for both.
func copyToClipboard(text string) error {
	candidates := []string{"wl-copy", "xclip", "xsel"}
	if runtime.GOOS == "darwin" {
		candidates = []string{"pbcopy", "xclip", "xsel"}
	}
	var lastErr error
	for _, tool := range candidates {
		if _, err := exec.LookPath(tool); err != nil {
			continue
		}
		cmd := exec.Command(tool)
		cmd.Stdin = strings.NewReader(text)
		switch tool {
		case "xclip":
			cmd.Args = append(cmd.Args, "-selection", "clipboard")
		case "xsel":
			cmd.Args = append(cmd.Args, "--clipboard", "--input")
		}
		if err := cmd.Run(); err == nil {
			return nil
		} else {
			lastErr = err
		}
	}
	if runtime.GOOS != "darwin" {
		if err := clipboardViaPythonGTK(text); err == nil {
			return nil
		}
	}
	if lastErr != nil {
		return errors.New("clipboard tools failed: " + lastErr.Error())
	}
	return errors.New("no clipboard tool available")
}

// clipboardViaPythonGTK sets the clipboard through python3 + PyGObject
// (GTK 3). Works on both X11 and Wayland GNOME sessions. The script is
// inline so no helper file has to be shipped.
//
// The helper MUST stay alive after setting the text: X11 and Wayland
// selections are served by the owning process, and Wayland only lets a
// focused client claim the clipboard. The earlier version set the text
// and exited immediately, so the clipboard was empty right after Copy
// Address (verified on Ubuntu GNOME Wayland where wl-copy/xclip/xsel are
// not installed). It now shows a 1px undecorated window to take focus,
// stores the text, hides the window and idles in Gtk.main() until the
// next copy kills it (PID file) or one hour passes.
func clipboardViaPythonGTK(text string) error {
	python, err := exec.LookPath("python3")
	if err != nil {
		return err
	}
	script := `
import sys, gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk, Gdk, GLib
w = Gtk.Window()
w.set_decorated(False)
w.set_default_size(1, 1)
w.move(0, 0)
w.show_all()
w.present()
cb = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
def store():
    cb.set_text(sys.argv[1], -1)
    w.hide()
    print("CLIP_OK", flush=True)
    return False
GLib.timeout_add(300, store)
GLib.timeout_add_seconds(3600, lambda: Gtk.main_quit() and False)
Gtk.main()
`

	// Replace the helper from a previous copy (it still owns the old text).
	pidFile := filepath.Join(os.TempDir(), fmt.Sprintf("samvnc-clipboard-%d.pid", os.Getuid()))
	if b, err := os.ReadFile(pidFile); err == nil {
		if old, err := strconv.Atoi(strings.TrimSpace(string(b))); err == nil && old > 1 {
			_ = syscall.Kill(old, syscall.SIGTERM)
		}
	}

	cmd := exec.Command(python, "-c", script, text)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	_ = os.WriteFile(pidFile, []byte(strconv.Itoa(cmd.Process.Pid)), 0600)

	// Read the CLIP_OK line, then reap the helper only when it exits later.
	lines := make(chan string, 1)
	go func() {
		line, _ := bufio.NewReader(stdout).ReadString('\n')
		lines <- line
		_ = cmd.Wait()
	}()

	select {
	case line := <-lines:
		if !strings.Contains(line, "CLIP_OK") {
			return fmt.Errorf("clipboard helper exited without confirmation")
		}
		return nil
	case <-time.After(2 * time.Second):
		// Helper still starting; it must at least be alive.
		if err := cmd.Process.Signal(syscall.Signal(0)); err != nil {
			return err
		}
		return nil
	}
}
