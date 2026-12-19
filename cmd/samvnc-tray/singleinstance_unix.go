//go:build linux || darwin

package main

import (
	"os"
	"path/filepath"
	"syscall"
)

// singleInstanceLock is the held flock file; it stays open for the whole
// process lifetime so the kernel releases the lock when the tray exits.
var singleInstanceLock *os.File

// acquireSingleInstance takes an exclusive, non-blocking flock on
// ~/.samvnc/tray.lock. It returns false when another tray process already
// holds it, so a second launch exits quietly instead of adding a second
// tray icon and fighting over the server port and tunnel.
func acquireSingleInstance() bool {
	home, err := os.UserHomeDir()
	if err != nil {
		return true
	}
	dir := filepath.Join(home, ".samvnc")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return true
	}
	f, err := os.OpenFile(filepath.Join(dir, "tray.lock"), os.O_CREATE|os.O_RDWR, 0644)
	if err != nil {
		return true
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		f.Close()
		return false
	}
	singleInstanceLock = f
	return true
}
