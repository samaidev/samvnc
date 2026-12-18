//go:build darwin

package main

import "os/exec"

// openURL opens u in the default browser.
func openURL(u string) error {
	return exec.Command("open", u).Start()
}
