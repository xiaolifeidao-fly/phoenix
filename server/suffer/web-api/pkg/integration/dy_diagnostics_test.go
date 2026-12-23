package integration

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"net/http/httptrace"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/spf13/viper"
)

type dyRoundTripFunc func(*http.Request) (*http.Response, error)

func (f dyRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type dyBrokenBody struct{ err error }

func (b dyBrokenBody) Read([]byte) (int, error) {
	if b.err != nil {
		return 0, b.err
	}
	return 0, errors.New("cookie=body-read-secret")
}
func (dyBrokenBody) Close() error { return nil }

func dyTestSetup(t *testing.T, enabled string) *bytes.Buffer {
	t.Helper()
	viper.Reset()
	t.Cleanup(viper.Reset)
	t.Setenv("BLADE_DY_DIAGNOSTICS", enabled)
	t.Setenv("BLADE_DY_INTERNAL_URL", "http://blade-dy:9000")
	old := bladeClient
	t.Cleanup(func() { bladeClient = old })
	var logs bytes.Buffer
	output, flags := log.Writer(), log.Flags()
	log.SetOutput(&logs)
	log.SetFlags(0)
	t.Cleanup(func() { log.SetOutput(output); log.SetFlags(flags) })
	return &logs
}

func dyTestCall(t *testing.T, ctx context.Context, id, path string) (*httptest.ResponseRecorder, error) {
	t.Helper()
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/integration/dy-debug/user/info?token=query-secret&limit=10", strings.NewReader(`{"cookie":"body-secret","signature":"signature-secret"}`)).WithContext(ctx)
	c.Request.Header.Set(dyTraceHeader, id)
	c.Request.Header.Set("Cookie", "browser-cookie-secret")
	c.Request.Header.Set("Authorization", "Bearer browser-token-secret")
	c.Request.Header.Set("X-Blade-Token", "browser-blade-secret")
	_, err := callBlade(c, path)
	return w, err
}

func dyTestRecords(t *testing.T, logs *bytes.Buffer) []map[string]any {
	t.Helper()
	var records []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(logs.String()), "\n") {
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "blade-dy request failed trace_id=") {
			continue
		}
		const prefix = "[dy-bridge diagnostics] "
		if !strings.HasPrefix(line, prefix) {
			t.Fatalf("unexpected log: %s", line)
		}
		var record map[string]any
		if err := json.Unmarshal([]byte(strings.TrimPrefix(line, prefix)), &record); err != nil {
			t.Fatal(err)
		}
		records = append(records, record)
	}
	return records
}

