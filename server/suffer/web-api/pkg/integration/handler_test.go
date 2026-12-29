package integration

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/spf13/viper"
)

func TestBladeUpstreamRequestURI(t *testing.T) {
	for _, fixture := range []struct {
		name, basePath, source, wantURI string
	}{
		{"dy_origin", "", "/integration/dy-debug/user/info?value=a%2Fb&value=c+d", "/blade-dy/douyin/user/info?value=a%2Fb&value=c+d"},
		{"dy_origin_slash", "/", "/integration/dy-ip/overview?date=2026-12-03", "/blade-dy/internal/integration/dy-ip/overview?date=2026-12-03"},
		{"dy_prefix", "/blade-dy", "/integration/dy-device/inventory?status=ready", "/blade-dy/internal/integration/dy-device/inventory?status=ready"},
		{"dy_prefix_slash", "/blade-dy/", "/integration/dy-device/register/progress?progress_id=fixture", "/blade-dy/internal/integration/dy-device/register/progress?progress_id=fixture"},
		{"dy_base_path", "/gateway", "/integration/dy-debug/user/convert", "/gateway/blade-dy/douyin/user/convert"},
		{"dy_favorites", "/blade-dy/", "/integration/dy-debug/favorites/list", "/blade-dy/douyin/favorites/list"},
		{"dy_base_path_prefix", "/gateway/blade-dy/", "/integration/dy-debug/following/list", "/gateway/blade-dy/douyin/following/list"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			viper.Reset()
			t.Cleanup(viper.Reset)
			var receivedURI string
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				receivedURI = r.RequestURI
				fmt.Fprint(w, `{"code":0,"data":{"ok":true}}`)
			}))
			defer upstream.Close()
			t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL+fixture.basePath)
			t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
			engine := gin.New()
			Handler{}.RegisterHandler(engine.Group(""))
			method := http.MethodGet
			if strings.Contains(fixture.source, "/dy-debug/") {
				method = http.MethodPost
			}
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, httptest.NewRequest(method, fixture.source, nil))
			if receivedURI != fixture.wantURI || !strings.Contains(rec.Body.String(), `"success":true`) {
				t.Fatalf("RequestURI = %q, want %q; response = %s", receivedURI, fixture.wantURI, rec.Body)
			}
		})
	}
}

