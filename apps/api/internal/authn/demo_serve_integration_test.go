//go:build integration

package authn

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"sync"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/mailer"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// TestServeDemo serves the real API for manual testing on this machine (pnpm demo, which
// runs scripts/demo.mjs): a fresh copy of the synthetic test database, the fixture users
// with a known password, and the real outbox mailer with a console sender, so password
// reset links appear in the terminal. It runs only when ACUBE_DEMO_API_ADDR is set,
// listens on loopback only, and stops on Ctrl+C, on the launcher's shutdown call or after
// ACUBE_DEMO_TTL (default 8 hours); the database is then dropped as after any test. Test
// infrastructure only: none of this is compiled into the API.
func TestServeDemo(t *testing.T) {
	addr := os.Getenv("ACUBE_DEMO_API_ADDR")
	if addr == "" {
		t.Skip("ACUBE_DEMO_API_ADDR is not set")
	}
	cfg := serveConfig(t, addr, os.Getenv("ACUBE_DEMO_ORIGIN"), os.Getenv("ACUBE_DEMO_SHUTDOWN_TOKEN"), os.Getenv("ACUBE_DEMO_TTL"), 8*time.Hour)
	e := newEnvFor(t, cfg.origin)
	dec, err := mailer.NewPGPDecrypter(e.mailerKey())
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	m := &mailer.Mailer{
		Store:     mailer.NewPGStore(e.d.Pool(t, testdb.Mailer)),
		Decrypter: dec,
		Sender:    &consoleSender{origin: cfg.origin, out: os.Stdout},
		Log:       slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	mailed := make(chan struct{})
	go func() { defer close(mailed); _ = m.Run(ctx, time.Second) }()
	// Registered after the database's cleanup, so it runs first: the mailer lets go of its
	// connections before the database is dropped, even when serving fails (M5).
	t.Cleanup(func() { cancel(); <-mailed })
	serveUntilStopped(t, e, cfg)
}

// serveOptions are the checked settings shared by the browser-test and demo servers.
type serveOptions struct {
	addr, origin, secret string
	ttl                  time.Duration
	// interrupted is armed before the database exists, so Ctrl+C during setup still ends
	// the test normally and its cleanups drop the database (M5).
	interrupted chan os.Signal
}

func serveConfig(t *testing.T, addr, origin, secret, ttlText string, ttl time.Duration) serveOptions {
	t.Helper()
	host, _, err := net.SplitHostPort(addr)
	if err != nil || host != "127.0.0.1" {
		t.Fatalf("the API address must be 127.0.0.1:<port>, got %q", addr)
	}
	if origin == "" {
		t.Fatal("the web origin is not set")
	}
	if len(secret) < 16 {
		t.Fatal("the shutdown token must be set (at least 16 characters)")
	}
	if ttlText != "" {
		if ttl, err = time.ParseDuration(ttlText); err != nil {
			t.Fatalf("time limit: %v", err)
		}
	}
	if ttl <= 0 {
		t.Fatalf("time limit must be positive, got %v", ttl)
	}
	interrupted := make(chan os.Signal, 1)
	signal.Notify(interrupted, os.Interrupt)
	t.Cleanup(func() { signal.Stop(interrupted) })
	return serveOptions{addr: addr, origin: origin, secret: secret, ttl: ttl, interrupted: interrupted}
}

// serveUntilStopped serves e's API on the loopback address until the shutdown call with the
// secret, an interrupt (Ctrl+C) or the time limit, then returns so the test's cleanups drop
// the database.
func serveUntilStopped(t *testing.T, e *env, o serveOptions) {
	t.Helper()
	stop := make(chan struct{})
	var once sync.Once
	mux := http.NewServeMux()
	mux.HandleFunc("POST /__e2e/shutdown", func(w http.ResponseWriter, r *http.Request) {
		// A page in the developer's browser could post here; only the launcher knows the secret.
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-E2E-Shutdown")), []byte(o.secret)) != 1 {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		once.Do(func() { close(stop) })
	})
	mux.Handle("/", e.h)

	ln, err := net.Listen("tcp", o.addr)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	served := make(chan error, 1)
	go func() { served <- srv.Serve(ln) }()
	t.Logf("serving the API on http://%s (origin %s)", o.addr, o.origin)

	select {
	case <-stop:
	case <-o.interrupted: // Ctrl+C reaches every process in the console
		t.Log("interrupted")
	case <-time.After(o.ttl):
		t.Log("time limit reached")
	case err := <-served:
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		t.Log(err)
	}
	if err := <-served; err != nil && !errors.Is(err, http.ErrServerClosed) {
		t.Log(err)
	}
}

// consoleSender is the demo's email provider: it prints a password reset email as its link
// on the web origin, and any other email as its kind and recipient only (those screens do
// not exist yet, so their links would lead nowhere).
type consoleSender struct {
	origin string
	out    io.Writer
	mu     sync.Mutex
	n      int
}

func (s *consoleSender) Send(_ context.Context, m email.Message) (email.Result, error) {
	if err := m.Validate(); err != nil {
		return email.Result{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.n++
	line := fmt.Sprintf("%s for %s (no demo screen yet)", m.Template, m.To.Email)
	if m.Template == "password_reset" {
		line = fmt.Sprintf("password reset for %s: %s/reset-password#token=%s", m.To.Email, s.origin, url.QueryEscape(m.Data["token"]))
	}
	if _, err := fmt.Fprintf(s.out, "[demo email] %s\n", line); err != nil {
		return email.Result{}, err
	}
	return email.Result{ProviderMessageID: fmt.Sprintf("console-%d", s.n), Status: email.StatusAccepted}, nil
}

// unescapeFragment reads a token back from a printed link.
func unescapeFragment(t *testing.T, s string) string {
	t.Helper()
	v, err := url.QueryUnescape(s)
	if err != nil {
		t.Fatal(err)
	}
	return v
}
