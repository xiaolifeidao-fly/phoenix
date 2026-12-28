package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// Barry PanelAdapter sends encoded forms with neither proxy nor relay fields.
func TestLegacyPanelDirectForward(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	const legacyConfig = `{
		"listen": "127.0.0.1:18080",
		"connect_timeout_seconds": 10,
		"request_timeout_seconds": 60,
		"max_request_bytes": 16777216,
		"max_response_bytes": 33554432
	}`
	if err := os.WriteFile(path, []byte(legacyConfig), 0600); err != nil {
		t.Fatal(err)
	}
	cfg, err := loadConfig(path)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ProxyPoolMaxEntries != 250 || cfg.MaxRequestBytes != 16<<20 || len(cfg.Relays) != 0 {
		t.Fatalf("old configuration changed: %+v", cfg)
	}
	gateway := testGateway(t, cfg)
	for _, action := range []string{"add", "status", "cancel", "balance"} {
		t.Run(action, func(t *testing.T) {
			const contentType = "application/x-www-form-urlencoded"
			form := "key=fixture&action=" + action + "&link=https%3A%2F%2Fexample.test%2Fa%3Fb%3Dc"
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				body, err := io.ReadAll(r.Body)
				if err != nil || string(body) != form || r.Header.Get("Content-Type") != contentType {
					t.Error("form payload or content type changed")
				}
				if r.Method != http.MethodPost || r.URL.Path != "/api/v2" || r.Header.Get(relayHopHeader) != "" {
					t.Error("expected a direct POST to the panel")
				}
				io.WriteString(w, `{"ok":true}`)
			}))
			defer upstream.Close()
			status, response := forward(t, gateway, map[string]any{
				"method": "POST", "url": upstream.URL + "/api/v2", "timeout_ms": 15000,
				"headers": map[string]string{"Content-Type": contentType}, "body": form,
			})
			if status != 200 || response.StatusCode != 200 || response.RequestID == "" ||
				response.BodyEncoding != "text" || response.Body != `{"ok":true}` {
				t.Fatalf("unexpected response: %d %+v", status, response)
			}
		})
	}
}
