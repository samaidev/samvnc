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

// acquireSingleInstance creates the session-wide named mutex
// Local\SamVNCTraySingleInstance. It returns false when the mutex already
// exists (another tray runs in this session), so a second launch exits
// before it can kill the first instance's tunnel client or add an icon.
func acquireSingleInstance() bool {
	name, _ := syscall.UTF16PtrFromString(`Local\SamVNCTraySingleInstance`)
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
