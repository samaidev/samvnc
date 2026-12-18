package server

import (
	"encoding/json"
	"net/http"

	"github.com/samaidev/samvnc/internal/rdpproxy"
	"github.com/samaidev/samvnc/internal/rdpstore"
	"github.com/samaidev/samvnc/internal/settings"
)

// apiRDPComputers handles /api/rdp/computers (GET list, POST upsert,
// DELETE ?id=...). The token gate in handleAPI already passed.
func (s *Server) apiRDPComputers(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		items := s.rdpStore.List()
		if items == nil {
			items = []rdpstore.Computer{}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"computers": items})

	case http.MethodPost, http.MethodPut:
		var c rdpstore.Computer
		if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
			http.Error(w, `{"error":"invalid json"}`, http.StatusBadRequest)
			return
		}
		saved, err := s.rdpStore.Upsert(c)
		if err != nil {
			http.Error(w, jsonError(err.Error()), http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(saved)

	case http.MethodDelete:
		id := r.URL.Query().Get("id")
		if id == "" {
			var body struct {
				ID string `json:"id"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			id = body.ID
		}
		if id == "" {
			http.Error(w, `{"error":"id is required"}`, http.StatusBadRequest)
			return
		}
		if err := s.rdpStore.Delete(id); err != nil {
			http.Error(w, jsonError(err.Error()), http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})

	default:
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
	}
}

// apiRDPConfig exposes the UI language preference from the tray settings
// (~/.samvnc/settings.json: "" = auto, "en", "zh") so the RDP page follows
// the same language system as the tray menu and settings dialog. Read on
// every request, so a change in the tray settings takes effect on reload.
func (s *Server) apiRDPConfig(w http.ResponseWriter, r *http.Request) {
	lang := ""
	if st, err := settings.Load(); err == nil && st != nil {
		lang = st.Language
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"language": lang})
}

// handleRDPProxy upgrades /rdp/ws to the RDCleanPath WebSocket proxy.
func (s *Server) handleRDPProxy(w http.ResponseWriter, r *http.Request) {
	rdpproxy.Handle(w, r, s.cfg.AuthToken, s.logf)
}

func jsonError(msg string) string {
	b, _ := json.Marshal(map[string]string{"error": msg})
	return string(b)
}
