package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func testConfig() Config {
	return Config{ProxyPoolMaxEntries: 250, ConnectTimeoutSeconds: 1, RequestTimeoutSeconds: 2, MaxRequestBytes: 1 << 20, MaxResponseBytes: 1 << 20}
}
func testGateway(t *testing.T, c Config) *httptest.Server {
	t.Helper()
	h, transport, err := newGateway(c, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	s := httptest.NewServer(h)
	t.Cleanup(func() { s.Close(); transport.CloseIdleConnections() })
	return s
}
func forward(t *testing.T, gateway *httptest.Server, input any) (int, ForwardResponse) {
	t.Helper()
	payload, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	res, err := gateway.Client().Post(gateway.URL+"/forward", "application/json", bytes.NewReader(payload))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var output ForwardResponse
	if err := json.NewDecoder(res.Body).Decode(&output); err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, output
}

func TestMethodsFormHeadersAndResponse(t *testing.T) {
	gateway := testGateway(t, testConfig())
	for _, method := range []string{"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "UPDATE"} {
		t.Run(method, func(t *testing.T) {
			body := "key=test&action=add&link=https%3A%2F%2Fexample.com%2Fa&quantity=10"
			up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				got, _ := io.ReadAll(r.Body)
				if r.Method != method || string(got) != body {
					t.Errorf("request changed: %s %q", r.Method, got)
				}
				if r.URL.RequestURI() != "/api/a%2Fb?x=1&x=2&v=a+b&z=%2B" {
					t.Errorf("URI changed: %s", r.URL.RequestURI())
				}
				if r.Header.Get("Authorization") != "Bearer platform-key" || r.Header.Get("Content-Type") != "application/x-www-form-urlencoded" {
					t.Error("platform headers lost")
				}
				if len(r.Header.Values("X-Multi")) != 2 {
					t.Error("multi-valued header lost")
				}
				if r.Header.Get("X-Hop") != "" || r.Host == "spoofed" {
					t.Error("hop header or Host leaked")
				}
				w.Header().Add("Set-Cookie", "a=1")
				w.Header().Add("Set-Cookie", "b=2")
				w.WriteHeader(422)
				io.WriteString(w, `{"error":"platform error"}`)
			}))
			defer up.Close()
			status, output := forward(t, gateway, map[string]any{
				"url": up.URL + "/api/a%2Fb?x=1&x=2&v=a+b&z=%2B", "method": method, "body": body,
				"headers": map[string]any{"Authorization": "Bearer platform-key", "Content-Type": "application/x-www-form-urlencoded", "X-Multi": []string{"a", "b"}, "Connection": "X-Hop", "X-Hop": "secret", "Host": "spoofed", "Content-Length": "9999"},
			})
			if status != 200 || output.StatusCode != 422 || len(output.Headers.Values("Set-Cookie")) != 2 || output.RequestID == "" {
				t.Fatalf("bad response: %d %+v", status, output)
			}
			if method != "HEAD" && output.Body != `{"error":"platform error"}` {
				t.Error(output.Body)
			}
		})
	}
}

func TestJSONAndBinaryBodies(t *testing.T) {
	gateway := testGateway(t, testConfig())
	for _, tc := range []struct{ name, body, encoding, want, contentType string }{
		{"object", `{"count":10,"active":true}`, "", `{"count":10,"active":true}`, "application/json"},
		{"array", `[1,2]`, "", `[1,2]`, "application/json"},
		{"null", `null`, "", `null`, "application/json"},
		{"empty", `""`, "", "", ""},
		{"missing", "", "", "", ""},
		{"binary", `"AP8BDQo="`, "base64", string([]byte{0, 255, 1, 13, 10}), ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				data, _ := io.ReadAll(r.Body)
				if string(data) != tc.want || r.Header.Get("Content-Type") != tc.contentType {
					t.Errorf("body/content-type changed: %q %s", data, r.Header.Get("Content-Type"))
				}
				w.Write(data)
			}))
			defer up.Close()
			input := ForwardRequest{URL: up.URL, Method: "POST", Body: json.RawMessage(tc.body), BodyEncoding: tc.encoding}
			// RawMessage(nil) marshals to null; omit body explicitly for this case.
			var value any = input
			if tc.name == "missing" {
				value = map[string]any{"url": up.URL, "method": "POST"}
			}
			status, output := forward(t, gateway, value)
			got := []byte(output.Body)
			if output.BodyEncoding == "base64" {
				var err error
				got, err = base64.StdEncoding.DecodeString(output.Body)
				if err != nil {
					t.Fatal(err)
				}
			}
			if status != 200 || string(got) != tc.want {
				t.Fatalf("%d body %q", status, got)
			}
		})
	}
}

