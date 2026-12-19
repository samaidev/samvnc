//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

var (
	singleKernel32    = syscall.NewLazyDLL("kernel32.dll")
	procCreateMutexW  = singleKernel32.NewProc("CreateMutexW")
	singleMutexHandle uintptr
)

// acquireSingleInstance creates the machine-wide named mutex
// Global\SamVNCTraySingleInstance. It returns false when the mutex already
// exists (another tray runs, in any session), so a second launch exits
// before it can kill the first instance's tunnel client or add an icon.
func acquireSingleInstance() bool {
	name, _ := syscall.UTF16PtrFromString(`Global\SamVNCTraySingleInstance`)
	h, _, lastErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(name)))
	if h == 0 {
		// Cannot check: do not block startup.
		return true
	}
	if lastErr == syscall.Errno(183) { // ERROR_ALREADY_EXISTS
		return false
	}
	singleMutexHandle = h
	return true
}
