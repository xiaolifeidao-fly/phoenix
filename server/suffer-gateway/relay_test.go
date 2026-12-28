package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func relayTestGateway(t *testing.T, c Config, logs io.Writer) (*httptest.Server, *http.Transport) {
	t.Helper()
	if logs == nil {
		logs = io.Discard
	}
	h, transport, err := newGateway(c, slog.New(slog.NewJSONHandler(logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	s := httptest.NewServer(h)
	t.Cleanup(func() { s.Close(); transport.CloseIdleConnections() })
	return s, transport.Transport
}

// Every outbound connection from A must go to B, even when a proxy is supplied.
func relayTestOnlyB(t *testing.T, transport *http.Transport, b *httptest.Server) *atomic.Int32 {
	t.Helper()
	var forbidden atomic.Int32
	allowed := b.Listener.Addr().String()
	transport.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
		if address != allowed {
			forbidden.Add(1)
			return nil, fmt.Errorf("A attempted a connection outside B")
		}
		return (&net.Dialer{}).DialContext(ctx, network, address)
	}
	return &forbidden
}

func relayTestRaw(t *testing.T, a *httptest.Server, payload string, headers http.Header) (int, []byte) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost, a.URL+"/forward", strings.NewReader(payload))
	if err != nil {
		t.Fatal(err)
	}
	req.Header = headers.Clone()
	if req.Header == nil {
		req.Header = make(http.Header)
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := a.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, data
}

func TestRelayRealProxyChains(t *testing.T)        { relayRealProxyChains(t, false) }
func TestDynamicRelayRealProxyChains(t *testing.T) { relayRealProxyChains(t, true) }
func relayRealProxyChains(t *testing.T, dynamic bool) {
	for _, tlsOrigin := range []bool{false, true} {
		name := "HTTP"
		if tlsOrigin {
			name = "CONNECT_TLS"
		}
		t.Run(name, func(t *testing.T) {
			body := []byte{0, 255, 128, 13, 10, 1}
			var origins, proxies, hops atomic.Int32
			originHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				origins.Add(1)
				got, _ := io.ReadAll(r.Body)
				if !bytes.Equal(got, body) || r.Method != "PATCH" || r.URL.RequestURI() != "/a%2Fb?x=1&x=2" {
					t.Errorf("origin request changed: %s %s %v", r.Method, r.URL.RequestURI(), got)
				}
				if !reflect.DeepEqual(r.Header.Values("X-Multi"), []string{"first", "second"}) {
					t.Errorf("request multivalue changed: %v", r.Header)
				}
				if r.Header.Get("Authorization") != "Bearer origin-secret" || r.Header.Get("Proxy-Authorization") != "" || r.Header.Get("X-Suffer-Relay-Hop") != "" || r.Header.Get("X-Hop") != "" {
					t.Errorf("origin headers leaked or changed: %v", r.Header)
				}
				w.Header().Add("Set-Cookie", "one=1; Path=/")
				w.Header().Add("Set-Cookie", "two=2; HttpOnly")
				w.Header().Add("X-Multi", "alpha")
				w.Header().Add("X-Multi", "beta")
				w.WriteHeader(201)
				w.Write(body)
			})
			var origin *httptest.Server
			if tlsOrigin {
				origin = httptest.NewTLSServer(originHandler)
			} else {
				origin = httptest.NewServer(originHandler)
			}
			defer origin.Close()
			proxyTransport := &http.Transport{Proxy: nil}
			defer proxyTransport.CloseIdleConnections()
			proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				proxies.Add(1)
				wantAuth := "Basic " + base64.StdEncoding.EncodeToString([]byte("relay-user:proxy-secret"))
				if r.Header.Get("Proxy-Authorization") != wantAuth {
					t.Error("proxy credentials missing")
					w.WriteHeader(407)
					return
				}
				if tlsOrigin {
					if r.Method != "CONNECT" || r.Host != origin.Listener.Addr().String() {
						t.Errorf("unexpected tunnel %s %s", r.Method, r.Host)
						w.WriteHeader(400)
						return
					}
					upstream, err := net.DialTimeout("tcp", origin.Listener.Addr().String(), time.Second)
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
					rw.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n")
					if err := rw.Flush(); err != nil {
						t.Error(err)
						return
					}
					done := make(chan struct{})
					go func() { io.Copy(upstream, rw.Reader); upstream.Close(); close(done) }()
					io.Copy(conn, upstream)
					conn.Close()
					<-done
					return
				}
				if !r.URL.IsAbs() || r.URL.String() != origin.URL+"/a%2Fb?x=1&x=2" {
					t.Errorf("proxy target changed: %s", r.URL)
				}
				out := r.Clone(r.Context())
				out.RequestURI = ""
				out.Header.Del("Proxy-Authorization")
				res, err := proxyTransport.RoundTrip(out)
				if err != nil {
					t.Error(err)
					w.WriteHeader(502)
					return
				}
				defer res.Body.Close()
				for k, values := range res.Header {
					for _, v := range values {
						w.Header().Add(k, v)
					}
				}
				w.WriteHeader(res.StatusCode)
				io.Copy(w, res.Body)
			}))
			defer proxy.Close()
			bHandler, bTransport, err := newGateway(testConfig(), slog.New(slog.NewTextHandler(io.Discard, nil)))
			if err != nil {
				t.Fatal(err)
			}
			defer bTransport.CloseIdleConnections()
			if tlsOrigin {
				bTransport.TLSClientConfig = origin.Client().Transport.(*http.Transport).TLSClientConfig.Clone()
			}
			b := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hops.Add(1)
				if !reflect.DeepEqual(r.Header.Values("X-Suffer-Relay-Hop"), []string{"1"}) {
					t.Errorf("incorrect relay hop: %v", r.Header)
				}
				bHandler.ServeHTTP(w, r)
			}))
			defer b.Close()
			c := testConfig()
			if !dynamic {
				c.Relays = map[string]string{"b": b.URL + "/forward"}
			}
			a, aTransport := relayTestGateway(t, c, nil)
			forbidden := relayTestOnlyB(t, aTransport, b)
			password := "proxy-secret"
			addr := proxy.Listener.Addr().(*net.TCPAddr)
			status, out := forward(t, a, ForwardRequest{Relay: relayTestAlias(dynamic), RelayURL: relayTestURL(dynamic, b), URL: origin.URL + "/a%2Fb?x=1&x=2", Method: "PATCH", Body: json.RawMessage(`"` + base64.StdEncoding.EncodeToString(body) + `"`), BodyEncoding: "base64", Proxy: &ForwardProxy{IP: addr.IP.String(), Port: addr.Port, Username: "relay-user", Password: &password}, Headers: map[string]HeaderValues{"X-Multi": {"first", "second"}, "Authorization": {"Bearer origin-secret"}, "Proxy-Authorization": {"spoof"}, "Connection": {"X-Hop"}, "X-Hop": {"private"}, "X-Suffer-Relay-Hop": {"99"}}})
			decoded, err := base64.StdEncoding.DecodeString(out.Body)
			if status != 200 || out.StatusCode != 201 || out.BodyEncoding != "base64" || err != nil || !bytes.Equal(decoded, body) {
				t.Fatalf("binary response changed: status=%d output=%+v err=%v", status, out, err)
			}
			if !reflect.DeepEqual(out.Headers.Values("Set-Cookie"), []string{"one=1; Path=/", "two=2; HttpOnly"}) || !reflect.DeepEqual(out.Headers.Values("X-Multi"), []string{"alpha", "beta"}) {
				t.Fatalf("response headers changed: %v", out.Headers)
			}
			if origins.Load() != 1 || proxies.Load() != 1 || hops.Load() != 1 || forbidden.Load() != 0 {
				t.Fatalf("wrong route: origin=%d proxy=%d B=%d forbidden=%d", origins.Load(), proxies.Load(), hops.Load(), forbidden.Load())
			}
		})
	}
}

