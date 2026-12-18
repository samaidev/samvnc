//go:build windows

package main

import (
	"os/exec"
)

// openURL opens u in the default browser. rundll32 with
// FileProtocolHandler launches the URL through ShellExecute without opening
// a console window; runHidden adds CREATE_NO_WINDOW as extra insurance.
func openURL(u string) error {
	cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", u)
	if err := runHidden(cmd); err != nil {
		return exec.Command("cmd", "/c", "start", "", u).Start()
	}
	return nil
}
