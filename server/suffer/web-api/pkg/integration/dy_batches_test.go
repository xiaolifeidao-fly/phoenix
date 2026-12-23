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

func dyBatchTestRouter(owner uint64) *gin.Engine {
	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		if owner != 0 {
			c.Set("auth.userId", owner)
		}
		c.Next()
	})
	Handler{}.RegisterHandler(engine.Group(""))
	return engine
}

func TestDYRegistrationBatchForwarding(t *testing.T) {
	const payload = `{"batch_id":"batch-123","name":"测试","count":2,"device":{"platform":"MacIntel"}}`
	const batch = `{"id":"batch-123","name":"测试","status":"running","started_at":123,"updated_at":124,"devices":[{"id":"one","status":"succeeded","device_id":"9007199254740993"},{"id":"two","status":"running","detail":"正在初始化","progress":{"stage":"retry","attempt":2}}]}`
	largePayload := fmt.Sprintf(`{"batch_id":"01234567-89ab-cdef-0123-456789abcdef","name":%q,"count":2,"device":{"extra":%q}}`, strings.Repeat("n", 120), strings.Repeat("x", 16200))
	if len(largePayload) <= 16<<10 || len(largePayload) >= 32<<10 {
		t.Fatal("large batch fixture must cross the old 16KiB gateway limit")
	}
	for _, step := range []struct {
		name, method, path, body, data string
	}{
		{"create", "POST", "/batches", payload, batch},
		{"create_large_environment", "POST", "/batches", largePayload, batch},
		{"create_large_count", "POST", "/batches", `{"batch_id":"batch-large","name":"","count":1000000000}`, `{"id":"batch-large","name":"","status":"queued","total":1000000000,"counts":{"queued":1000000000,"running":0,"succeeded":0,"failed":0,"skipped":0,"unknown":0},"devices":[]}`},
		{"large_count_detail", "GET", "/batches/batch-large", "", `{"id":"batch-large","name":"","status":"running","total":1000000000,"counts":{"queued":999999999,"running":1,"succeeded":0,"failed":0,"skipped":0,"unknown":0},"devices":[{"id":"progress-one","index":1,"status":"running"}]}`},
		{"exact_integer_boundary", "POST", "/batches", `{"batch_id":"batch-boundary","name":"","count":9007199254740991}`, `{"id":"batch-boundary","name":"","status":"queued","total":9007199254740991,"counts":{"queued":9007199254740991,"running":0,"succeeded":0,"failed":0,"skipped":0,"unknown":0},"devices":[]}`},
		{"list", "GET", "/batches?limit=20", "", `{"items":[` + batch + `]}`},
		{"detail", "GET", "/batches/batch-123", "", batch},
		{"missing_detail", "GET", "/batches/missing", "", "null"},
		{"stop", "POST", "/batches/batch-123/stop", "{}", batch},
	} {
		t.Run(step.name, func(t *testing.T) {
			viper.Reset()
			t.Cleanup(viper.Reset)
			calls := 0
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.Method != step.method || r.RequestURI != "/blade-dy/internal/integration/dy-device/register"+step.path {
					t.Errorf("unexpected request: %s %s", r.Method, r.RequestURI)
				}
				if r.Header.Get("X-Registration-Owner") != "18446744073709551615" || r.Header.Get("X-Blade-Token") != "dy-token" {
					t.Errorf("owner/token did not originate from trusted context/config")
				}
				if r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" || r.Header.Get("token") != "" {
					t.Error("browser credentials forwarded")
				}
				raw, _ := io.ReadAll(r.Body)
				if string(raw) != step.body {
					t.Errorf("body changed: %s", raw)
				}
				fmt.Fprintf(w, `{"code":0,"data":%s}`, step.data)
			}))
			defer upstream.Close()
			t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL+"/blade-dy/")
			t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
			req := httptest.NewRequest(step.method, "/integration/dy-device/register"+step.path, strings.NewReader(step.body))
			req.Header.Set("X-Registration-Owner", "browser-forged-owner")
			req.Header.Set("X-Blade-Token", "browser-forged-token")
			req.Header.Set("Cookie", "browser-secret")
			req.Header.Set("Authorization", "browser-secret")
			req.Header.Set("token", "browser-secret")
			rec := httptest.NewRecorder()
			dyBatchTestRouter(^uint64(0)).ServeHTTP(rec, req)
			var got struct {
				Code    int
				Success bool
				Data    json.RawMessage
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			if calls != 1 || rec.Code != http.StatusOK || got.Code != 0 || !got.Success || string(got.Data) != step.data {
				t.Fatalf("unexpected result: calls=%d status=%d body=%s", calls, rec.Code, rec.Body)
			}
			if rec.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("batch responses must not be cached")
			}
		})
	}
}

