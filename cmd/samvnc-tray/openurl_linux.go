//go:build linux

package main

import (
	"os/exec"
)

// openURL opens u in the desktop's default browser.
func openURL(u string) error {
	// Prefer xdg-open; fall back to gio (GLib) when xdg-utils is not installed.
	if path, err := exec.LookPath("xdg-open"); err == nil {
		return exec.Command(path, u).Start()
	}
	if path, err := exec.LookPath("gio"); err == nil {
		return exec.Command(path, "open", u).Start()
	}
	return exec.Command("xdg-open", u).Start()
}