func TestRelayRawJSONMissingBodyAndDirect(t *testing.T) {
	b, _ := relayTestGateway(t, testConfig(), nil)
	c := testConfig()
	c.Relays = map[string]string{"b": b.URL + "/forward"}
	a, _ := relayTestGateway(t, c, nil)
	for _, tc := range []struct{ name, bodyField, want, contentType string }{
		{"raw_whitespace", `,"body":{ "a" : [1,  2], "nested": { "x" : true } }`, `{ "a" : [1,  2], "nested": { "x" : true } }`, "application/json"},
		{"missing", "", "", ""},
		{"explicit_null", `,"body":null`, "null", "application/json"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				data, _ := io.ReadAll(r.Body)
				if string(data) != tc.want || r.Header.Get("Content-Type") != tc.contentType {
					t.Errorf("body presence/whitespace changed: %q %q", data, r.Header.Get("Content-Type"))
				}
				w.Write(data)
			}))
			defer origin.Close()
			payload := fmt.Sprintf(`{"relay":"b","url":%q,"method":"POST"%s}`, origin.URL, tc.bodyField)
			status, data := relayTestRaw(t, a, payload, nil)
			var out ForwardResponse
			if err := json.Unmarshal(data, &out); err != nil {
				t.Fatal(err)
			}
			if status != 200 || out.Body != tc.want {
				t.Fatalf("status=%d body=%s", status, data)
			}
		})
	}
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "legacy-direct") }))
	defer origin.Close()
	status, out := forward(t, a, map[string]string{"url": origin.URL, "method": "GET"})
	if status != 200 || out.Body != "legacy-direct" {
		t.Fatalf("legacy direct failed: %d %+v", status, out)
	}
}

