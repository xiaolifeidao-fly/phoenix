package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const relayHopHeader = "X-Suffer-Relay-Hop"

// JSON text can escape each raw byte to six bytes. Bound metadata separately,
// and also cap the complete envelope independently of configurable body limits.
const maxRelayEnvelopeBytes int64 = 128 << 20

// Validate both legacy configuration aliases and request-scoped destinations.
// Errors are fixed text: endpoint may contain credentials or other secrets.
func validateRelayURL(endpoint string) error {
	invalid := func() error { return fmt.Errorf("invalid relay URL") }
	u, err := url.Parse(endpoint)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.Opaque != "" || strings.Contains(endpoint, "#") || u.RawQuery != "" || u.ForceQuery || u.Path != "/forward" || u.RawPath != "" {
		return invalid()
	}
	host := u.Hostname()
	if ip, err := netip.ParseAddr(host); err == nil {
		if ip.Zone() != "" || (ip.Is6() && !strings.HasPrefix(u.Host, "[")) {
			return invalid()
		}
	} else if len(strings.TrimSuffix(host, ".")) > 253 || !proxyHostname.MatchString(host) || strings.ContainsAny(u.Host, "[]") {
		return invalid()
	}
	if strings.HasSuffix(u.Host, ":") {
		return invalid()
	}
	if port := u.Port(); port != "" {
		number, err := strconv.Atoi(port)
		if err != nil || number < 1 || number > 65535 {
			return invalid()
		}
	}
	if _, err := http.NewRequest(http.MethodPost, endpoint, nil); err != nil {
		return invalid()
	}
	return nil
}

func validateRelays(config map[string]string) (map[string]string, error) {
	relays := make(map[string]string, len(config))
	for alias, endpoint := range config {
		if alias == "" || strings.TrimSpace(alias) != alias || validateRelayURL(endpoint) != nil {
			return nil, fmt.Errorf("invalid relay configuration")
		}
		relays[alias] = endpoint
	}
	return relays, nil
}

func relayForward(ctx context.Context, client *http.Client, endpoint string, input ForwardRequest, maxBody int64) (ForwardResponse, int, string) {
	failure := func(status int, code string) (ForwardResponse, int, string) { return ForwardResponse{}, status, code }
	input.Relay = ""
	input.RelayURL = ""
	if deadline, ok := ctx.Deadline(); ok {
		input.TimeoutMS = time.Until(deadline).Milliseconds()
		if input.TimeoutMS < 1 {
			return failure(504, "relay_timeout")
		}
	}
	// Preserve the raw JSON body, including whitespace and absent vs null. The
	// normal json.Marshaler compacts RawMessage and changes a raw target body.
	rawBody := input.Body
	input.Body = nil
	payload, err := json.Marshal(input)
	if err != nil {
		return failure(502, "relay_error")
	}
	if len(rawBody) == 0 {
		payload = bytes.Replace(payload, []byte(`,"body":null`), nil, 1)
	} else {
		payload = bytes.Replace(payload, []byte(`"body":null`), append([]byte(`"body":`), rawBody...), 1)
	}
	out, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return failure(502, "relay_error")
	}
	out.GetBody = nil // Never replay writes on a stale keepalive connection.
	out.Header.Set("Content-Type", "application/json")
	out.Header.Set(relayHopHeader, "1")
	up, err := client.Do(out)
	if err != nil {
		if ctx.Err() != nil || upstreamFailureMessage(err) == "upstream request timed out" {
			return failure(504, "relay_timeout")
		}
		return failure(502, "relay_error")
	}
	defer up.Body.Close()
	if up.StatusCode != http.StatusOK {
		if up.StatusCode == http.StatusGatewayTimeout {
			return failure(504, "relay_timeout")
		}
		return failure(502, "relay_error")
	}
	limit := maxBody*6 + (1 << 20)
	if limit > maxRelayEnvelopeBytes {
		limit = maxRelayEnvelopeBytes
	}
	data, err := io.ReadAll(io.LimitReader(up.Body, limit+1))
	if err != nil {
		if ctx.Err() != nil {
			return failure(504, "relay_timeout")
		}
		return failure(502, "relay_error")
	}
	if int64(len(data)) > limit {
		return failure(502, "relay_response_too_large")
	}
	if !utf8.Valid(data) {
		return failure(502, "invalid_relay_response")
	}
	var wire struct {
		RequestID    *string      `json:"request_id"`
		StatusCode   *int         `json:"status_code"`
		Headers      *http.Header `json:"headers"`
		Body         *string      `json:"body"`
		BodyEncoding *string      `json:"body_encoding"`
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if d.Decode(&wire) != nil || d.Decode(new(any)) != io.EOF || wire.RequestID == nil || *wire.RequestID == "" || wire.StatusCode == nil || *wire.StatusCode < 100 || *wire.StatusCode > 599 || wire.Headers == nil || wire.Body == nil || wire.BodyEncoding == nil {
		return failure(502, "invalid_relay_response")
	}
	output := ForwardResponse{RequestID: *wire.RequestID, StatusCode: *wire.StatusCode, Headers: *wire.Headers, Body: *wire.Body, BodyEncoding: *wire.BodyEncoding}
	var decodedSize int64
	switch output.BodyEncoding {
	case "text":
		if !utf8.ValidString(output.Body) {
			return failure(502, "invalid_relay_response")
		}
		decodedSize = int64(len(output.Body))
	case "base64":
		// Count via a bounded stream, rather than allocate a second large body.
		decodedSize, err = io.Copy(io.Discard, io.LimitReader(base64.NewDecoder(base64.StdEncoding, strings.NewReader(output.Body)), maxBody+1))
		if err != nil {
			return failure(502, "invalid_relay_response")
		}
	default:
		return failure(502, "invalid_relay_response")
	}
	if decodedSize > maxBody {
		return failure(502, "response_too_large")
	}
	stripHopHeaders(output.Headers)
	return output, 200, ""
}
