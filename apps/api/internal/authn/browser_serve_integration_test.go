//go:build integration

package authn

import (
	"context"
	"crypto/subtle"
	"errors"
	"net"
	"net/http"
	"os"
	"testing"
	"time"
)

// TestServeForBrowserTests serves the real API, over a fresh test database with
// the synthetic fixtures, for the web app's browser tests
// (apps/web/playwright.real-api.config.ts). It runs only when
// ACUBE_E2E_API_ADDR is set, listens on loopback only, and stops when the
// browser tests post to /__e2e/shutdown with the per-run secret in
// ACUBE_E2E_SHUTDOWN_TOKEN (or after ACUBE_E2E_TTL, default 30
// minutes), so the test database is dropped as usual. Test infrastructure only.
func TestServeForBrowserTests(t *testing.T) {
	addr := os.Getenv("ACUBE_E2E_API_ADDR")
	if addr == "" {
		t.Skip("ACUBE_E2E_API_ADDR is not set")
	}
	host, _, err := net.SplitHostPort(addr)
	if err != nil || host != "127.0.0.1" {
		t.Fatalf("ACUBE_E2E_API_ADDR must be 127.0.0.1:<port>, got %q", addr)
	}
	origin := os.Getenv("ACUBE_E2E_ORIGIN")
	if origin == "" {
		t.Fatal("ACUBE_E2E_ORIGIN is not set")
	}
	secret := os.Getenv("ACUBE_E2E_SHUTDOWN_TOKEN")
	if len(secret) < 16 {
		t.Fatal("ACUBE_E2E_SHUTDOWN_TOKEN must be set (at least 16 characters)")
	}
	ttl := 30 * time.Minute
	if v := os.Getenv("ACUBE_E2E_TTL"); v != "" {
		if ttl, err = time.ParseDuration(v); err != nil {
			t.Fatalf("ACUBE_E2E_TTL: %v", err)
		}
	}

	e := newEnvFor(t, origin)
	e.mailerKey() // reset requests queue their email (password_integration_test.go)
	stop := make(chan struct{})
	mux := http.NewServeMux()
	mux.HandleFunc("POST /__e2e/shutdown", func(w http.ResponseWriter, r *http.Request) {
		// A page in the developer's browser could post here; only the teardown knows the secret.
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-E2E-Shutdown")), []byte(secret)) != 1 {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		select {
		case <-stop:
		default:
			close(stop)
		}
	})
	mux.Handle("/", e.h)

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	served := make(chan error, 1)
	go func() { served <- srv.Serve(ln) }()
	t.Logf("serving the API for browser tests on http://%s (origin %s)", addr, origin)

	select {
	case <-stop:
	case <-time.After(ttl):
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
