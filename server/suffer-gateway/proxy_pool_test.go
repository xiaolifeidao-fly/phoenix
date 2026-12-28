package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestProxyLeaseForward(t *testing.T) {
	for _, relay := range []bool{false, true} {
		t.Run(fmt.Sprint("relay=", relay), func(t *testing.T) {
			var hits atomic.Int32
			proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hits.Add(1)
				if r.Header.Get("Expire-At") != "" || r.URL.Host != "target.invalid" {
					t.Error("unexpected target metadata")
				}
				io.WriteString(w, r.RemoteAddr)
			}))
			defer proxy.Close()
			gateway := testGateway(t, testConfig())
			addr := proxy.Listener.Addr().(*net.TCPAddr)
			in := ForwardRequest{Method: "GET", URL: "http://target.invalid/", Proxy: &ForwardProxy{IP: addr.IP.String(), Port: addr.Port}}
			if relay {
				in.RelayURL = testGateway(t, testConfig()).URL + "/forward"
			}
			call := func() string {
				status, out := forward(t, gateway, in)
				if status != 200 || out.Body == "" {
					t.Fatalf("forward failed: %d", status)
				}
				return out.Body
			}
			if call() == call() {
				t.Error("legacy requests shared a connection")
			}
			in.Proxy.ExpireAt = time.Now().Add(time.Minute).Unix()
			first := call()
			if first != call() {
				t.Error("lease did not reuse connection")
			}
			in.Proxy.ExpireAt++
			if first == call() {
				t.Error("new lease inherited previous connection")
			}
			for _, expiry := range []int64{-1, time.Now().Unix() - 1, time.Now().UnixMilli()} {
				in.Proxy.ExpireAt = expiry
				if status, _ := forward(t, gateway, in); status != 400 {
					t.Errorf("invalid lease status %d", status)
				}
			}
			if hits.Load() != 5 {
				t.Errorf("unexpected upstream count %d", hits.Load())
			}
		})
	}
}

func TestPoolLimitsAndIsolation(t *testing.T) {
	p := newProxyPool(&http.Transport{}, 2)
	defer p.clear()
	until := time.Now().Add(time.Minute).Unix()
	get := func(raw string) *http.Transport {
		u, err := url.Parse(raw)
		if err != nil {
			t.Fatal(err)
		}
		tr, release := p.acquire(u, until)
		release(true)
		return tr
	}
	const a = "http://u:a@127.0.0.1:1"
	const b = "http://u:b@127.0.0.1:1"
	ta, tb := get(a), get(b)
	if ta == tb || get(a) != ta {
		t.Fatal("wrong credential isolation")
	}
	if ta.MaxIdleConns != 2 || ta.MaxIdleConnsPerHost != 2 || ta.IdleConnTimeout != 15*time.Second {
		t.Fatal("missing per-proxy bound")
	}
	get("socks5://u:a@127.0.0.1:1")
	if get(a) != ta {
		t.Error("recently used proxy was evicted")
	}
	replacement := get(b)
	if replacement == tb {
		t.Error("incorrect LRU eviction")
	}
	p.mu.Lock()
	if len(p.entries) != 2 || p.lru.Len() != 2 {
		t.Error("capacity exceeded")
	}
	p.entries[b].lastUsed = time.Now().Add(-time.Minute)
	p.mu.Unlock()
	if get(b) == replacement {
		t.Error("reused idle entry")
	}
	p = newProxyPool(&http.Transport{}, 0)
	defer p.clear()
	if get(a) == get(a) {
		t.Error("disabled cache reused transport")
	}
}

func TestProxyPoolSweepClosesIdle(t *testing.T) {
	closed := make(chan struct{}, 1)
	s := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "ok") }))
	s.Config.ConnState = func(c net.Conn, state http.ConnState) {
		if state == http.StateClosed {
			closed <- struct{}{}
		}
	}
	s.Start()
	defer s.Close()
	g := testGateway(t, testConfig())
	in := ForwardRequest{Method: "GET", URL: "http://target.invalid/", Proxy: &ForwardProxy{IP: "127.0.0.1", Port: s.Listener.Addr().(*net.TCPAddr).Port, ExpireAt: time.Now().Unix() + 2}}
	if status, _ := forward(t, g, in); status != 200 {
		t.Fatal(status)
	}
	select {
	case <-closed:
		if time.Now().Unix() < in.Proxy.ExpireAt {
			t.Error("closed before expiry")
		}
	case <-time.After(4 * time.Second):
		t.Error("expired idle connection left open without traffic")
	}
}