func TestTimeoutNoReplay(t *testing.T) {
	var calls atomic.Int32
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		io.Copy(io.Discard, r.Body)
		<-r.Context().Done()
	}))
	defer up.Close()
	gateway := testGateway(t, testConfig())
	status, _ := forward(t, gateway, map[string]any{"url": up.URL, "method": "POST", "body": "action=add", "timeout_ms": 30})
	if status != 504 || calls.Load() != 1 {
		t.Fatalf("status=%d calls=%d", status, calls.Load())
	}
}

func TestRedirectNotFollowedAndMultipleDestinations(t *testing.T) {
	var destinationCalls atomic.Int32
	destination := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { destinationCalls.Add(1); io.WriteString(w, "second") }))
	defer destination.Close()
	redirect := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", destination.URL)
		w.WriteHeader(307)
	}))
	defer redirect.Close()
	gateway := testGateway(t, testConfig())
	status, output := forward(t, gateway, map[string]any{"url": redirect.URL, "method": "POST", "body": "data"})
	if status != 200 || output.StatusCode != 307 || destinationCalls.Load() != 0 || output.Headers.Get("Location") != destination.URL {
		t.Fatalf("redirect followed/changed: %+v", output)
	}
	status, output = forward(t, gateway, map[string]any{"url": destination.URL, "method": "GET"})
	if status != 200 || output.Body != "second" {
		t.Fatal("dynamic second destination failed")
	}
}

func TestHTTPForwardViaProxy(t *testing.T) {
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, "direct")
	}))
	defer target.Close()
	targetURL := target.URL + "/target?a=1"
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.URL.String() != targetURL || r.Method != "POST" || string(body) != "action=balance" {
			t.Error("proxy did not receive the original target URL, method and body")
		}
		if r.Header.Get("Authorization") != "Bearer platform-token" {
			t.Error("proxy authentication replaced target authentication")
		}
		io.WriteString(w, r.Header.Get("Proxy-Authorization"))
	}))
	defer proxy.Close()
	addr := proxy.Listener.Addr().(*net.TCPAddr)
	gateway := testGateway(t, testConfig())
	password := "p:/?#@ss"
	input := ForwardRequest{
		URL: targetURL, Method: "POST", Body: json.RawMessage(`"action=balance"`),
		Headers: map[string]HeaderValues{
			"Authorization":       {"Bearer platform-token"},
			"Proxy-Authorization": {"ignored"},
		},
		Proxy: &ForwardProxy{IP: addr.IP.String(), Port: addr.Port, Username: "u@ser", Password: &password},
	}
	wantAuth := "Basic " + base64.StdEncoding.EncodeToString([]byte("u@ser:p:/?#@ss"))
	status, output := forward(t, gateway, input)
	if status != 200 || output.StatusCode != 200 || output.Body != wantAuth {
		t.Fatal("HTTP proxy did not receive the supplied credentials")
	}
	input.Proxy.Username, input.Proxy.Password = "", nil
	status, output = forward(t, gateway, input)
	if status != 200 || output.StatusCode != 200 || output.Body != "" {
		t.Fatal("request without proxy credentials did not go through anonymously")
	}
	input.Proxy = nil
	status, output = forward(t, gateway, input)
	if status != 200 || output.StatusCode != 200 || output.Body != "direct" {
		t.Fatal("request without proxy did not connect directly")
	}
}

