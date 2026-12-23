package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestDynamicRelayRequestScopedRouting(t *testing.T) {
	var b1Calls, b2Calls, originCalls atomic.Int32
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { originCalls.Add(1); io.WriteString(w, "origin") }))
	defer origin.Close()
	makeB := func(calls *atomic.Int32) *httptest.Server {
		b, _ := relayTestGateway(t, testConfig(), nil)
		handler := b.Config.Handler
		b.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls.Add(1); handler.ServeHTTP(w, r) })
		return b
	}
	b1, b2 := makeB(&b1Calls), makeB(&b2Calls)
	c := testConfig()
	var logs bytes.Buffer
	a, transport := relayTestGateway(t, c, &logs)
	for _, b := range []*httptest.Server{b1, b2, b1} {
		status, out := forward(t, a, ForwardRequest{RelayURL: b.URL + "/forward", URL: origin.URL, Method: "GET"})
		if status != 200 || out.Body != "origin" {
			t.Fatalf("dynamic route failed: %d %+v", status, out)
		}
	}
	for _, route := range []string{"", `,"relay":"","relay_url":""`} {
		status, data := relayTestRaw(t, a, fmt.Sprintf(`{"url":%q,"method":"GET"%s}`, origin.URL, route), nil)
		if status != 200 {
			t.Fatalf("direct after dynamic: %d %s", status, data)
		}
	}
	if b1Calls.Load() != 2 || b2Calls.Load() != 1 || originCalls.Load() != 5 || len(c.Relays) != 0 {
		t.Fatalf("route persisted: B1=%d B2=%d origin=%d config=%v", b1Calls.Load(), b2Calls.Load(), originCalls.Load(), c.Relays)
	}
	// Dynamic routing never mutates a gateway-level proxy or destination setting.
	if transport.Proxy != nil {
		t.Fatal("request mutated shared transport proxy")
	}
	if strings.Contains(logs.String(), b1.URL) || strings.Contains(logs.String(), b2.URL) {
		t.Fatal("relay URL logged")
	}
	status, data := relayTestRaw(t, a, fmt.Sprintf(`{"relay":"unknown","url":%q,"method":"GET"}`, origin.URL), nil)
	if status != 400 || !bytes.Contains(data, []byte(`"invalid_relay"`)) {
		t.Fatalf("unknown alias: %d %s", status, data)
	}
}

func TestDynamicRelayValidationAndHop(t *testing.T) {
	a, _ := relayTestGateway(t, testConfig(), nil)
	for _, endpoint := range []string{
		"ftp://localhost/forward", "/forward", "http://localhost", "http://localhost/forward/",
		"http://user:secret@localhost/forward", "http://localhost/forward?secret=1", "http://localhost/forward?",
		"http://localhost/forward#secret", "http://localhost/forward#", "http://localhost/%66orward", "http://localhost:bad/forward",
		"http://localhost:0/forward", "http://localhost:65536/forward", "http://localhost:/forward", "http://localhost:-1/forward",
		"http://localhost:+80/forward", "http://2001:db8::1/forward", "http://[bad]/forward", "http:opaque", "http://bad host/forward",
	} {
		if validateRelayURL(endpoint) == nil {
			t.Errorf("validator accepted %q", endpoint)
		}
		status, data := relayTestRaw(t, a, fmt.Sprintf(`{"relay_url":%q,"url":"http://example.test","method":"GET"}`, endpoint), nil)
		if status != 400 || !bytes.Contains(data, []byte(`"invalid_relay"`)) || bytes.Contains(data, []byte("secret")) || bytes.Contains(data, []byte(endpoint)) {
			t.Errorf("invalid route: %d %s", status, data)
		}
	}
	for _, endpoint := range []string{"http://localhost/forward", "https://localhost/forward", "http://127.0.0.1:1/forward", "https://[::1]:65535/forward"} {
		if err := validateRelayURL(endpoint); err != nil {
			t.Errorf("valid endpoint rejected: %s: %v", endpoint, err)
		}
	}
	status, data := relayTestRaw(t, a, fmt.Sprintf(`{"relay":"unknown","relay_url":%q,"url":"http://example.test","method":"GET"}`, a.URL+"/forward"), nil)
	if status != 400 || !bytes.Contains(data, []byte("provide only one")) {
		t.Fatalf("conflict: %d %s", status, data)
	}
	for _, values := range [][]string{{"1"}, {"2"}, {"1", "1"}, {"1, 1"}, {""}} {
		status, data := relayTestRaw(t, a, fmt.Sprintf(`{"relay_url":%q,"url":"http://example.test","method":"GET"}`, a.URL+"/forward"), http.Header{relayHopHeader: values})
		if status != 400 || !bytes.Contains(data, []byte(`"invalid_relay_hop"`)) {
			t.Errorf("hop with route: %v %d %s", values, status, data)
		}
	}
	for _, values := range [][]string{{"2"}, {"1", "1"}, {"1, 1"}, {""}} {
		status, data := relayTestRaw(t, a, `{"url":"http://example.test","method":"GET"}`, http.Header{relayHopHeader: values})
		if status != 400 || !bytes.Contains(data, []byte(`"invalid_relay_hop"`)) {
			t.Errorf("invalid outer hop: %v %d %s", values, status, data)
		}
	}
}

func TestDynamicRelaySelfLoopTerminates(t *testing.T) {
	var origins atomic.Int32
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { origins.Add(1); io.WriteString(w, "once") }))
	defer origin.Close()
	a, _ := relayTestGateway(t, testConfig(), nil)
	status, out := forward(t, a, ForwardRequest{RelayURL: a.URL + "/forward", URL: origin.URL, Method: "GET", TimeoutMS: 1000})
	if status != 200 || out.Body != "once" || origins.Load() != 1 {
		t.Fatalf("self route failed to terminate: %d %+v origins=%d", status, out, origins.Load())
	}
}
