package integration

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/spf13/viper"
)

func TestDYRegistrationProgressForwarding(t *testing.T) {
	const progressID = "10f7e97c-6300-47ad-916d-a11d556988ab"
	for _, fixture := range []struct {
		name   string
		status int
		body   string
		want   string
	}{
		{"not_started", 200, `{"code":0,"data":null}`, `"data":null`},
		{"running", 200, `{"code":0,"data":{"progress_id":"` + progressID + `","status":"running","stage":"retry","step":1,"total_steps":7,"attempt":2,"max_attempts":6,"elapsed_ms":1200}}`, `"stage":"retry"`},
		{"succeeded", 200, `{"code":0,"data":{"progress_id":"` + progressID + `","status":"succeeded","device_id":"dy-123"}}`, `"device_id":"dy-123"`},
		{"query_business_failure", 200, `{"code":1,"error":"device_registration_failed","reason":"inventory_write_failed"}`, "设备注册进度暂不可用"},
		{"query_failure", 502, `{"code":1,"error":"device_registration_failed","reason":"inventory_write_failed"}`, "blade-dy 返回 HTTP 502"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			dy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodGet || r.RequestURI != "/blade-dy/internal/integration/dy-device/register/progress?progress_id="+progressID {
					t.Errorf("unexpected forwarded request: %s %s", r.Method, r.URL)
				}
				if r.Header.Get("X-Blade-Token") != "dy-token" || r.Header.Get("Cookie") != "" {
					t.Error("unexpected forwarded credentials")
				}
				w.WriteHeader(fixture.status)
				fmt.Fprint(w, fixture.body)
			}))
			defer dy.Close()
			viper.Reset()
			t.Cleanup(viper.Reset)
			t.Setenv("BLADE_DY_INTERNAL_URL", dy.URL)
			t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
			engine := gin.New()
			authCalls := 0
			group := engine.Group("", func(c *gin.Context) { authCalls++; c.Next() })
			Handler{}.RegisterHandler(group)
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodGet, "/integration/dy-device/register/progress?progress_id="+progressID, nil)
			req.Header.Set("Cookie", "browser-session")
			engine.ServeHTTP(rec, req)
			if rec.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("progress must not be cached")
			}
			if authCalls != 1 || !strings.Contains(rec.Body.String(), fixture.want) || strings.Contains(rec.Body.String(), "写入库存时报错") || strings.Contains(rec.Body.String(), "device_registration_failed") {
				t.Fatalf("unexpected result: %s", rec.Body)
			}
		})
	}
}

func TestDYRegistrationForwardsProgressID(t *testing.T) {
	const payload = `{"name":"test","progress_id":"10f7e97c-6300-47ad-916d-a11d556988ab"}`
	dy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var got, want map[string]any
		json.Unmarshal(raw, &got)
		json.Unmarshal([]byte(payload), &want)
		if got["progress_id"] != want["progress_id"] {
			t.Errorf("progress ID lost: %s", raw)
		}
		fmt.Fprint(w, `{"code":0,"data":{"id":"dy-123"}}`)
	}))
	defer dy.Close()
	viper.Reset()
	t.Cleanup(viper.Reset)
	t.Setenv("BLADE_DY_INTERNAL_URL", dy.URL)
	t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
	engine := gin.New()
	Handler{}.RegisterHandler(engine.Group(""))
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/integration/dy-device/register", strings.NewReader(payload)))
	if !strings.Contains(rec.Body.String(), `"id":"dy-123"`) {
		t.Fatalf("unexpected result: %s", rec.Body)
	}
}

func TestDYRegistrationTimeoutAndErrors(t *testing.T) {
	for _, fixture := range []struct{ body, want string }{
		{`{"code":1,"error":"device_registration_failed"}`, "device_registration_failed"},
		{`{"code":1,"error":"device_registration_failed","reason":"inventory_write_failed"}`, "写入库存时报错"},
		{`{"code":1,"error":"device_registration_failed","reason":"dependency_unavailable"}`, "服务连接不可用"},
		{`{"code":1,"error":"device_registration_failed","reason":"private-cookie-value"}`, "device_registration_failed"},
		{`{"code":1,"error":"invalid_registration_request"}`, "设备生成参数无效"},
		{`{"code":1,"error":"invalid_request"}`, "invalid_request"},
		{`{"code":1,"error":"private-cookie-value"}`, "blade-dy 返回 HTTP 502"},
	} {
		t.Run(fixture.want, func(t *testing.T) {
			dy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("X-Blade-Token") != "dy-token" {
					t.Error("missing DY token")
				}
				w.WriteHeader(http.StatusBadGateway)
				fmt.Fprint(w, fixture.body)
			}))
			defer dy.Close()
			viper.Reset()
			t.Cleanup(viper.Reset)
			t.Setenv("BLADE_DY_INTERNAL_URL", dy.URL)
			t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
			original := bladeClient
			short := *original
			short.Timeout = time.Nanosecond
			bladeClient = &short
			t.Cleanup(func() { bladeClient = original })
			engine := gin.New()
			Handler{}.RegisterHandler(engine.Group(""))
			rec := httptest.NewRecorder()
			engine.ServeHTTP(rec, httptest.NewRequest("POST", "/integration/dy-device/register", strings.NewReader(`{"name":"test"}`)))
			if !strings.Contains(rec.Body.String(), fixture.want) || strings.Contains(rec.Body.String(), "private-cookie") {
				t.Fatalf("unexpected result: %s", rec.Body)
			}
		})
	}
}