func TestRelayValidationBeforeNetworkAndHopLoop(t *testing.T) {
	var calls atomic.Int32
	b := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls.Add(1); t.Error("invalid request reached B") }))
	defer b.Close()
	c := testConfig()
	c.Relays = map[string]string{"b": b.URL + "/forward"}
	a, transport := relayTestGateway(t, c, nil)
	forbidden := relayTestOnlyB(t, transport, b)
	for _, fields := range []string{
		`"relay":"unknown","url":"http://example.test","method":"GET"`,
		`"relay":"b","url":"file:///etc/passwd","method":"GET"`,
		`"relay":"b","url":"http://example.test","method":"CONNECT"`,
		`"relay":"b","url":"http://example.test","method":"POST","body":"!","body_encoding":"base64"`,
		`"relay":"b","url":"http://example.test","method":"GET","headers":{"X-Test":"a\r\nb"}`,
		`"relay":"b","url":"http://example.test","method":"GET","proxy":{"ip":"bad","port":80}`,
		`"relay":"b","url":"http://example.test","method":"GET","timeout_ms":-1`,
		`"relay":"b","url":"http://example.test","method":"GET","timeout_ms":999999`,
	} {
		status, data := relayTestRaw(t, a, "{"+fields+"}", nil)
		if status != 400 {
			t.Errorf("validation status=%d data=%s", status, data)
		}
	}
	for _, values := range [][]string{{"1"}, {"2"}, {"1", "1"}, {""}} {
		status, data := relayTestRaw(t, a, `{"relay":"b","url":"http://example.test","method":"GET"}`, http.Header{"X-Suffer-Relay-Hop": values})
		if status != 400 || !bytes.Contains(data, []byte(`"invalid_relay_hop"`)) {
			t.Errorf("hop loop accepted: %v %d %s", values, status, data)
		}
	}
	if calls.Load() != 0 || forbidden.Load() != 0 {
		t.Fatalf("validation did network I/O: B=%d other=%d", calls.Load(), forbidden.Load())
	}
}

func TestRelayInvalidConfig(t *testing.T) {
	for _, tc := range []struct{ alias, endpoint string }{
		{"", "http://localhost/forward"}, {" b", "http://localhost/forward"}, {"b ", "http://localhost/forward"},
		{"b", "ftp://localhost/forward"}, {"b", "/forward"}, {"b", "http://localhost"}, {"b", "http://localhost/forward/"},
		{"b", "http://user:secret@localhost/forward"}, {"b", "http://localhost/forward?secret=1"}, {"b", "http://localhost/forward?"},
		{"b", "http://localhost/forward#secret"}, {"b", "http://localhost/%66orward"}, {"b", "http://localhost:bad/forward"},
	} {
		c := testConfig()
		c.Relays = map[string]string{tc.alias: tc.endpoint}
		h, tr, err := newGateway(c, slog.New(slog.NewTextHandler(io.Discard, nil)))
		if tr != nil {
			tr.CloseIdleConnections()
		}
		if err == nil || h != nil {
			t.Errorf("invalid relay accepted: alias=%q endpoint=%q", tc.alias, tc.endpoint)
		}
		if err != nil && strings.Contains(err.Error(), "secret") {
			t.Errorf("configuration error leaked credentials: %v", err)
		}
	}
}

