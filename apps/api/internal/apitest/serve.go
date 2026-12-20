//go:build integration

package apitest

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"sync"
	"testing"
	"time"

	"github.com/ProtonMail/go-crypto/openpgp"
	"github.com/ProtonMail/go-crypto/openpgp/armor"
	"github.com/ProtonMail/go-crypto/openpgp/packet"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// ServeOptions are the checked settings shared by the browser-test and demo servers.
type ServeOptions struct {
	Addr, Origin, secret string
	ttl                  time.Duration
	// interrupted is armed before the database exists, so Ctrl+C during setup still ends
	// the test normally and its cleanups drop the database (M5).
	interrupted chan os.Signal
}

func ServeConfig(t *testing.T, addr, origin, secret, ttlText string, ttl time.Duration) ServeOptions {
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
	return ServeOptions{Addr: addr, Origin: origin, secret: secret, ttl: ttl, interrupted: interrupted}
}

// ServeUntilStopped serves e's API on the loopback address until the shutdown call with the
// secret, an interrupt (Ctrl+C) or the time limit, then returns so the test's cleanups drop
// the database.
func ServeUntilStopped(t *testing.T, e *Env, o ServeOptions) {
	t.Helper()
	// Exports started in the demo or a browser journey finish as they would with the worker (Z-09a).
	e.StartWorker()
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
		var in struct {
			Email, DisplayName string
			TwoStep            bool // Z-13: the invitee gets a role that requires two-step
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in); err != nil || in.Email == "" || in.DisplayName == "" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		tok, err := InsertInvitation(e, in.Email, in.DisplayName)
		if err == nil && in.TwoStep {
			err = grantTwoStepRole(e, in.Email)
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"token": tok})
	})
	mux.Handle("/", e.H)

	ln, err := net.Listen("tcp", o.Addr)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	served := make(chan error, 1)
	go func() { served <- srv.Serve(ln) }()
	t.Logf("serving the API on http://%s (origin %s)", o.Addr, o.Origin)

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

// ConsoleSender is the demo's email provider: it prints a password reset or invitation email as
// its link on the web origin, a notification email as its subject and sign-in link (IMP-135), and
// any other email as its kind and recipient only (those screens do not exist yet).
type ConsoleSender struct {
	Origin string
	Out    io.Writer
	mu     sync.Mutex
	n      int
}

