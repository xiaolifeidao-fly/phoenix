package integration

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptrace"
	"os"
	"regexp"
	"slices"
	"strconv"
	"sync"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
)

const dyTraceHeader = "X-Blade-Trace-ID"

var dyTracePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,96}$`)

func isDYDebug(path string) bool {
	return path == dyVideoConvert || path == dyVideoWeb || path == dyVideoAPI || slices.Contains(dyDebugPaths, path)
}

// Correlation is always enabled; diagnostics are independently opt-in.
func beginDYDiagnostics(c *gin.Context, path string) (string, *dyDiagnostics) {
	if !isDYDebug(path) {
		return "", nil
	}
	id := c.GetHeader(dyTraceHeader)
	if !dyTracePattern.MatchString(id) {
		var bytes [16]byte
		if _, err := rand.Read(bytes[:]); err != nil {
			panic("trace ID entropy unavailable")
		}
		id = hex.EncodeToString(bytes[:])
	}
	c.Header(dyTraceHeader, id)
	enabled, _ := strconv.ParseBool(bladeSetting("BLADE_DY_DIAGNOSTICS"))
	if !enabled {
		return id, nil
	}
	hostname, _ := os.Hostname()
	d := &dyDiagnostics{id: id, hostname: hostname, method: c.Request.Method, path: path, start: time.Now(), stage: "received", ctx: c.Request.Context()}
	d.event("received", nil)
	return id, d
}

type dyDiagnostics struct {
	mu                                                           sync.Mutex
	id, hostname, method, path, host, stage, outcome, errorClass string
	start                                                        time.Time
	ctx                                                          context.Context
}

// All fields are bounded metadata. Never include error strings, headers, payloads,
// DNS answers, connection addresses, or a complete URL in diagnostics.
func (d *dyDiagnostics) event(stage string, extra map[string]any) {
	if d == nil {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.stage = stage
	fields := map[string]any{"trace_id": d.id, "pod_hostname": d.hostname, "service": "blade-dy", "method": d.method, "target_host": d.host, "target_path": d.path, "stage": stage, "elapsed_ms": time.Since(d.start).Milliseconds()}
	for k, v := range extra {
		fields[k] = v
	}
	raw, _ := json.Marshal(fields)
	log.Printf("[dy-bridge diagnostics] %s", raw)
}

func dyErrorClass(err error) string {
	if err == nil {
		return "none"
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "deadline_exceeded"
	}
	if errors.Is(err, context.Canceled) {
		return "canceled"
	}
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		return "timeout"
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return "dns_error"
	}
	if errors.Is(err, syscall.ECONNREFUSED) {
		return "connection_refused"
	}
	return "io_error"
}

func (d *dyDiagnostics) attach(req *http.Request, client *http.Client) *http.Request {
	if d == nil {
		return req
	}
	d.mu.Lock()
	d.host, d.path = req.URL.Host, req.URL.EscapedPath()
	d.mu.Unlock()
	fields := map[string]any{"client_timeout_ms": client.Timeout.Milliseconds(), "ctx_has_deadline": false}
	if deadline, ok := req.Context().Deadline(); ok {
		fields["ctx_has_deadline"] = true
		fields["ctx_deadline"] = deadline.UTC().Format(time.RFC3339Nano)
		fields["ctx_remaining_ms"] = time.Until(deadline).Milliseconds()
	}
	d.event("client_do_start", fields)
	trace := &httptrace.ClientTrace{
		DNSStart: func(httptrace.DNSStartInfo) { d.event("dns_start", nil) },
		DNSDone: func(i httptrace.DNSDoneInfo) {
			d.event("dns_done", map[string]any{"error_class": dyErrorClass(i.Err), "coalesced": i.Coalesced})
		},
		ConnectStart: func(_, _ string) { d.event("tcp_connect_start", nil) },
		ConnectDone: func(_, _ string, err error) {
			d.event("tcp_connect_done", map[string]any{"error_class": dyErrorClass(err)})
		},
		GotConn: func(i httptrace.GotConnInfo) {
			d.event("connection_acquired", map[string]any{"reused": i.Reused, "was_idle": i.WasIdle, "idle_ms": i.IdleTime.Milliseconds()})
		},
		TLSHandshakeStart: func() { d.event("tls_start", nil) },
		TLSHandshakeDone: func(_ tls.ConnectionState, err error) {
			d.event("tls_done", map[string]any{"error_class": dyErrorClass(err)})
		},
		GotFirstResponseByte: func() { d.event("first_response_byte", nil) },
	}
	return req.WithContext(httptrace.WithClientTrace(req.Context(), trace))
}

func (d *dyDiagnostics) result(outcome string, failure ...error) {
	if d != nil {
		d.mu.Lock()
		d.outcome = outcome
		if len(failure) > 0 {
			d.errorClass = dyErrorClass(failure[0])
		}
		d.mu.Unlock()
	}
}
func (d *dyDiagnostics) finish() {
	if d == nil {
		return
	}
	d.mu.Lock()
	stage, outcome, errorClass := d.stage, d.outcome, d.errorClass
	d.mu.Unlock()
	if outcome == "" {
		outcome = "setup_error"
	}
	if errorClass == "" {
		errorClass = "none"
	}
	d.event("finished", map[string]any{"end_stage": stage, "outcome": outcome, "error_class": errorClass, "context_error": dyErrorClass(d.ctx.Err()), "canceled": errors.Is(d.ctx.Err(), context.Canceled) || errorClass == "canceled", "timeout": errors.Is(d.ctx.Err(), context.DeadlineExceeded) || errorClass == "timeout" || errorClass == "deadline_exceeded"})
}

// Observe reads without replacing or closing the transport's response body.
// The original Body still owns connection draining/reuse and Close semantics.
type dyBodyReader struct {
	io.Reader
	bytes int64
	err   error
}

func (r *dyBodyReader) Read(p []byte) (int, error) {
	n, err := r.Reader.Read(p)
	r.bytes += int64(n)
	if err != nil && err != io.EOF {
		r.err = err
	}
	return n, err
}
