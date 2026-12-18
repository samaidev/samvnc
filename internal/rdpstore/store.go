// Package rdpstore persists the RDP computer list for the SamVNC RDP page.
//
// The list lives in <data-dir>/rdp.json (mode 0600 because it may contain
// saved passwords). The API always exposes the full record to the
// authenticated server; passwords are only persisted when the user enabled
// "save password" for that computer.
package rdpstore

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Options are the RDP redirection / sharing preferences of one computer.
type Options struct {
	Clipboard bool `json:"clipboard"`
	Audio     bool `json:"audio"`
	Camera    bool `json:"camera"`
	Printer   bool `json:"printer"`
	USB       bool `json:"usb"`
}

// DefaultOptions matches the defaults in the add-computer dialog: everything
// shared unless the user unchecks it.
func DefaultOptions() Options {
	return Options{Clipboard: true, Audio: true, Camera: true, Printer: true, USB: true}
}

// Computer is one saved RDP target.
type Computer struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Host         string  `json:"host"`
	Port         int     `json:"port"`
	Username     string  `json:"username"`
	Password     string  `json:"password,omitempty"`
	SavePassword bool    `json:"save_password"`
	Options      Options `json:"options"`
	CreatedAt    string  `json:"created_at,omitempty"`
	UpdatedAt    string  `json:"updated_at,omitempty"`
}

// Store is a concurrency-safe JSON-backed list of computers.
type Store struct {
	mu    sync.Mutex
	path  string
	items []Computer
}

type fileFormat struct {
	Computers []Computer `json:"computers"`
}

// New creates a store backed by path and loads any existing data.
func New(path string) *Store {
	s := &Store{path: path}
	s.load()
	return s
}

func (s *Store) load() {
	data, err := os.ReadFile(s.path)
	if err != nil {
		return
	}
	var f fileFormat
	if err := json.Unmarshal(data, &f); err != nil {
		return
	}
	s.items = f.Computers
}

func (s *Store) saveLocked() error {
	if s.path == "" {
		return errors.New("rdpstore: no path configured")
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(fileFormat{Computers: s.items}, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// List returns a copy of all saved computers, sorted by name.
func (s *Store) List() []Computer {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Computer, len(s.items))
	copy(out, s.items)
	sort.SliceStable(out, func(i, j int) bool {
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out
}

// Upsert creates or updates a computer. Empty ID means create.
func (s *Store) Upsert(c Computer) (Computer, error) {
	c.Host = strings.TrimSpace(c.Host)
	c.Name = strings.TrimSpace(c.Name)
	c.Username = strings.TrimSpace(c.Username)
	if c.Host == "" {
		return Computer{}, errors.New("address is required")
	}
	if c.Port == 0 {
		c.Port = 3389
	}
	if c.Port < 1 || c.Port > 65535 {
		return Computer{}, fmt.Errorf("invalid port %d", c.Port)
	}
	if c.Name == "" {
		if c.Port == 3389 {
			c.Name = c.Host
		} else {
			c.Name = fmt.Sprintf("%s:%d", c.Host, c.Port)
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().Format(time.RFC3339)
	idx := -1
	for i := range s.items {
		if s.items[i].ID == c.ID && c.ID != "" {
			idx = i
			break
		}
	}
	if idx >= 0 {
		c.ID = s.items[idx].ID
		c.CreatedAt = s.items[idx].CreatedAt
		// Keep the stored password when the edit form did not submit one.
		if c.SavePassword && c.Password == "" {
			c.Password = s.items[idx].Password
		}
		c.UpdatedAt = now
	} else {
		if c.ID == "" {
			c.ID = newID()
		}
		c.CreatedAt = now
		c.UpdatedAt = now
	}
	if !c.SavePassword {
		c.Password = ""
	}

	if idx >= 0 {
		s.items[idx] = c
	} else {
		s.items = append(s.items, c)
	}
	if err := s.saveLocked(); err != nil {
		// Roll back the in-memory change so memory and disk stay consistent.
		if idx >= 0 {
			// Re-load previous state lazily: simplest is to remove the change.
			s.load()
		} else {
			s.items = s.items[:len(s.items)-1]
		}
		return Computer{}, err
	}
	return c, nil
}

// Delete removes a computer by ID.
func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id == "" {
		return errors.New("id is required")
	}
	idx := -1
	for i := range s.items {
		if s.items[i].ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return errors.New("computer not found")
	}
	s.items = append(s.items[:idx], s.items[idx+1:]...)
	return s.saveLocked()
}

func newID() string {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("c%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}