func TestRelayFailuresNoFallbackAndRedaction(t *testing.T) {
	relayFailuresNoFallbackAndRedaction(t, false)
}
func TestDynamicRelayFailuresNoFallbackAndRedaction(t *testing.T) {
	relayFailuresNoFallbackAndRedaction(t, true)
}
func relayFailuresNoFallbackAndRedaction(t *testing.T, dynamic bool) {
	const secret = "sensitive-relay-password-query-body"
	valid := `{"request_id":"B-id","status_code":200,"headers":{"Set-Cookie":["a=1","b=2"]},"body":"ok","body_encoding":"text"}`
	for _, tc := range []struct {
		name       string
		status     int
		body       string
		wantStatus int
		code       string
		disconnect bool
	}{
		{"disconnect", 0, "", 502, "relay_error", true},
		{"redirect", 307, secret, 502, "relay_error", false},
		{"server_error", 500, secret, 502, "relay_error", false},
		{"B_timeout", 504, secret, 504, "relay_timeout", false},
		{"malformed", 200, secret, 502, "invalid_relay_response", false},
		{"truncated_body", 200, "{", 502, "relay_error", false},
		{"trailing_json", 200, valid + ` {}`, 502, "invalid_relay_response", false},
		{"missing_fields", 200, `{}`, 502, "invalid_relay_response", false},
		{"invalid_status", 200, strings.Replace(valid, `"status_code":200`, `"status_code":0`, 1), 502, "invalid_relay_response", false},
		{"invalid_encoding", 200, strings.Replace(valid, `"text"`, `"hex"`, 1), 502, "invalid_relay_response", false},
		{"invalid_base64", 200, strings.Replace(strings.Replace(valid, `"text"`, `"base64"`, 1), `"ok"`, `"!!!"`, 1), 502, "invalid_relay_response", false},
		{"large_decoded_text", 200, strings.Replace(valid, `"ok"`, `"`+strings.Repeat("x", 33)+`"`, 1), 502, "response_too_large", false},
		{"large_decoded_binary", 200, strings.Replace(strings.Replace(valid, `"text"`, `"base64"`, 1), `"ok"`, `"`+base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{255}, 33))+`"`, 1), 502, "response_too_large", false},
		{"large_envelope", 200, strings.Repeat("x", (1<<20)+32*6+1), 502, "relay_response_too_large", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var bCalls, originCalls atomic.Int32
			origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { originCalls.Add(1); io.WriteString(w, "fallback") }))
			defer origin.Close()
			b := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				bCalls.Add(1)
				if tc.disconnect {
					conn, _, err := w.(http.Hijacker).Hijack()
					if err != nil {
						t.Error(err)
						return
					}
					conn.Close()
					return
				}
				w.Header().Set("Location", origin.URL)
				if tc.name == "truncated_body" {
					w.Header().Set("Content-Length", "100")
				}
				w.WriteHeader(tc.status)
				io.WriteString(w, tc.body)
			}))
			defer b.Close()
			c := testConfig()
			c.MaxResponseBytes = 32
			if !dynamic {
				c.Relays = map[string]string{"b": b.URL + "/forward"}
			}
			var logs bytes.Buffer
			a, tr := relayTestGateway(t, c, &logs)
			forbidden := relayTestOnlyB(t, tr, b)
			payload := fmt.Sprintf(`{%s,"url":%q,"method":"POST","body":%q,"headers":{"Authorization":%q},"proxy":{"ip":"127.0.0.1","port":1,"username":"private-user","password":%q}}`, relayTestRoute(dynamic, b), origin.URL+"/?token="+secret, secret, "Bearer "+secret, secret)
			status, data := relayTestRaw(t, a, payload, nil)
			var failure struct {
				RequestID string `json:"request_id"`
				Error     string `json:"error"`
				Message   string `json:"message"`
			}
			if err := json.Unmarshal(data, &failure); err != nil {
				t.Fatal(err)
			}
			if status != tc.wantStatus || failure.Error != tc.code || failure.RequestID == "" {
				t.Fatalf("failure changed: status=%d body=%s", status, data)
			}
			if bCalls.Load() != 1 || originCalls.Load() != 0 || forbidden.Load() != 0 {
				t.Fatalf("retry/fallback: B=%d origin=%d forbidden=%d", bCalls.Load(), originCalls.Load(), forbidden.Load())
			}
			for _, private := range []string{secret, "private-user", origin.URL, b.URL} {
				if bytes.Contains(data, []byte(private)) || strings.Contains(logs.String(), private) {
					t.Errorf("secret leaked: %q response=%s logs=%s", private, data, logs.String())
				}
			}
			var entry map[string]any
			if err := json.Unmarshal(logs.Bytes(), &entry); err != nil {
				t.Fatalf("missing structured failure log: %v", err)
			}
			if entry["request_id"] != failure.RequestID || entry["error_code"] != tc.code {
				t.Fatalf("uncorrelated failure log: %v", entry)
			}
		})
	}
}

