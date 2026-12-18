//go:build !linux && !darwin && !windows

package main

import "errors"

func openURL(string) error {
	return errors.New("opening a browser is not supported on this platform")
}