func TestHTTPSForwardViaProxy(t *testing.T) {
	target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Proxy-Authorization") != "" || r.Header.Get("Authorization") != "Bearer platform-token" {
			t.Error("target received incorrect authentication headers")
		}
		io.WriteString(w, "target")
	}))
	defer target.Close()
	targetAddr := target.Listener.Addr().String()
	const appHost = "api5-normal-m.amemv.com"
	var connects atomic.Int32
	wantAuth := "Basic " + base64.StdEncoding.EncodeToString([]byte("user:pass"))
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		connects.Add(1)
		if r.Method != "CONNECT" || (r.Host != targetAddr && r.Host != appHost+":443") || r.Header.Get("Authorization") != "" {
			t.Error("unexpected CONNECT request")
			w.WriteHeader(400)
			return
		}
		if r.Header.Get("Proxy-Authorization") != wantAuth {
			w.WriteHeader(407)
			return
		}
		upstream, err := net.DialTimeout("tcp", targetAddr, time.Second)
		if err != nil {
			t.Error(err)
			w.WriteHeader(502)
			return
		}
		defer upstream.Close()
		conn, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer conn.Close()
		if _, err := rw.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil {
			t.Error(err)
			return
		}
		if err := rw.Flush(); err != nil {
			t.Error(err)
			return
		}
		done := make(chan struct{})
		go func() {
			io.Copy(upstream, rw.Reader)
			upstream.Close()
			close(done)
		}()
		io.Copy(conn, upstream)
		conn.Close()
		<-done
	}))
	defer proxy.Close()
	var logs bytes.Buffer
	h, transport, err := newGateway(testConfig(), slog.New(slog.NewJSONHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	defer transport.CloseIdleConnections()
	transport.TLSClientConfig = target.Client().Transport.(*http.Transport).TLSClientConfig.Clone()
	// Both CONNECT destinations terminate at the local TLS fixture.
	transport.TLSClientConfig.ServerName = target.Certificate().DNSNames[0]
	gateway := httptest.NewServer(h)
	defer gateway.Close()
	addr := proxy.Listener.Addr().(*net.TCPAddr)
	password := "pass"
	input := ForwardRequest{
		URL: target.URL, Method: "GET", Headers: map[string]HeaderValues{"Authorization": {"Bearer platform-token"}},
		Proxy: &ForwardProxy{ExpireAt: time.Now().Add(time.Minute).Unix(), Host: "localhost", Scheme: "http", Port: addr.Port, Username: "user", Password: &password},
	}
	status, output := forward(t, gateway, input)
	if status != 200 || output.StatusCode != 200 || output.Body != "target" {
		t.Fatal("HTTPS request did not reach the target through the authenticated tunnel")
	}
	status, output = forward(t, gateway, input)
	if status != 200 || output.Body != "target" || connects.Load() != 1 {
		t.Fatal("same lease did not reuse the HTTPS tunnel")
	}
	t.Run("favorites reuse the same tunnel across pages and relays", func(t *testing.T) {
		req := input
		entry := gateway
		check := func(targetURL string, want int32) {
			t.Helper()
			req.URL = targetURL
			status, out := forward(t, entry, req)
			if status != 200 || out.StatusCode != 200 || out.Body != "target" || connects.Load() != want {
				t.Fatalf("%s: status=%d CONNECTs=%d, want %d", targetURL, status, connects.Load(), want)
			}
		}
		const path = "/aweme/v1/aweme/favorite/"
		const app = "https://" + appHost
		check(target.URL+path, 1) // same path on a different host
		check(app+path, 2)        // first request to the app host opens its tunnel
		check(app+path+"?max_cursor=1", 2)
		check(app+"/other", 2)
		entry = testGateway(t, testConfig())
		req.RelayURL = gateway.URL + "/forward"
		check(app+path, 2)
		check(app+path+"?max_cursor=2", 2)
		check(app+"/other", 2)
	})
	password = "rejected-test-proxy-password"
	status, output = forward(t, gateway, input)
	if status != 502 {
		t.Fatalf("expected proxy rejection without direct fallback; got %d", status)
	}
	var entry struct {
		RequestID          string `json:"request_id"`
		ProxyScheme        string `json:"proxy_scheme"`
		ProxyAuth          bool   `json:"proxy_auth"`
		ProxyConnectStatus int    `json:"proxy_connect_status"`
	}
	if err := json.Unmarshal(logs.Bytes(), &entry); err != nil {
		t.Fatalf("expected a proxy failure log: %v", err)
	}
	if entry.RequestID != output.RequestID || entry.ProxyScheme != "http" || !entry.ProxyAuth || entry.ProxyConnectStatus != http.StatusProxyAuthRequired {
		t.Fatalf("unexpected proxy failure diagnostics: %+v", entry)
	}
	if strings.Contains(logs.String(), password) {
		t.Fatal("proxy password leaked into the log")
	}
}

func TestValidationAndLimits(t *testing.T) {
	gateway := testGateway(t, testConfig())
	for _, payload := range []string{
		`{}`, `null`, `{"url":"file:///etc/passwd","method":"GET"}`,
		`{"url":"https://user:password@example.com","method":"GET"}`,
		`{"url":"http://example.com","method":"CONNECT"}`,
		`{"url":"http://example.com","method":"GET\r\nInjected: x"}`,
		`{"url":"http://example.com","method":"GET","headers":{"X-Test":"a\r\nb"}}`,
		`{"url":"http://example.com","method":"GET","headers":{"Bad Name":"a"}}`,
		`{"url":"http://example.com","method":"GET","headers":{"X-Test":null}}`,
		`{"url":"http://example.com","method":"POST","body":"!","body_encoding":"base64"}`,
		`{"url":"http://example.com","method":"POST","body":{},"body_encoding":"base64"}`,
		`{"url":"http://example.com","method":"GET","timeout_ms":-1}`,
		`{"url":"http://example.com","method":"GET","timeout_ms":999999}`,
		`{"url":"http://example.com","method":"GET","proxy":{"ip":"example.com","port":8080}}`,
		`{"url":"http://example.com","method":"GET","proxy":{"ip":"127.0.0.1","host":"example.com","port":8080}}`,
		`{"url":"http://example.com","method":"GET","proxy":{"host":"example.com/path","port":8080}}`,
		`{"url":"http://example.com","method":"GET","proxy":{"ip":"127.0.0.1","scheme":"ftp","port":8080}}`,
		`{"url":"http://example.com","method":"GET","proxy":{"ip":"127.0.0.1","port":0}}`,
		`{"url":"http://example.com","method":"GET","proxy":{"ip":"127.0.0.1","port":65536}}`,
		`{"url":"http://example.com","method":"GET","proxy":{"ip":"127.0.0.1","port":8080,"password":"pass"}}`,
		`{"url":"http://example.com","method":"GET","proxy":{"ip":"127.0.0.1","port":8080,"username":"user"}}`,
		`{"url":"http://example.com","method":"GET","unknown":true}`,
		`{"url":"http://example.com","method":"GET"} {}`,
	} {
		res, err := gateway.Client().Post(gateway.URL+"/forward", "application/json", strings.NewReader(payload))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 400 {
			t.Errorf("status %d for %s", res.StatusCode, payload)
		}
	}
	c := testConfig()
	c.MaxRequestBytes = 32
	c.MaxResponseBytes = 3
	limited := testGateway(t, c)
	status, _ := forward(t, limited, map[string]string{"url": "http://example.com/" + strings.Repeat("a", 100), "method": "GET"})
	if status != 413 {
		t.Fatalf("request size status %d", status)
	}
	c.MaxRequestBytes = 1024
	limited = testGateway(t, c)
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "too long") }))
	defer up.Close()
	status, _ = forward(t, limited, map[string]string{"url": up.URL, "method": "GET"})
	if status != 502 {
		t.Fatalf("response size status %d", status)
	}
	req, err := buildRequest(context.Background(), ForwardRequest{URL: up.URL, Method: "POST", Body: json.RawMessage(`"hello"`)})
	if err != nil || req.GetBody != nil {
		t.Fatal("write request must not expose a replay body")
	}
}