func TestDYTraceAlwaysOnAndHeaderIsolation(t *testing.T) {
	logs := dyTestSetup(t, "false")
	for _, id := range []string{"browser_trace_123456", "bad ID\nsecret", "", strings.Repeat("x", 97), strings.Repeat("a", 16), strings.Repeat("b", 96)} {
		for _, path := range []string{"/douyin/user/convert", "/douyin/user/convert_uid", "/douyin/user/info", "/douyin/following/list"} {
			var got string
			bladeClient = &http.Client{Timeout: 75 * time.Second, Transport: dyRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				got = r.Header.Get(dyTraceHeader)
				if !dyTracePattern.MatchString(got) {
					t.Errorf("invalid generated trace: %q", got)
				}
				if dyTracePattern.MatchString(id) && got != id {
					t.Error("valid trace replaced")
				}
				if !dyTracePattern.MatchString(id) && got == id {
					t.Error("invalid trace retained")
				}
				for _, key := range []string{"Cookie", "Authorization", "X-Blade-Token"} {
					if r.Header.Get(key) != "" {
						t.Errorf("browser header forwarded: %s", key)
					}
				}
				payload, _ := io.ReadAll(r.Body)
				if string(payload) != `{"cookie":"body-secret","signature":"signature-secret"}` {
					t.Error("payload altered")
				}
				if r.URL.RawQuery != "limit=10" {
					t.Error("login token leaked or business filter lost")
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"code":0,"data":{}}`))}, nil
			})}
			w, err := dyTestCall(t, context.Background(), id, path)
			if err != nil {
				t.Fatal(err)
			}
			if w.Header().Get(dyTraceHeader) != got {
				t.Error("browser and service trace differ")
			}
		}
	}
	if logs.Len() != 0 {
		t.Fatalf("disabled diagnostics logged: %s", logs)
	}
	// Also suppress the old raw-error log for transport failures while diagnostics are off.
	bladeClient.Transport = dyRoundTripFunc(func(*http.Request) (*http.Response, error) { return nil, errors.New("token=transport-secret") })
	_, _ = dyTestCall(t, context.Background(), "browser_trace_123456", "/douyin/user/info")
	if logs.String() != "blade-dy request failed trace_id=browser_trace_123456 error_class=io_error\n" {
		t.Fatalf("expected only the existing error log, now redacted: %s", logs)
	}
}

func TestDYDiagnosticsFailureStagesAndRedaction(t *testing.T) {
	for _, tc := range []struct {
		name, outcome, stage string
		status               int
		body                 io.ReadCloser
		transportErr         error
		canceled, timeout    bool
	}{
		{name: "http504", outcome: "http_status", stage: "body_read_skipped", status: 504, body: io.NopCloser(strings.NewReader("token=upstream-secret"))},
		{name: "invalidJSON", outcome: "invalid_json", stage: "body_read_done", status: 200, body: io.NopCloser(strings.NewReader("cookie=bad-json-secret"))},
		{name: "invalidEnvelope", outcome: "invalid_envelope", stage: "body_read_done", status: 200, body: io.NopCloser(strings.NewReader(`{"cookie":"envelope-secret"}`))},
		{name: "bodyRead", outcome: "body_read_error", stage: "body_read_done", status: 200, body: dyBrokenBody{}},
		{name: "deadline", outcome: "deadline_exceeded", stage: "client_do_error", transportErr: context.DeadlineExceeded, timeout: true},
		{name: "canceled", outcome: "canceled", stage: "client_do_error", transportErr: context.Canceled, canceled: true},
		{name: "transport", outcome: "io_error", stage: "client_do_error", transportErr: errors.New("Authorization=transport-secret")},
		{name: "dns", outcome: "dns_error", stage: "client_do_error", transportErr: &net.DNSError{Name: "dns-secret", Err: "cookie=dns-error-secret"}},
		{name: "connectionRefused", outcome: "connection_refused", stage: "client_do_error", transportErr: &net.OpError{Op: "dial", Net: "tcp", Err: syscall.ECONNREFUSED}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			logs := dyTestSetup(t, "true")
			bladeClient = &http.Client{Timeout: 75 * time.Second, Transport: dyRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				if tc.transportErr != nil {
					return nil, tc.transportErr
				}
				return &http.Response{StatusCode: tc.status, Body: tc.body}, nil
			})}
			ctx := context.Background()
			if tc.timeout {
				var cancel context.CancelFunc
				ctx, cancel = context.WithDeadline(ctx, time.Now().Add(-time.Second))
				defer cancel()
			}
			if tc.canceled {
				var cancel context.CancelFunc
				ctx, cancel = context.WithCancel(ctx)
				cancel()
			}
			w, err := dyTestCall(t, ctx, "browser_trace_123456", "/douyin/user/info")
			if err == nil {
				t.Fatal("expected failure")
			}
			if w.Header().Get(dyTraceHeader) != "browser_trace_123456" {
				t.Error("missing response trace on failure")
			}
			records := dyTestRecords(t, logs)
			if len(records) < 3 || records[0]["stage"] != "received" {
				t.Fatalf("missing receipt: %s", logs)
			}
			final := records[len(records)-1]
			if final["stage"] != "finished" || final["outcome"] != tc.outcome || final["end_stage"] != tc.stage {
				t.Fatalf("wrong final stage: %#v", final)
			}
			if final["timeout"] != tc.timeout || final["canceled"] != tc.canceled {
				t.Fatalf("wrong cancellation metadata: %#v", final)
			}
			for _, record := range records {
				if record["trace_id"] != "browser_trace_123456" || record["pod_hostname"] == "" || record["method"] != "POST" {
					t.Fatalf("missing correlation/hostname: %#v", record)
				}
			}
			if strings.Contains(logs.String(), "secret") || strings.Contains(logs.String(), "?token") || strings.Contains(logs.String(), "Authorization") {
				t.Fatalf("credential leaked: %s", logs)
			}
			if tc.status == 504 && !strings.Contains(logs.String(), `"http_status":504`) {
				t.Fatal("missing HTTP 504")
			}
		})
	}
}

func TestDYDiagnosticsTraceEventsReuseAndTLS(t *testing.T) {
	logs := dyTestSetup(t, "true")
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, `{"code":0,"data":{}}`) }))
	defer server.Close()
	t.Setenv("BLADE_DY_INTERNAL_URL", server.URL)
	bladeClient = server.Client()
	bladeClient.Timeout = 75 * time.Second
	defer bladeClient.CloseIdleConnections()
	for i := 0; i < 2; i++ {
		if _, err := dyTestCall(t, context.Background(), "browser_trace_123456", "/douyin/user/info"); err != nil {
			t.Fatal(err)
		}
	}
	for _, want := range []string{`"stage":"tcp_connect_start"`, `"stage":"tcp_connect_done"`, `"stage":"tls_start"`, `"stage":"tls_done"`, `"stage":"first_response_byte"`, `"reused":true`, `"client_timeout_ms":75000`, `"outcome":"success"`} {
		if !strings.Contains(logs.String(), want) {
			t.Errorf("missing %s in %s", want, logs)
		}
	}
}

func TestDYDiagnosticsCallbacksConcurrent(t *testing.T) {
	logs := dyTestSetup(t, "true")
	bladeClient = &http.Client{Transport: dyRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		trace := httptrace.ContextClientTrace(r.Context())
		var wg sync.WaitGroup
		for i := 0; i < 8; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				trace.DNSStart(httptrace.DNSStartInfo{Host: "token=dns-secret"})
				trace.DNSDone(httptrace.DNSDoneInfo{Err: errors.New("dns-secret")})
				trace.ConnectStart("tcp", "cookie=address-secret")
				trace.ConnectDone("tcp", "address-secret", errors.New("connect-secret"))
				trace.GotConn(httptrace.GotConnInfo{})
				trace.TLSHandshakeDone(tls.ConnectionState{}, errors.New("tls-secret"))
			}()
		}
		wg.Wait()
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"code":0,"data":{}}`))}, nil
	})}
	if _, err := dyTestCall(t, context.Background(), "browser_trace_123456", "/douyin/user/info"); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(logs.String(), "secret") {
		t.Fatalf("callback error leaked: %s", logs)
	}
	_ = dyTestRecords(t, logs)
}