func TestDYRegistrationBatchRequiresTrustedOwner(t *testing.T) {
	calls := 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls++ }))
	defer upstream.Close()
	viper.Reset()
	t.Cleanup(viper.Reset)
	t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL)
	t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
	for _, step := range []struct{ method, path string }{
		{"POST", "/batches"}, {"GET", "/batches"}, {"GET", "/batches/123"}, {"POST", "/batches/123/stop"},
	} {
		req := httptest.NewRequest(step.method, "/integration/dy-device/register"+step.path, nil)
		req.Header.Set("X-Registration-Owner", "123")
		rec := httptest.NewRecorder()
		dyBatchTestRouter(0).ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "请登录") || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("missing owner accepted: %d %s", rec.Code, rec.Body)
		}
	}
	if calls != 0 {
		t.Fatal("unauthenticated batch request reached blade-dy")
	}
}

func TestDYRegistrationBatchErrors(t *testing.T) {
	for _, fixture := range []struct {
		code   string
		status int
		want   string
	}{
		{"invalid_batch_request", 400, "注册批次参数无效"},
		{"registration_batch_conflict", 409, "注册批次编号已存在"},
		{"registration_batch_not_found", 404, "注册批次不存在"},
		{"registration_batch_unavailable", 503, "注册批次服务暂不可用"},
		{"registration_batch_queue_full", 503, "注册批次队列已满"},
		{"secret-cookie-token", 503, "注册批次服务暂不可用"},
	} {
		for _, upstreamStatus := range []int{http.StatusOK, fixture.status} {
			t.Run(fmt.Sprintf("%s/%d", fixture.code, upstreamStatus), func(t *testing.T) {
				viper.Reset()
				t.Cleanup(viper.Reset)
				upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					w.WriteHeader(upstreamStatus)
					fmt.Fprintf(w, `{"code":1,"error":%q,"detail":"secret-cookie-token"}`, fixture.code)
				}))
				defer upstream.Close()
				t.Setenv("BLADE_DY_INTERNAL_URL", upstream.URL)
				t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
				rec := httptest.NewRecorder()
				dyBatchTestRouter(42).ServeHTTP(rec, httptest.NewRequest("POST", "/integration/dy-device/register/batches/123/stop", nil))
				if rec.Code != fixture.status || !strings.Contains(rec.Body.String(), fixture.want) || strings.Contains(rec.Body.String(), "secret") {
					t.Fatalf("unexpected error: %d %s", rec.Code, rec.Body)
				}
			})
		}
	}
}

func TestDYRegistrationBatchUsesOrdinaryTimeout(t *testing.T) {
	viper.Reset()
	t.Cleanup(viper.Reset)
	t.Setenv("BLADE_DY_INTERNAL_URL", "http://blade-dy")
	t.Setenv("BLADE_DY_INTEGRATION_TOKEN", "dy-token")
	original := bladeClient
	t.Cleanup(func() { bladeClient = original })
	bladeClient = &http.Client{Timeout: 2 * time.Second, Transport: dyRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		deadline, ok := r.Context().Deadline()
		if !ok || time.Until(deadline) > 2*time.Second {
			t.Error("batch creation received long single-device registration timeout")
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(`{"code":0,"data":{"id":"123"}}`))}, nil
	})}
	rec := httptest.NewRecorder()
	dyBatchTestRouter(42).ServeHTTP(rec, httptest.NewRequest("POST", "/integration/dy-device/register/batches", strings.NewReader(`{"batch_id":"123","name":"test","count":2}`)))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"success":true`) {
		t.Fatalf("unexpected result: %d %s", rec.Code, rec.Body)
	}
}
