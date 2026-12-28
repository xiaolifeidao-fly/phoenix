package main

import (
	"container/list"
	"context"
	"net/http"
	"net/url"
	"sync"
	"sync/atomic"
	"time"
)

const (
	proxyIdleTimeout = 15 * time.Second
	proxyIdleLimit   = 2
)

type gatewayTransport struct {
	*http.Transport
	proxies *proxyPool
}

func (g *gatewayTransport) CloseIdleConnections() {
	g.proxies.clear()
	g.Transport.CloseIdleConnections()
}

// Never capture a particular request in the pooled transport's callback.
type connectStatusKey struct{}

func proxyConnectResponse(ctx context.Context, _ *url.URL, _ *http.Request, response *http.Response) error {
	if status, ok := ctx.Value(connectStatusKey{}).(*atomic.Int32); ok {
		status.Store(int32(response.StatusCode))
	}
	return nil
}

type proxyEntry struct {
	key       string // canonical proxy URL including credentials; never logged
	expires   int64
	lastUsed  time.Time
	transport *http.Transport
	element   *list.Element // nil after eviction
	active    int
}

// Each transport belongs to one proxy lease. net/http partitions its HTTPS
// tunnels by destination. A single timer sweeps only while the cache is populated.
type proxyPool struct {
	base    *http.Transport
	limit   int
	mu      sync.Mutex
	entries map[string]*proxyEntry
	lru     list.List
	timer   *time.Timer
}

func newProxyPool(base *http.Transport, limit int) *proxyPool {
	return &proxyPool{base: base, limit: limit, entries: make(map[string]*proxyEntry)}
}

func (p *proxyPool) newTransport(u *url.URL) *http.Transport {
	tr := p.base.Clone()
	tr.Proxy = http.ProxyURL(u)
	tr.OnProxyConnectResponse = proxyConnectResponse
	return tr
}

// A miss gets a private transport. Only a complete successful exchange can
// publish it to other requests or displace a previously validated proxy.
func (p *proxyPool) acquire(u *url.URL, expires int64) (*http.Transport, func(bool)) {
	if expires == 0 || p.limit == 0 {
		if expires != 0 && expires <= time.Now().Unix() {
			return nil, nil
		}
		tr := p.newTransport(u)
		return tr, func(bool) { tr.CloseIdleConnections() }
	}

	key := u.String()
	p.mu.Lock()
	now := time.Now()
	if expires <= now.Unix() {
		p.mu.Unlock()
		return nil, nil
	}
	if e := p.entries[key]; e != nil && e.expires == expires && !e.idle(now) {
		e.active++
		p.mu.Unlock()
		return e.transport, func(ok bool) { p.release(e, ok) }
	}
	p.mu.Unlock()

	tr := p.newTransport(u)
	tr.MaxIdleConns = proxyIdleLimit
	tr.MaxIdleConnsPerHost = proxyIdleLimit
	tr.IdleConnTimeout = proxyIdleTimeout
	return tr, func(ok bool) {
		if !ok || !p.admit(key, expires, tr) {
			tr.CloseIdleConnections()
		}
	}
}

// Simultaneous first requests may finish in any order. Keep the first valid
// transport for a lease and never replace a newer lease with a late response.
func (p *proxyPool) admit(key string, expires int64, tr *http.Transport) bool {
	p.mu.Lock()
	now := time.Now()
	current := p.entries[key]
	if expires <= now.Unix() || (current != nil && current.expires >= expires && !current.idle(now)) {
		p.mu.Unlock()
		return false
	}
	var retired *http.Transport
	if current != nil {
		retired = p.remove(current)
	} else if len(p.entries) >= p.limit {
		retired = p.remove(p.lru.Back().Value.(*proxyEntry))
	}
	e := &proxyEntry{key: key, expires: expires, lastUsed: now, transport: tr}
	e.element = p.lru.PushFront(e)
	p.entries[key] = e
	if p.timer == nil {
		p.timer = time.AfterFunc(time.Second, p.sweep)
	}
	p.mu.Unlock()
	if retired != nil {
		retired.CloseIdleConnections()
	}
	return true
}

func (e *proxyEntry) idle(now time.Time) bool {
	return e.active == 0 && now.Sub(e.lastUsed) >= proxyIdleTimeout
}

func (p *proxyPool) release(e *proxyEntry, ok bool) {
	p.mu.Lock()
	e.active--
	now := time.Now()
	if e.element != nil {
		if e.expires <= now.Unix() || (!ok && e.idle(now)) {
			p.remove(e)
		} else if ok {
			e.lastUsed = now
			p.lru.MoveToFront(e.element)
		}
	}
	retired := e.element == nil
	p.mu.Unlock()
	if retired {
		e.transport.CloseIdleConnections()
	}
}

// Caller holds mu. Close outside mu so slow socket shutdown cannot block lookup.
func (p *proxyPool) remove(e *proxyEntry) *http.Transport {
	delete(p.entries, e.key)
	p.lru.Remove(e.element)
	e.element = nil
	return e.transport
}

func (p *proxyPool) sweep() {
	p.mu.Lock()
	var retired []*http.Transport
	now := time.Now()
	for _, e := range p.entries {
		if e.expires <= now.Unix() || e.idle(now) {
			retired = append(retired, p.remove(e))
		}
	}
	if len(p.entries) != 0 {
		p.timer = time.AfterFunc(time.Second, p.sweep)
	} else {
		p.timer = nil
	}
	p.mu.Unlock()
	for _, tr := range retired {
		tr.CloseIdleConnections()
	}
}

func (p *proxyPool) clear() {
	p.mu.Lock()
	var retired []*http.Transport
	for _, e := range p.entries {
		retired = append(retired, p.remove(e))
	}
	p.mu.Unlock()
	for _, tr := range retired {
		tr.CloseIdleConnections()
	}
}
