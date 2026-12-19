package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const origin = "https://hrms.example"

func opts(ready func(context.Context) error, routes func(chi.Router)) Options {
	return Options{PublicOrigin: origin, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Ready: ready, API: routes}
}

func get(h http.Handler, method, path string, set func(*http.Request)) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, nil)
	if set != nil {
		set(r)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func problemCode(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	if ct := w.Header().Get("Content-Type"); ct != "application/problem+json" {
		t.Fatalf("content type %q, body %s", ct, w.Body)
	}
	var p struct{ Code, RequestID string }
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil || p.RequestID == "" {
		t.Fatalf("problem %s: %v", w.Body, err)
	}
	return p.Code
}

func TestServerTimeoutsAreBounded(t *testing.T) {
	s := New("127.0.0.1:0", opts(nil, nil))
	if s.ReadHeaderTimeout <= 0 || s.ReadTimeout <= 0 || s.WriteTimeout <= 0 || s.IdleTimeout <= 0 || s.MaxHeaderBytes <= 0 || s.MaxHeaderBytes > 1<<20 {
		t.Fatalf("unbounded server: %+v", s)
	}
	if s.ErrorLog == nil {
		t.Fatal("net/http errors must go to the structured log")
	}
}

func TestLiveness(t *testing.T) {
	w := get(Handler(opts(nil, nil)), http.MethodGet, "/healthz/live", nil)
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"status":"ok"}` || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("live: %d %q %v", w.Code, w.Body, w.Header())
	}
}

func TestReadinessReflectsDependenciesWithoutDetail(t *testing.T) {
	var fail atomic.Bool
	h := Handler(opts(func(context.Context) error {
		if fail.Load() {
			return errors.New("dial tcp 10.0.0.5:5432: connection refused (password authentication failed for user acube_app)")
		}
		return nil
	}, nil))
	if w := get(h, http.MethodGet, "/healthz/ready", nil); w.Code != 200 {
		t.Fatalf("ready: %d", w.Code)
	}
	fail.Store(true)
	w := get(h, http.MethodGet, "/healthz/ready", nil)
	if w.Code != 503 || problemCode(t, w) != "unavailable" {
		t.Fatalf("not ready: %d %s", w.Code, w.Body)
	}
	if strings.Contains(w.Body.String(), "10.0.0.5") || strings.Contains(w.Body.String(), "acube_app") {
		t.Fatalf("readiness leaks the cause: %s", w.Body)
	}
}

func TestReadinessCheckIsTimeBounded(t *testing.T) {
	h := Handler(opts(func(ctx context.Context) error {
		if _, ok := ctx.Deadline(); !ok {
			return errors.New("no deadline")
		}
		return nil
	}, nil))
	if w := get(h, http.MethodGet, "/healthz/ready", nil); w.Code != 200 {
		t.Fatalf("the readiness check must run with a deadline: %d", w.Code)
	}
}

func TestEveryResponseCarriesTheChain(t *testing.T) {
	h := Handler(opts(nil, func(r chi.Router) {
		r.Get("/ping", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
		r.Get("/boom", func(w http.ResponseWriter, r *http.Request) { panic("secret-in-panic") })
	}))
	for _, path := range []string{"/healthz/live", "/api/v1/ping", "/api/v1/boom", "/nope", "/api/v1/nope"} {
		w := get(h, http.MethodGet, path, func(r *http.Request) { r.Header.Set("X-Request-Id", "client-chosen") })
		id := w.Header().Get("X-Request-Id")
		if len(id) != 26 || id == "client-chosen" {
			t.Errorf("%s: request ID %q", path, id)
		}
		if w.Header().Get("X-Content-Type-Options") != "nosniff" || w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Errorf("%s: headers %v", path, w.Header())
		}
	}
	w := get(h, http.MethodGet, "/api/v1/boom", nil)
	if w.Code != 500 || problemCode(t, w) != "internal_error" || strings.Contains(w.Body.String(), "secret-in-panic") {
		t.Fatalf("panic: %d %s", w.Code, w.Body)
	}
}

func TestUnknownRoutesAndMethodsAreProblem404(t *testing.T) {
	h := Handler(opts(nil, func(r chi.Router) {
		r.Get("/ping", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	}))
	for _, c := range []struct{ method, path string }{
		{http.MethodGet, "/nope"}, {http.MethodGet, "/api/v1/nope"}, {http.MethodDelete, "/api/v1/ping"}, {http.MethodPost, "/healthz/live"},
	} {
		w := get(h, c.method, c.path, func(r *http.Request) { r.Header.Set("Origin", origin) })
		if w.Code != 404 || problemCode(t, w) != "not_found" {
			t.Errorf("%s %s: %d %s", c.method, c.path, w.Code, w.Body)
		}
	}
}

func TestAPIRoutesRequireTheOrigin(t *testing.T) {
	var hits atomic.Int32
	h := Handler(opts(nil, func(r chi.Router) {
		r.Post("/thing", func(w http.ResponseWriter, r *http.Request) { hits.Add(1); w.WriteHeader(204) })
	}))
	if w := get(h, http.MethodPost, "/api/v1/thing", func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }); w.Code != 403 {
		t.Fatalf("cross-origin POST: %d", w.Code)
	}
	if hits.Load() != 0 {
		t.Fatal("the handler ran for a cross-origin request")
	}
	if w := get(h, http.MethodPost, "/api/v1/thing", func(r *http.Request) { r.Header.Set("Origin", origin) }); w.Code != 204 {
		t.Fatalf("same-origin POST: %d", w.Code)
	}
}

func TestAccessLogHasNoQueryString(t *testing.T) {
	var logs bytes.Buffer
	o := opts(nil, nil)
	o.Log = slog.New(slog.NewJSONHandler(&logs, nil))
	get(Handler(o), http.MethodGet, "/healthz/live?token=abc123secret", nil)
	if !strings.Contains(logs.String(), "/healthz/live") || strings.Contains(logs.String(), "abc123secret") {
		t.Fatalf("access log: %s", logs.String())
	}
}

func TestRunShutsDownGracefully(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	o := opts(nil, func(r chi.Router) {
		r.Get("/slow", func(w http.ResponseWriter, r *http.Request) {
			close(started)
			<-release
			w.WriteHeader(204)
		})
	})
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	srv := New(ln.Addr().String(), o)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- Run(ctx, srv, ln, 5*time.Second) }()

	got := make(chan int, 1)
	go func() {
		resp, err := http.Get("http://" + ln.Addr().String() + "/api/v1/slow")
		if err != nil {
			got <- -1
			return
		}
		resp.Body.Close()
		got <- resp.StatusCode
	}()
	<-started
	cancel() // a signal arrives while a request is in flight
	time.Sleep(50 * time.Millisecond)
	if _, err := net.DialTimeout("tcp", ln.Addr().String(), 200*time.Millisecond); err == nil {
		t.Error("the listener still accepts connections after shutdown began")
	}
	close(release)
	if code := <-got; code != 204 {
		t.Fatalf("the in-flight request was cut off: %d", code)
	}
	if err := <-done; err != nil {
		t.Fatalf("Run = %v, want nil after a graceful shutdown", err)
	}
}

func TestRunGivesUpAfterTheGracePeriod(t *testing.T) {
	block := make(chan struct{})
	defer close(block)
	started := make(chan struct{})
	o := opts(nil, func(r chi.Router) {
		r.Get("/stuck", func(w http.ResponseWriter, r *http.Request) { close(started); <-block })
	})
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	srv := New(ln.Addr().String(), o)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- Run(ctx, srv, ln, 100*time.Millisecond) }()
	go http.Get("http://" + ln.Addr().String() + "/api/v1/stuck")
	<-started
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("Run = %v, want DeadlineExceeded", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Run did not give up after the grace period")
	}
}

// refundCounter is a ratelimit.Counter that records hits and refunds.
type refundCounter struct{ hits, refunds atomic.Int32 }

func (c *refundCounter) Hit(context.Context, [32]byte, time.Duration) (int, time.Time, error) {
	return int(c.hits.Add(1)), time.Now().Add(time.Minute), nil
}

func (c *refundCounter) Refund(context.Context, [32]byte, time.Time) error {
	c.refunds.Add(1)
	return nil
}

// KL-35, KL-50, KL-54 (Z-04): every API request carries a ledger, and when it ends the attempts
// it reserved under failure-only limits are refunded unless kept as failures, even after a panic.
func TestAPIRequestsSettleTheirLimitReservations(t *testing.T) {
	c := &refundCounter{}
	l := ratelimit.New(bytes.Repeat([]byte{3}, 32), c)
	p := ratelimit.Policy{Name: "sign-in", Rule: "f", Limit: 5, Window: time.Minute, Counting: ratelimit.FailuresOnly}
	h := Handler(opts(nil, func(r chi.Router) {
		r.Get("/ok", func(w http.ResponseWriter, r *http.Request) {
			if d, err := l.Blocked(r.Context(), p, "x"); err != nil || !d.Allowed {
				t.Errorf("%+v %v", d, err)
			}
			w.WriteHeader(http.StatusNoContent)
		})
		r.Get("/fail", func(w http.ResponseWriter, r *http.Request) {
			_, _ = l.Blocked(r.Context(), p, "x")
			_ = l.Fail(r.Context(), p, "x")
			w.WriteHeader(http.StatusUnauthorized)
		})
		r.Get("/panic", func(w http.ResponseWriter, r *http.Request) {
			_, _ = l.Blocked(r.Context(), p, "x")
			panic("boom")
		})
	}))
	get(h, http.MethodGet, "/api/v1/ok", nil)
	if c.hits.Load() != 1 || c.refunds.Load() != 1 {
		t.Fatalf("a success: hits %d refunds %d", c.hits.Load(), c.refunds.Load())
	}
	get(h, http.MethodGet, "/api/v1/fail", nil)
	if c.hits.Load() != 2 || c.refunds.Load() != 1 {
		t.Fatalf("a failure: hits %d refunds %d", c.hits.Load(), c.refunds.Load())
	}
	get(h, http.MethodGet, "/api/v1/panic", nil)
	if c.hits.Load() != 3 || c.refunds.Load() != 2 {
		t.Fatalf("a panic: hits %d refunds %d", c.hits.Load(), c.refunds.Load())
	}
}