func TestRelayTimeoutCancelsB(t *testing.T)        { relayTimeoutCancelsB(t, false) }
func TestDynamicRelayTimeoutCancelsB(t *testing.T) { relayTimeoutCancelsB(t, true) }
func relayTimeoutCancelsB(t *testing.T, dynamic bool) {
	canceled := make(chan struct{})
	var calls atomic.Int32
	b := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		io.Copy(io.Discard, r.Body)
		<-r.Context().Done()
		close(canceled)
	}))
	defer b.Close()
	c := testConfig()
	if !dynamic {
		c.Relays = map[string]string{"b": b.URL + "/forward"}
	}
	a, tr := relayTestGateway(t, c, nil)
	forbidden := relayTestOnlyB(t, tr, b)
	started := time.Now()
	status, data := relayTestRaw(t, a, fmt.Sprintf(`{%s,"url":"http://example.test","method":"POST","body":"write-once","timeout_ms":50}`, relayTestRoute(dynamic, b)), nil)
	if status != 504 || !bytes.Contains(data, []byte(`"relay_timeout"`)) {
		t.Fatalf("timeout result: %d %s", status, data)
	}
	select {
	case <-canceled:
	case <-time.After(time.Second):
		t.Fatal("A timeout did not cancel B request")
	}
	if calls.Load() != 1 || forbidden.Load() != 0 || time.Since(started) > time.Second {
		t.Fatalf("timeout retried/fell back or exceeded budget: calls=%d forbidden=%d elapsed=%v", calls.Load(), forbidden.Load(), time.Since(started))
	}
}

func TestRelayLargeBinaryEnvelopeAndDecodedLimit(t *testing.T) {
	const size = 8 << 20
	body := bytes.Repeat([]byte{0xff}, size)
	var calls atomic.Int32
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Write(body)
	}))
	defer origin.Close()
	bc := testConfig()
	bc.RequestTimeoutSeconds = 15
	bc.MaxResponseBytes = size
	b, _ := relayTestGateway(t, bc, nil)
	for _, tc := range []struct {
		name   string
		limit  int64
		status int
	}{
		{"8MiB_binary_envelope_exceeds_body_limit", size, 200},
		{"A_decoded_limit_smaller_than_B", size / 2, 502},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := testConfig()
			c.RequestTimeoutSeconds = 15
			c.MaxResponseBytes = tc.limit
			c.Relays = map[string]string{"b": b.URL + "/forward"}
			a, tr := relayTestGateway(t, c, nil)
			forbidden := relayTestOnlyB(t, tr, b)
			status, data := relayTestRaw(t, a, fmt.Sprintf(`{"relay":"b","url":%q,"method":"GET"}`, origin.URL), nil)
			if status != tc.status {
				t.Fatalf("large response status=%d want=%d body prefix=%.200s", status, tc.status, data)
			}
			if tc.status == 200 {
				var out ForwardResponse
				if err := json.Unmarshal(data, &out); err != nil {
					t.Fatal(err)
				}
				decoded, err := base64.StdEncoding.DecodeString(out.Body)
				if err != nil || out.BodyEncoding != "base64" || out.StatusCode != 200 || len(data) <= size || !bytes.Equal(decoded, body) {
					t.Fatalf("large binary changed: envelope=%d decoded=%d encoding=%s err=%v", len(data), len(decoded), out.BodyEncoding, err)
				}
			} else if !bytes.Contains(data, []byte(`"response_too_large"`)) {
				t.Fatalf("expected decoded-body limit failure, got %s", data)
			}
			if forbidden.Load() != 0 {
				t.Fatalf("A dialed outside B: %d", forbidden.Load())
			}
		})
	}
	if calls.Load() != 2 {
		t.Fatalf("large origin requests=%d want=2", calls.Load())
	}
}