func TestPoolEvictionDuringRequest(t *testing.T) {
	ready, finish := make(chan struct{}), make(chan struct{})
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(ready)
		<-finish
		io.WriteString(w, "finished")
	}))
	defer proxy.Close()
	p := newProxyPool(&http.Transport{}, 1)
	defer p.clear()
	u, _ := url.Parse(proxy.URL)
	until := time.Now().Add(time.Minute).Unix()
	_, prime := p.acquire(u, until)
	prime(true)
	tr, release := p.acquire(u, until)
	defer release(true)
	done := make(chan error, 1)
	go func() {
		r, err := (&http.Client{Transport: tr, Timeout: 3 * time.Second}).Get("http://target.invalid/")
		if err == nil {
			defer r.Body.Close()
			var body []byte
			body, err = io.ReadAll(r.Body)
			if string(body) != "finished" {
				err = fmt.Errorf("incomplete response")
			}
		}
		done <- err
	}()
	select {
	case <-ready:
	case <-time.After(2 * time.Second):
		close(finish)
		t.Fatal("request did not start")
	}
	other, _ := url.Parse("http://127.0.0.1:1234")
	_, free := p.acquire(other, until)
	free(true)
	close(finish)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestConcurrentProxyPool(t *testing.T) {
	p := newProxyPool(&http.Transport{}, 8)
	defer p.clear()
	until := time.Now().Add(time.Minute).Unix()
	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func(k int) {
			defer wg.Done()
			for j := 0; j < 80; j++ {
				u, _ := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", 1+(j+k)%12))
				_, release := p.acquire(u, until)
				release(true)
			}
		}(i)
	}
	wg.Wait()
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.entries) != 8 || p.lru.Len() != 8 {
		t.Error("cache over capacity")
	}
}

type failedResponseWriter struct{ *httptest.ResponseRecorder }

func (failedResponseWriter) Write([]byte) (int, error) { return 0, io.ErrClosedPipe }

func TestProxyAdmissionRequiresSuccessfulResponse(t *testing.T) {
	unblock := make(chan struct{})
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/redirect":
			w.WriteHeader(302)
		case "/denied":
			w.WriteHeader(407)
		case "/busy":
			w.WriteHeader(503)
		case "/truncated":
			w.Header().Set("Content-Length", "10")
			io.WriteString(w, "short")
		case "/large":
			io.WriteString(w, "too large")
		case "/timeout":
			<-unblock
		default:
			w.WriteHeader(201)
			io.WriteString(w, "ok")
		}
	}))
	defer proxy.Close()
	defer close(unblock)
	cfg := testConfig()
	cfg.MaxResponseBytes = 8
	h, tr, err := newGateway(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	defer tr.CloseIdleConnections()
	px := &ForwardProxy{IP: "127.0.0.1", Port: proxy.Listener.Addr().(*net.TCPAddr).Port, ExpireAt: time.Now().Unix() + 60}
	for _, tc := range []struct {
		path                    string
		wantStatus, wantEntries int
	}{
		{"redirect", 200, 0}, {"denied", 200, 0}, {"busy", 200, 0},
		{"truncated", 502, 0}, {"large", 502, 0}, {"timeout", 504, 0},
		{"write-error", 200, 0}, {"success", 200, 1},
	} {
		t.Run(tc.path, func(t *testing.T) {
			input := ForwardRequest{URL: "http://target.invalid/" + tc.path, Method: "GET", Proxy: px}
			if tc.path == "timeout" {
				input.TimeoutMS = 50
			}
			data, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			rec := httptest.NewRecorder()
			var w http.ResponseWriter = rec
			if tc.path == "write-error" {
				w = failedResponseWriter{rec}
			}
			h.ServeHTTP(w, httptest.NewRequest("POST", "/forward", bytes.NewReader(data)))
			if rec.Code != tc.wantStatus {
				t.Fatalf("outer status %d, want %d", rec.Code, tc.wantStatus)
			}
			p := tr.proxies
			p.mu.Lock()
			defer p.mu.Unlock()
			if len(p.entries) != tc.wantEntries || p.lru.Len() != tc.wantEntries {
				t.Fatalf("cached %d entries after %s, want %d", len(p.entries), tc.path, tc.wantEntries)
			}
		})
	}
}

func TestProxyAdmissionDoesNotEvictOnFailure(t *testing.T) {
	p := newProxyPool(&http.Transport{}, 1)
	defer p.clear()
	a, _ := url.Parse("http://127.0.0.1:9011")
	b, _ := url.Parse("http://127.0.0.1:9012")
	exp := time.Now().Unix() + 60
	old, finish := p.acquire(a, exp)
	finish(true)
	p.mu.Lock()
	stamp := p.entries[a.String()].lastUsed
	p.mu.Unlock()
	_, failed := p.acquire(b, exp)
	_, renew := p.acquire(a, exp+1)
	_, hit := p.acquire(a, exp)
	hit(false)
	failed(false)
	renew(false)
	p.mu.Lock()
	defer p.mu.Unlock()
	if e := p.entries[a.String()]; e == nil || e.transport != old || e.lastUsed != stamp || len(p.entries) != 1 {
		t.Error("failed request evicted or refreshed the validated entry")
	}
}

func TestConcurrentFirstResponses(t *testing.T) {
	p := newProxyPool(&http.Transport{}, 1)
	defer p.clear()
	u, _ := url.Parse("http://127.0.0.1:9013")
	exp := time.Now().Unix() + 60
	a, slow := p.acquire(u, exp)
	b, fast := p.acquire(u, exp)
	_, failed := p.acquire(u, exp)
	if a == b || len(p.entries) != 0 || p.lru.Len() != 0 {
		t.Fatal("unverified connection shared before first response")
	}
	fast(true)
	failed(false)
	slow(true)
	got, done := p.acquire(u, exp)
	if got != b {
		t.Error("late response displaced first success")
	}
	done(true)
	_, stale := p.acquire(u, exp+1)
	newest, ready := p.acquire(u, exp+2)
	ready(true)
	stale(true)
	got, done = p.acquire(u, exp+2)
	if got != newest {
		t.Error("older lease replaced a newer one")
	}
	done(true)
}