func TestDYVideoDebug(t *testing.T) {
	const traceID = "video-debug-trace-123456"
	for _, fixture := range []struct{ name, request, upstream, query, target string }{
		{"success", `{"aweme_id":"7480000000000000001"}`, `{"code":0,"data":{"dataStatus":"SUCCESS","businessId":"7480000000000000001","nowNum":9007199254740993}}`, "", "/blade-dy/douyin/video"},
		{"video_url", `{"aweme_id":"https://www.douyin.com/video/7480000000000000001"}`, `{"code":0,"data":{"dataStatus":"DELETE"}}`, "", "/blade-dy/douyin/video"},
		{"secret", `{"aweme_id":"7480000000000000001"}`, `{"code":0,"data":{"dataStatus":"SECRET"}}`, "", "/blade-dy/douyin/video"},
		{"upstream_error", `{"aweme_id":"7480000000000000001"}`, `{"code":1,"error":"upstream_unavailable"}`, "", "/blade-dy/douyin/video"},
		{"api_only", `{"videoId":"7480000000000000001"}`, `{"code":0,"data":{"degrade":true,"nowNum":9007199254740993}}`, "?mode=api&token=private", "/blade-dy/dy/video/getByApi"},
		{"web_first", `{"videoId":"7480000000000000001"}`, `{"code":0,"data":{"degrade":false}}`, "?mode=web", "/blade-dy/dy/video/get"},
		{"web_default", `{"videoId":"7480000000000000001"}`, `{"code":0,"data":{"degrade":false}}`, "?mode=web&degrade=false", "/blade-dy/dy/video/get?degrade=false"},
		{"web_degrade", `{"videoId":"7480000000000000001"}`, `{"code":0,"data":{"degrade":true}}`, "?mode=web&degrade=true&token=private", "/blade-dy/dy/video/get?degrade=true"},
		{"video_convert", `{"businessKey":"复制 https://v.douyin.com/fixture/ 分享"}`, `{"code":0,"data":{"dataStatus":"SUCCESS","convertValue":"7685979126851757241","property":{"type":"video","url":"https://www.douyin.com/video/7685979126851757241"}},"error":null}`, "?mode=convert&token=private", "/blade-dy/dy/video/convert"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			viper.Reset()
			t.Cleanup(viper.Reset)
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				body, err := io.ReadAll(r.Body)
				if err != nil || string(body) != fixture.request {
					t.Error("video request body changed")
				}
				if r.Method != http.MethodPost || r.URL.RequestURI() != fixture.target {
					t.Errorf("unexpected video route: %s %s", r.Method, r.URL.Path)
				}
				if r.Header.Get("Cookie") != "" || r.Header.Get("token") != "" || r.Header.Get("X-Blade-Token") != "" {
					t.Error("browser credentials forwarded to anonymous video service")
				}
				if r.Header.Get(dyTraceHeader) != traceID {
					t.Error("video trace ID missing upstream")
				}
				fmt.Fprint(w, fixture.upstream)
			}))
			defer upstream.Close()
			t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL)
			t.Setenv("BLADE_DY_DIAGNOSTICS", "false")
			engine := gin.New()
			Handler{}.RegisterHandler(engine.Group(""))
			req := httptest.NewRequest(http.MethodPost, "/integration/dy-debug/video"+fixture.query, strings.NewReader(fixture.request))
			req.Header.Set("Cookie", "session=browser-only")
			req.Header.Set("token", "browser-only")
			req.Header.Set(dyTraceHeader, traceID)
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, req)
			var result struct {
				Success bool   `json:"success"`
				Data    string `json:"data"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil || rec.Code != http.StatusOK || !result.Success {
				t.Fatalf("unexpected video debug response status=%d body=%s", rec.Code, rec.Body)
			}
			// Decode neither IDs nor counters into float64: the viewer must preserve their exact text.
			var compact bytes.Buffer
			if err := json.Compact(&compact, []byte(result.Data)); err != nil {
				t.Fatal("video debug response is not JSON")
			}
			if compact.String() != fixture.upstream {
				t.Errorf("video envelope changed: %s", result.Data)
			}
			if rec.Header().Get(dyTraceHeader) != traceID {
				t.Error("video trace ID missing from debug response")
			}
		})
	}
}

func TestDYManagementRoutes(t *testing.T) {
	viper.Reset()
	t.Cleanup(viper.Reset)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Blade-Token") != "service-token" || r.Header.Get("Cookie") != "" || r.Header.Get("token") != "" {
			t.Error("expected only the configured internal token")
		}
		if r.URL.Path == "/blade-dy"+dyCleanupPath && r.Header.Get("X-Registration-Owner") != "55" {
			t.Error("cleanup owner must come from the authenticated user")
		}
		if r.URL.Path == "/blade-dy/internal/integration/dy-device/inventory/delete" {
			w.WriteHeader(http.StatusConflict)
			fmt.Fprint(w, `{"code":1,"error":"device_has_sessions"}`)
			return
		}
		fmt.Fprintf(w, `{"code":0,"data":%q}`, r.Method+" "+r.RequestURI)
	}))
	defer upstream.Close()
	t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL)
	t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "service-token")
	router := dyBatchTestRouter(55)
	for _, route := range []string{
		"GET dy-ip/overview?date=2026-12-03", "GET dy-ip/video-failures", "GET dy-ip/proxies", "GET dy-ip/instances",
		"POST dy-ip/instances/save", "POST dy-ip/instances/save?action=set_grouping", "POST dy-ip/instances/delete", "POST dy-ip/instances/resume",
		"GET dy-device/overview", "GET dy-device/records?kind=session&page=2&size=20",
		"GET dy-device/dead?kind=webdev", "GET dy-device/inventory?source=dy_session&limit=20&offset=40",
		"POST dy-device/inventory/delete", "POST dy-device/inventory/cleanup", "GET dy-device/inventory/cleanup",
	} {
		method, path, _ := strings.Cut(route, " ")
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/integration/"+path, strings.NewReader("{}"))
		req.Header.Set("X-Registration-Owner", "999")
		req.Header.Set("token", "manager-only")
		req.Header.Set("Cookie", "session=manager-only")
		req.Header.Set("X-Blade-Token", "ignore-me")
		router.ServeHTTP(rec, req)
		var result struct {
			Data  string
			Error string
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if path == "dy-device/inventory/delete" {
			if !strings.Contains(result.Error, "仍有关联会话") {
				t.Errorf("expected delete conflict, got %s", rec.Body)
			}
		} else if result.Data != method+" /blade-dy/internal/integration/"+path {
			t.Errorf("%s: unexpected upstream request: %s", route, rec.Body)
		}
	}
}

func TestDYVideoFailureResponse(t *testing.T) {
	const id = "0123456789abcdef0123456789abcdef"
	const path = "/integration/dy-ip/video-failures?id=" + id
	const body = "  {\n  \"aweme_detail\": null, \"log_id\": 9007199254740993123, \"extra\": \"原文<&>\"\n}\n"
	logs := dyTestSetup(t, "true")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.RequestURI != "/blade-dy/internal"+path {
			t.Errorf("unexpected video failure request: %s %s", r.Method, r.RequestURI)
		}
		if r.Header.Get("X-Blade-Token") != "service-token" || r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Error("expected only the configured service credential")
		}
		fmt.Fprintf(w, `{"code":0,"data":{"id":%q,"response":%q}}`, id, body)
	}))
	defer upstream.Close()
	t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL)
	t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "service-token")
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, path+"&token=browser-token", nil)
	req.Header.Set("X-Blade-Token", "forged-token")
	req.Header.Set("Authorization", "Bearer browser-token")
	req.Header.Set("Cookie", "session=private")
	dyBatchTestRouter(55).ServeHTTP(rec, req)
	var result struct {
		Success bool
		Data    struct{ ID, Response string }
	}
	if json.Unmarshal(rec.Body.Bytes(), &result) != nil || !result.Success || result.Data.ID != id || result.Data.Response != body {
		t.Fatal("video failure response text or record ID changed")
	}
	if rec.Header().Get("Cache-Control") != "no-store" || strings.Contains(logs.String(), "9007199254740993123") {
		t.Fatal("video failure details should not be cached or logged")
	}
}

func TestDYFavoritesDebug(t *testing.T) {
	viper.Reset()
	t.Cleanup(viper.Reset)
	const body = `{"uid":"9007199254740993","sec_uid":"SEC","max_cursor":"9007199254740993"}`
	const traceID = "favorites-debug-trace-123456"
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got, err := io.ReadAll(r.Body)
		if err != nil || string(got) != body || r.URL.RequestURI() != "/blade-dy/douyin/favorites/list" || r.Method != "POST" || r.Header.Get(dyTraceHeader) != traceID {
			t.Error("favorites request changed or missing trace")
		}
		fmt.Fprint(w, `{"code":0,"data":{"nextIndex":9007199254740995},"error":null}`)
	}))
	defer upstream.Close()
	t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL)
	engine := gin.New()
	Handler{}.RegisterHandler(engine.Group(""))
	req := httptest.NewRequest("POST", "/integration/dy-debug/favorites/list?token=private", strings.NewReader(body))
	req.Header.Set(dyTraceHeader, traceID)
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	var out struct {
		Success bool
		Data    string
	}
	if json.Unmarshal(rec.Body.Bytes(), &out) != nil || !out.Success || !strings.Contains(out.Data, "9007199254740995") || rec.Header().Get(dyTraceHeader) != traceID {
		t.Fatalf("lost debug cursor or trace: %s", rec.Body)
	}
}