func TestRelayCallerCancellation(t *testing.T)        { relayCallerCancellation(t, false) }
func TestDynamicRelayCallerCancellation(t *testing.T) { relayCallerCancellation(t, true) }
func relayCallerCancellation(t *testing.T, dynamic bool) {
	started, canceled, release := make(chan struct{}), make(chan struct{}), make(chan struct{})
	var calls atomic.Int32
	b := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		io.Copy(io.Discard, r.Body)
		close(started)
		select {
		case <-r.Context().Done():
			close(canceled)
		case <-release:
		}
	}))
	defer b.Close()
	defer close(release)
	c := testConfig()
	if !dynamic {
		c.Relays = map[string]string{"b": b.URL + "/forward"}
	}
	a, tr := relayTestGateway(t, c, nil)
	forbidden := relayTestOnlyB(t, tr, b)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.URL+"/forward", strings.NewReader(fmt.Sprintf(`{%s,"url":"http://example.test","method":"POST","body":"one-write"}`, relayTestRoute(dynamic, b))))
	if err != nil {
		t.Fatal(err)
	}
	result := make(chan error, 1)
	go func() {
		res, err := a.Client().Do(req)
		if res != nil {
			res.Body.Close()
		}
		result <- err
	}()
	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("request did not reach B")
	}
	cancel()
	select {
	case err := <-result:
		if err == nil {
			t.Error("canceled client request succeeded")
		}
	case <-time.After(time.Second):
		t.Fatal("client cancellation stalled")
	}
	select {
	case <-canceled:
	case <-time.After(time.Second):
		t.Fatal("caller cancellation did not reach B")
	}
	if calls.Load() != 1 || forbidden.Load() != 0 {
		t.Fatalf("cancellation retried/fell back: B=%d forbidden=%d", calls.Load(), forbidden.Load())
	}
}

func TestRelayResponseRequestIDAndHopHeaders(t *testing.T) {
	relayResponseRequestIDAndHopHeaders(t, false)
}
func TestDynamicRelayResponseRequestIDAndHopHeaders(t *testing.T) {
	relayResponseRequestIDAndHopHeaders(t, true)
}
func relayResponseRequestIDAndHopHeaders(t *testing.T, dynamic bool) {
	b := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var input ForwardRequest
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Error(err)
		}
		if input.Relay != "" || input.RelayURL != "" || input.TimeoutMS <= 0 || input.TimeoutMS > 1000 || r.Header.Get("X-Suffer-Relay-Hop") != "1" {
			t.Errorf("bad B envelope/hop: %+v %v", input, r.Header)
		}
		writeJSON(w, 200, ForwardResponse{RequestID: "B-private-request-id", StatusCode: 307, Headers: http.Header{"Set-Cookie": {"a=1", "b=2"}, "Location": {"https://example.test/next"}, "Connection": {"X-Hop"}, "X-Hop": {"private"}, "X-Suffer-Relay-Hop": {"1"}}, Body: "redirect", BodyEncoding: "text"})
	}))
	defer b.Close()
	c := testConfig()
	if !dynamic {
		c.Relays = map[string]string{"b": b.URL + "/forward"}
	}
	a, _ := relayTestGateway(t, c, nil)
	status, out := forward(t, a, map[string]any{"relay": relayTestAlias(dynamic), "relay_url": relayTestURL(dynamic, b), "url": "http://example.test", "method": "GET", "timeout_ms": 1000})
	if status != 200 || out.StatusCode != 307 || out.RequestID == "" || out.RequestID == "B-private-request-id" || out.Headers.Get("X-Hop") != "" || out.Headers.Get("X-Suffer-Relay-Hop") != "" || len(out.Headers.Values("Set-Cookie")) != 2 {
		t.Fatalf("relay envelope changed/leaked: %d %+v", status, out)
	}
}

func relayTestAlias(dynamic bool) string {
	if dynamic {
		return ""
	}
	return "b"
}
func relayTestURL(dynamic bool, b *httptest.Server) string {
	if dynamic {
		return b.URL + "/forward"
	}
	return ""
}
func relayTestRoute(dynamic bool, b *httptest.Server) string {
	if dynamic {
		return fmt.Sprintf(`"relay_url":%q`, b.URL+"/forward")
	}
	return `"relay":"b"`
}
