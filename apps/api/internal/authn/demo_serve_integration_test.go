//go:build integration

package authn

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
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
	demoInvite(e)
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
	// Test hook for the browser journeys: creates an invited user with an open invitation and
	// answers its token. Same secret as shutdown; never part of the API (IMP-058).
	mux.HandleFunc("POST /__e2e/invite", func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-E2E-Shutdown")), []byte(o.secret)) != 1 {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		var in struct{ Email, DisplayName string }
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in); err != nil || in.Email == "" || in.DisplayName == "" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		tok, err := insertInvitation(e, in.Email, in.DisplayName)
		if err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"token": tok})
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
	switch m.Template {
	case "password_reset":
		line = fmt.Sprintf("password reset for %s: %s/reset-password#token=%s", m.To.Email, s.origin, url.QueryEscape(m.Data["token"]))
	case "invitation", "first_admin_invitation", "second_admin_invitation":
		line = fmt.Sprintf("invitation for %s: %s/invitation#token=%s", m.To.Email, s.origin, url.QueryEscape(m.Data["token"]))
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

const demoInviteeEmail = "chitra@tenant-a.example"

// demoInvite queues an invitation for a new Tenant A user, Chitra C, the way
// admin_issue_invitation does (invited user, invitation, encrypted outbox row), so the demo
// prints a link to the acceptance screen. Synthetic data; the token leaves this process only
// through the console mailer.
func demoInvite(e *env) {
	e.t.Helper()
	tok, err := insertInvitation(e, demoInviteeEmail, "Chitra C")
	if err != nil {
		e.t.Fatal(err)
	}
	e.exec(`INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
	        SELECT $1, id, 'invitation', app.mailer_encrypt($3) FROM users WHERE tenant_id = $1 AND email = $2`,
		tenantA, demoInviteeEmail, tok)
}

// insertInvitation creates an invited Tenant A user with a 7-day invitation from Asha A and
// returns the raw token. Separate statements: the outbox trigger must see the invitation.
func insertInvitation(e *env, email, name string) (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	tok := hex.EncodeToString(b)
	ctx := context.Background()
	pool := e.d.Owner(e.t)
	if _, err := pool.Exec(ctx, `INSERT INTO users (tenant_id, email, display_name, status) VALUES ($1, $2, $3, 'invited')`, tenantA, email, name); err != nil {
		return "", err
	}
	_, err := pool.Exec(ctx, `INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
	        SELECT $1, id, app.token_hash($3), $4, now() + interval '7 days' FROM users WHERE tenant_id = $1 AND email = $2`,
		tenantA, email, tok, userA1)
	return tok, err
}