func TestDYDiagnosticsBodyTimeoutAndActiveContextDeadline(t *testing.T) {
	t.Run("bodyTimeout", func(t *testing.T) {
		logs := dyTestSetup(t, "true")
		bladeClient = &http.Client{Transport: dyRoundTripFunc(func(*http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 200, Body: dyBrokenBody{err: context.DeadlineExceeded}}, nil
		})}
		_, err := dyTestCall(t, context.Background(), "browser_trace_123456", "/douyin/user/info")
		if err == nil {
			t.Fatal("expected body timeout")
		}
		records := dyTestRecords(t, logs)
		final := records[len(records)-1]
		if final["outcome"] != "body_read_error" || final["timeout"] != true || final["error_class"] != "deadline_exceeded" {
			t.Fatalf("body timeout lost: %#v", final)
		}
	})
	t.Run("activeDeadline", func(t *testing.T) {
		logs := dyTestSetup(t, "true")
		release := make(chan struct{})
		server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			select {
			case <-release:
			case <-r.Context().Done():
			}
		}))
		defer server.Close()
		defer close(release)
		t.Setenv("BLADE_DY_INTERNAL_URL", server.URL)
		bladeClient = &http.Client{Timeout: 75 * time.Second}
		defer bladeClient.CloseIdleConnections()
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		if _, err := dyTestCall(t, ctx, "browser_trace_123456", "/douyin/user/info"); err == nil {
			t.Fatal("expected active deadline")
		}
		records := dyTestRecords(t, logs)
		final := records[len(records)-1]
		if final["outcome"] != "deadline_exceeded" || final["timeout"] != true {
			t.Fatalf("deadline metadata lost: %#v", final)
		}
		if !strings.Contains(logs.String(), `"ctx_has_deadline":true`) || !strings.Contains(logs.String(), `"stage":"first_response_byte"`) && !strings.Contains(logs.String(), `"stage":"connection_acquired"`) {
			t.Fatalf("missing client deadline or connection trace: %s", logs)
		}
	})
}

func TestDYDiagnosticsDefaultOff(t *testing.T) {
	logs := dyTestSetup(t, "")
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest("POST", "/", nil)
	id, diagnostics := beginDYDiagnostics(c, "/douyin/user/info")
	if id == "" || diagnostics != nil || logs.Len() != 0 {
		t.Fatal("diagnostics must default off while trace remains enabled")
	}
}

func TestDYDiagnosticsUsesBladeSettingAndOnlyDebugPaths(t *testing.T) {
	logs := dyTestSetup(t, "false")
	viper.Set("BLADE_DY_DIAGNOSTICS", "true")
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest("POST", "/", nil)
	id, d := beginDYDiagnostics(c, "/douyin/user/info")
	if id == "" || d == nil {
		t.Fatal("bladeSetting config ignored")
	}
	for _, path := range []string{"/tiktok/user/info", "/internal/integration/dy-device/register", "/douyin/other"} {
		if id, d := beginDYDiagnostics(c, path); id != "" || d != nil {
			t.Errorf("diagnostics enabled for %s", path)
		}
	}
	if len(dyTestRecords(t, logs)) != 1 {
		t.Fatal("unexpected diagnostics outside debug paths")
	}
}