func (s *ConsoleSender) Send(_ context.Context, m email.Message) (email.Result, error) {
	if err := m.Validate(); err != nil {
		return email.Result{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.n++
	line := fmt.Sprintf("%s for %s (no demo screen yet)", m.Template, m.To.Email)
	switch m.Template {
	case "password_reset":
		line = fmt.Sprintf("password reset for %s: %s/reset-password#token=%s", m.To.Email, s.Origin, url.QueryEscape(m.Data["token"]))
	case "invitation", "first_admin_invitation", "second_admin_invitation":
		line = fmt.Sprintf("invitation for %s: %s/invitation#token=%s", m.To.Email, s.Origin, url.QueryEscape(m.Data["token"]))
	case "notification":
		// IMP-135: the subject and the sign-in link only; the body (intro and title) is not printed.
		line = fmt.Sprintf("notification for %s: %q %s%s", m.To.Email, m.Data["subject"], s.Origin, m.Data["link"])
	case "first_admin_notice":
		// Z-08 (D-07 (4)): the company is ready; the notice carries the sign-in page, no token.
		line = fmt.Sprintf("first administrator notice for %s: sign in at %s/sign-in", m.To.Email, s.Origin)
	case "email_changed_notice":
		// Z-05 (D-03): the old address is told its sign-in email was changed; no link.
		line = fmt.Sprintf("sign-in email change notice for %s", m.To.Email)
	case "template_test":
		// IMP-150: a test of a template, to the administrator who sent it; the subject only.
		line = fmt.Sprintf("template test for %s: %q", m.To.Email, m.Data["subject"])
	}
	if _, err := fmt.Fprintf(s.Out, "[demo email] %s\n", line); err != nil {
		return email.Result{}, err
	}
	return email.Result{ProviderMessageID: fmt.Sprintf("console-%d", s.n), Status: email.StatusAccepted}, nil
}

// UnescapeFragment reads a token back from a printed link.
func UnescapeFragment(t *testing.T, s string) string {
	t.Helper()
	v, err := url.QueryUnescape(s)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

const DemoInviteeEmail = "chitra@tenant-a.example"

// DemoInvite queues an invitation for a new Tenant A user, Chitra C, the way
// admin_issue_invitation does (invited user, invitation, encrypted outbox row), so the demo
// prints a link to the acceptance screen. Synthetic data; the token leaves this process only
// through the console mailer.
func DemoInvite(e *Env) {
	e.T.Helper()
	tok, err := InsertInvitation(e, DemoInviteeEmail, "Chitra C")
	if err != nil {
		e.T.Fatal(err)
	}
	e.Exec(`INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
	        SELECT $1, id, 'invitation', app.mailer_encrypt($3) FROM users WHERE tenant_id = $1 AND email = $2`,
		TenantA, DemoInviteeEmail, tok)
}

// InsertInvitation creates an invited Tenant A user with a 7-day invitation from Asha A and
// returns the raw token. Separate statements: the outbox trigger must see the invitation.
func InsertInvitation(e *Env, email, name string) (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	tok := hex.EncodeToString(b)
	ctx := context.Background()
	pool := e.D.Owner(e.T)
	if _, err := pool.Exec(ctx, `INSERT INTO users (tenant_id, email, display_name, status) VALUES ($1, $2, $3, 'invited')`, TenantA, email, name); err != nil {
		return "", err
	}
	_, err := pool.Exec(ctx, `INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
	        SELECT $1, id, app.token_hash($3), $4, now() + interval '7 days' FROM users WHERE tenant_id = $1 AND email = $2`,
		TenantA, email, tok, UserA1)
	return tok, err
}

// grantTwoStepRole gives an invited user a role that requires two-step and holds nothing
// sensitive, granted by the company owner, so it survives the acceptance re-check (D-4) and the
// new session asks for two-step set-up (Z-13, KL-68).
func grantTwoStepRole(e *Env, email string) error {
	_, err := e.D.Owner(e.T).Exec(context.Background(), `WITH r AS (
	    INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step)
	    VALUES ($1, 'test_' || translate(substr(md5(random()::text), 1, 12), '0123456789', 'ghijklmnop'), 'Office lead', false, true) RETURNING id),
	  p AS (INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) SELECT $1, id, 'holidays.view', 'use' FROM r)
	  INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
	  SELECT $1, u.id, r.id, true, o.id FROM r, users u, users o
	   WHERE u.tenant_id = $1 AND u.email = $2 AND o.tenant_id = $1 AND o.email = 'owner@tenant-a.example'`, TenantA, email)
	return err
}

// MailerKey installs a fresh mailer key pair and returns the armored private key.
func (e *Env) MailerKey() []byte {
	e.T.Helper()
	ent, err := openpgp.NewEntity("acube test", "", "", &packet.Config{Algorithm: packet.PubKeyAlgoRSA, RSABits: 2048})
	if err != nil {
		e.T.Fatal(err)
	}
	armored := func(blockType string, write func(*bytes.Buffer) error) []byte {
		var raw, out bytes.Buffer
		if err := write(&raw); err != nil {
			e.T.Fatal(err)
		}
		w, _ := armor.Encode(&out, blockType, nil)
		_, _ = w.Write(raw.Bytes())
		_ = w.Close()
		return out.Bytes()
	}
	pub := armored(openpgp.PublicKeyType, func(b *bytes.Buffer) error { return ent.Serialize(b) })
	priv := armored(openpgp.PrivateKeyType, func(b *bytes.Buffer) error { return ent.SerializePrivate(b, nil) })
	e.Exec(`SELECT app.install_mailer_key('test-1', $1)`, string(pub))
	return priv
}
