//go:build integration

package authn

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/fieldcrypt"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/server"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google/googlefake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

const (
	origin   = "https://hrms.test"
	tenantA  = "00000000-0000-7000-8000-00000000000a"
	tenantB  = "00000000-0000-7000-8000-00000000000b"
	userA1   = "00000000-0000-7000-8000-0000000000a1"
	userB1   = "00000000-0000-7000-8000-0000000000b1"
	goodPass = "Correct-Horse-Battery-9"
)

var fastParams = password.Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1}

type env struct {
	t       *testing.T
	d       *testdb.DB
	h       http.Handler
	csrfKey []byte
	fields  *fieldcrypt.Cipher
	google  *googlefake.Server
	handler *Handlers
	mu      sync.Mutex
	logs    bytes.Buffer
}

func (e *env) Write(p []byte) (int, error) { e.mu.Lock(); defer e.mu.Unlock(); return e.logs.Write(p) }

func (e *env) logText() string { e.mu.Lock(); defer e.mu.Unlock(); return e.logs.String() }

func newEnv(t *testing.T) *env {
	t.Helper()
	return newEnvFor(t, origin)
}

// newEnvFor is newEnv for another public origin, such as the web app's in
// browser tests (browser_serve_integration_test.go).
func newEnvFor(t *testing.T, origin string) *env { t.Helper(); return newEnvWith(t, origin, false) }

// newEnvWith builds the API, with Google sign-in against a local test provider when google is
// true (IMP-148). Without it the server is one the operator has not configured for Google.
func newEnvWith(t *testing.T, origin string, google bool) *env {
	t.Helper()
	e := &env{t: t, d: testdb.New(t), csrfKey: bytes.Repeat([]byte{0xef}, 32)}
	ctx := context.Background()
	owner := e.d.Owner(t)
	sql, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "security", "install-approved-parameters.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := owner.Exec(ctx, string(sql)); err != nil {
		t.Fatalf("parameters: %v", err)
	}
	key := bytes.Repeat([]byte{0x11}, 32)
	if _, err := owner.Exec(ctx, `SELECT app.install_assertion_key('test1', $1)`, key); err != nil {
		t.Fatalf("assertion key: %v", err)
	}
	for _, u := range []string{userA1, userB1} {
		e.setPassword(u, goodPass)
	}
	signer, err := identity.New("test1", key, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	c, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	kek, err := fieldcrypt.NewLocal("test-kek", bytes.Repeat([]byte{0x34}, 32))
	if err != nil {
		t.Fatal(err)
	}
	e.fields = fieldcrypt.New(kek)
	log := slog.New(slog.NewJSONHandler(e, nil))
	auth := e.d.Pool(t, testdb.Auth)
	h := &Handlers{
		Auth:           db.NewAuth(auth),
		Tenant:         db.NewTenant(e.d.Pool(t, testdb.App)),
		Signer:         signer,
		Limiter:        ratelimit.New(bytes.Repeat([]byte{0x12}, 32), db.NewRateLimitCounter(auth)),
		CSRFKey:        e.csrfKey,
		Fields:         e.fields,
		PasswordParams: fastParams,
		Log:            log,
	}
	e.handler = h
	if google {
		h.Google = e.startGoogle(origin)
		// D-36b: each company lists its own domain, as an administrator would.
		e.exec(`UPDATE organization_settings SET google_sign_in_domains = ARRAY[CASE tenant_id WHEN $1::uuid THEN 'tenant-a.example' ELSE 'tenant-b.example' END]`, tenantA)
	}
	e.h = server.Handler(server.Options{PublicOrigin: origin, Log: log, API: api.Routes(h, c, log)})
	return e
}

func (e *env) setPassword(userID, pw string) {
	e.t.Helper()
	hash, err := fastParams.Hash(pw)
	if err != nil {
		e.t.Fatal(err)
	}
	if _, err := e.d.Owner(e.t).Exec(context.Background(), `UPDATE password_credentials SET password_hash = $1 WHERE user_id = $2`, hash, userID); err != nil {
		e.t.Fatal(err)
	}
}

func (e *env) exec(sql string, args ...any) {
	e.t.Helper()
	if _, err := e.d.Owner(e.t).Exec(context.Background(), sql, args...); err != nil {
		e.t.Fatalf("%s: %v", sql, err)
	}
}

func (e *env) count(sql string, args ...any) int {
	e.t.Helper()
	var n int
	if err := e.d.Owner(e.t).QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		e.t.Fatalf("%s: %v", sql, err)
	}
	return n
}

func (e *env) signIn(identifier, pw string, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	body, _ := json.Marshal(map[string]any{"identifier": identifier, "password": pw})
	r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/sign-in", bytes.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	r.RemoteAddr = "198.51.100.7:4242"
	for _, o := range opts {
		o(r)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}

func from(addr string) func(*http.Request) {
	return func(r *http.Request) { r.RemoteAddr = addr + ":4242" }
}

func cookie(w *httptest.ResponseRecorder, name string) *http.Cookie {
	for _, c := range w.Result().Cookies() {
		if c.Name == name {
			return c
		}
	}
	return nil
}

// problem returns the refusal body without its per-request fields.
func problem(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	var p map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
		t.Fatalf("not JSON: %s", w.Body.String())
	}
	delete(p, "requestId")
	b, _ := json.Marshal(p)
	return w.Result().Status + " " + w.Header().Get("Content-Type") + " " + string(b)
}

// AUTH-004: email (any case) or employee ID; the session cookie is set; the body is the
// session for the account's only company; the success is audited and the counter reset.
func TestACorrectPasswordSignsIn(t *testing.T) {
	e := newEnv(t)
	e.exec(`UPDATE password_credentials SET failed_attempts = 2, first_failed_at = now() WHERE user_id = $1`, userA1)
	e.exec(`INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-0000000000c1', $1, 'directory_viewer', 'Directory viewer', false)`, tenantA)
	e.exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES ($1, '00000000-0000-7000-8000-0000000000c1', 'employees.directory.view', 'use'),
		($1, '00000000-0000-7000-8000-0000000000c1', 'users.manage', 'may_assign')`, tenantA)
	e.exec(`INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES ($1, $2, '00000000-0000-7000-8000-0000000000c1', $2)`, tenantA, userA1)

	w := e.signIn("  asha@TENANT-A.example ", goodPass)
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	c := cookie(w, "__Host-acube_session")
	if c == nil || len(c.Value) != 64 || !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode || c.Path != "/" || c.MaxAge != 0 {
		t.Fatalf("session cookie %+v", c)
	}
	var res struct {
		Outcome string `json:"outcome"`
		Session struct {
			User         struct{ ID, Email, DisplayName string } `json:"user"`
			Employee     *struct{ ID, EmployeeCode, DisplayName string }
			Organization struct{ Name, Timezone string }
			Permissions  []struct {
				Code      string   `json:"code"`
				Scope     string   `json:"scope"`
				BranchIDs []string `json:"branchIds"`
			}
			TwoStepEnabled bool   `json:"twoStepEnabled"`
			CsrfToken      string `json:"csrfToken"`
			IdleExpiresAt  time.Time
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	s := res.Session
	if res.Outcome != "signed_in" || s.User.ID != userA1 || s.User.Email != "Asha@tenant-a.example" || s.Employee == nil ||
		s.Employee.EmployeeCode != "ATS-000001" || s.Employee.DisplayName != "Asha A" || s.Organization.Timezone == "" ||
		s.CsrfToken != session.CSRFToken(e.csrfKey, c.Value) || s.TwoStepEnabled || !s.IdleExpiresAt.After(time.Now()) {
		t.Fatalf("session %+v", res)
	}
	if len(s.Permissions) != 1 || s.Permissions[0].Code != "employees.directory.view" || s.Permissions[0].Scope != "branch" ||
		s.Permissions[0].BranchIDs == nil {
		t.Fatalf("permissions %+v (may_assign must not authorize)", s.Permissions)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.sign_in_succeeded' AND actor_user_id = $1 AND tenant_id = $2`, userA1, tenantA); n != 1 {
		t.Fatalf("%d success audit rows", n)
	}
	if n := e.count(`SELECT failed_attempts FROM password_credentials WHERE user_id = $1`, userA1); n != 0 {
		t.Fatalf("failed attempts not reset: %d", n)
	}
	if w := e.signIn("ats-000001", goodPass); w.Code != 200 {
		t.Fatalf("employee ID sign-in: %d %s", w.Code, w.Body.String())
	}
	if strings.Contains(e.logText(), goodPass) || strings.Contains(e.logText(), c.Value) {
		t.Fatal("the log holds the password or the session token")
	}
}

// Tenant isolation: each account signs into its own company only, and the session body shows
// nothing of the other company.
func TestASessionBelongsToItsOwnCompany(t *testing.T) {
	e := newEnv(t)
	beforeA := e.count(`SELECT count(*) FROM sessions WHERE tenant_id = $1 AND user_id = $2`, tenantA, userA1) // fixtures may hold sessions
	w := e.signIn("bala@tenant-b.example", goodPass)
	if w.Code != 200 {
		t.Fatalf("status %d", w.Code)
	}
	tok := cookie(w, "__Host-acube_session").Value
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND tenant_id = $2 AND user_id = $3`, tok, tenantB, userB1); n != 1 {
		t.Fatal("the session is not company B's")
	}
	if strings.Contains(w.Body.String(), "Tenant A") || strings.Contains(w.Body.String(), userA1) || strings.Contains(w.Body.String(), "ATS-") {
		t.Fatalf("company A leaked into B's session: %s", w.Body.String())
	}
	// The same password does not cross companies: B's identifier never opens A.
	if n := e.count(`SELECT count(*) FROM sessions WHERE tenant_id = $1 AND user_id = $2`, tenantA, userA1); n != beforeA {
		t.Fatal("a session was created for company A")
	}
}

// Every refusal is the same 401 invalid_credentials, whatever the reason (contract signIn;
// ADR-007: responses never reveal which accounts exist).
func TestEveryRefusalLooksTheSame(t *testing.T) {
	e := newEnv(t)
	before := e.count(`SELECT count(*) FROM sessions`) // fixtures may hold sessions
	want := problem(t, e.signIn("asha@tenant-a.example", "Wrong-Horse-Battery-9"))
	if !strings.HasPrefix(want, "401 ") || !strings.Contains(want, `"code":"invalid_credentials"`) {
		t.Fatalf("wrong password: %s", want)
	}
	cases := map[string]func() *httptest.ResponseRecorder{
		"unknown email":       func() *httptest.ResponseRecorder { return e.signIn("nobody@tenant-a.example", goodPass) },
		"unknown employee ID": func() *httptest.ResponseRecorder { return e.signIn("ATS-999999", goodPass) },
		"disabled user": func() *httptest.ResponseRecorder {
			e.exec(`UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = $1`, userA1)
			defer e.exec(`UPDATE users SET status = 'active', disabled_at = NULL WHERE id = $1`, userA1)
			return e.signIn("asha@tenant-a.example", goodPass)
		},
		"invited user": func() *httptest.ResponseRecorder {
			e.exec(`UPDATE users SET status = 'invited' WHERE id = $1`, userA1)
			defer e.exec(`UPDATE users SET status = 'active' WHERE id = $1`, userA1)
			return e.signIn("asha@tenant-a.example", goodPass)
		},
		"suspended company": func() *httptest.ResponseRecorder {
			e.exec(`UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = $1`, tenantA)
			defer e.exec(`UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = $1`, tenantA)
			return e.signIn("asha@tenant-a.example", goodPass)
		},
		"malformed stored hash": func() *httptest.ResponseRecorder {
			e.exec(`UPDATE password_credentials SET password_hash = '$argon2id$garbage' WHERE user_id = $1`, userB1)
			defer e.setPassword(userB1, goodPass)
			return e.signIn("bala@tenant-b.example", goodPass)
		},
		"no password credential": func() *httptest.ResponseRecorder {
			e.exec(`INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-0000000000a9', $1, 'nopass@tenant-a.example', 'No Pass', 'active')`, tenantA)
			return e.signIn("nopass@tenant-a.example", goodPass)
		},
	}
	for name, run := range cases {
		if got := problem(t, run()); got != want {
			t.Errorf("%s:\n got %s\nwant %s", name, got, want)
		}
	}
	if n := e.count(`SELECT count(*) FROM sessions`); n != before {
		t.Fatalf("%d sessions created by refused sign-ins", n-before)
	}
	if !strings.Contains(e.logText(), "password hash unusable") {
		t.Fatalf("a malformed hash is not visible to operators: %s", e.logText())
	}
}

// Gate 1 F2: a failure against an existing account is audited for its company and counted;
// an unknown identifier records nothing. The organization lockout (BR-SEC-001: 5 in 15
// minutes) then refuses even the correct password.
func TestFailuresAreAuditedCountedAndLockTheAccount(t *testing.T) {
	e := newEnv(t)
	e.signIn("nobody@tenant-a.example", "Wrong-Horse-Battery-9")
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.sign_in_failed'`); n != 0 {
		t.Fatalf("an unknown identifier was audited (%d)", n)
	}
	for i := 0; i < 5; i++ {
		if w := e.signIn("asha@tenant-a.example", "Wrong-Horse-Battery-9", from("203.0.113.9")); w.Code != 401 {
			t.Fatalf("attempt %d: %d", i+1, w.Code)
		}
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.sign_in_failed' AND entity_id = $1 AND tenant_id = $2 AND actor_type = 'unauthenticated'`, userA1, tenantA); n != 5 {
		t.Fatalf("%d failure audit rows", n)
	}
	if n := e.count(`SELECT count(*) FROM password_credentials WHERE user_id = $1 AND locked_until > now()`, userA1); n != 1 {
		t.Fatal("five failures did not lock the account")
	}
	if w := e.signIn("asha@tenant-a.example", goodPass, from("203.0.113.10")); w.Code != 401 {
		t.Fatalf("a locked account signed in: %d", w.Code)
	}
}

// D7 P3 (owner-approved): 10 attempts per identifier per 15 minutes, counted on every request;
// 30 failures per client address per 15 minutes, counted on failure only. Refusals are 429
// with Retry-After and do no work.
func TestRateLimits(t *testing.T) {
	e := newEnv(t)
	for i := 0; i < 10; i++ {
		e.signIn("ghost@tenant-a.example", "Wrong-Horse-Battery-9", from("192.0.2."+string(rune('1'+i%9))))
	}
	w := e.signIn("GHOST@tenant-a.example", "Wrong-Horse-Battery-9", from("192.0.2.200"))
	if w.Code != 429 || w.Header().Get("Retry-After") == "" || !strings.Contains(w.Body.String(), `"code":"rate_limited"`) {
		t.Fatalf("11th attempt for one identifier: %d %v %s", w.Code, w.Header(), w.Body.String())
	}
	// A correct password is refused too, before any verification.
	if w := e.signIn("bala@tenant-b.example", goodPass, from("192.0.2.201")); w.Code != 200 {
		t.Fatalf("another identifier was limited: %d", w.Code)
	}
	for i := 0; i < 30; i++ {
		e.signIn("user"+string(rune('a'+i%26))+string(rune('a'+i/26))+"@tenant-a.example", "Wrong-Horse-Battery-9", from("198.18.0.1"))
	}
	if w := e.signIn("bala@tenant-b.example", goodPass, from("198.18.0.1")); w.Code != 429 {
		t.Fatalf("31st request from an address with 30 failures: %d", w.Code)
	}
	if w := e.signIn("bala@tenant-b.example", goodPass, from("198.18.0.2")); w.Code != 200 {
		t.Fatalf("another address was limited: %d", w.Code)
	}
}

// A user with a confirmed authenticator gets a challenge cookie, never a session (AUTH-011).
func TestAnEnrolledUserGetsATwoStepChallenge(t *testing.T) {
	e := newEnv(t)
	e.exec(`INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES ($1, $2, decode(repeat('5a', 32), 'hex'), now())`, userA1, tenantA)
	before := e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`, userA1) // fixtures may hold sessions
	w := e.signIn("asha@tenant-a.example", goodPass)
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	var res struct {
		Outcome   string    `json:"outcome"`
		Methods   []string  `json:"methods"`
		ExpiresAt time.Time `json:"expiresAt"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if res.Outcome != "two_step_required" || strings.Join(res.Methods, ",") != "totp,recovery_code" ||
		res.ExpiresAt.Before(time.Now().Add(4*time.Minute)) || res.ExpiresAt.After(time.Now().Add(6*time.Minute)) {
		t.Fatalf("body %+v", res)
	}
	if cookie(w, "__Host-acube_session") != nil {
		t.Fatal("a session cookie was set before the second step")
	}
	if c := cookie(w, "__Host-acube_two_step"); c == nil || len(c.Value) != 64 || !c.HttpOnly || !c.Secure {
		t.Fatalf("challenge cookie %+v", c)
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`, userA1); n != before {
		t.Fatal("a session row exists before the second step")
	}
}

// "Keep me signed in" gives a persistent cookie for an ordinary user (BR-SEC-001: 30 days).
func TestKeepSignedIn(t *testing.T) {
	e := newEnv(t)
	body := `{"identifier":"asha@tenant-a.example","password":"` + goodPass + `","keepSignedIn":true}`
	r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/sign-in", strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	c := cookie(w, "__Host-acube_session")
	if w.Code != 200 || c == nil || c.MaxAge < 29*24*3600 || c.MaxAge > 30*24*3600+60 {
		t.Fatalf("status %d, cookie %+v", w.Code, c)
	}
}

// Concurrency: simultaneous wrong passwords are each counted (the database serialises the
// counter), and simultaneous correct sign-ins each get their own session.
func TestConcurrentSignIns(t *testing.T) {
	e := newEnv(t)
	var wg sync.WaitGroup
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			e.signIn("asha@tenant-a.example", "Wrong-Horse-Battery-9", from("203.0.113.50"))
		}()
	}
	wg.Wait()
	if n := e.count(`SELECT count(*) FROM password_credentials WHERE user_id = $1 AND locked_until > now()`, userA1); n != 1 {
		t.Fatalf("five concurrent failures did not lock the account (failed_attempts %d)",
			e.count(`SELECT failed_attempts FROM password_credentials WHERE user_id = $1`, userA1))
	}
	tokens := make(chan string, 3)
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if w := e.signIn("bala@tenant-b.example", goodPass, from("203.0.113.60")); w.Code == 200 {
				tokens <- cookie(w, "__Host-acube_session").Value
			}
		}()
	}
	wg.Wait()
	close(tokens)
	seen := map[string]bool{}
	for tok := range tokens {
		seen[tok] = true
	}
	if len(seen) != 3 {
		t.Fatalf("%d distinct sessions from three concurrent sign-ins", len(seen))
	}
}

// Failure paths: a database outage is a generic 500 with no detail; a request from another
// origin is refused before any work.
func TestFailurePaths(t *testing.T) {
	e := newEnv(t)
	if w := e.signIn("asha@tenant-a.example", goodPass, func(r *http.Request) { r.Header.Set("Origin", "https://evil.test") }); w.Code != 403 {
		t.Fatalf("another origin: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action LIKE 'auth.sign_in%'`); n != 0 {
		t.Fatal("a cross-origin request did work")
	}
	e.d.Pool(t, testdb.Auth).Close()
	w := e.signIn("asha@tenant-a.example", goodPass)
	if w.Code != 500 || !strings.Contains(w.Body.String(), `"code":"internal_error"`) || strings.Contains(w.Body.String(), "pool") {
		t.Fatalf("outage: %d %s", w.Code, w.Body.String())
	}
	if strings.Contains(e.logText(), goodPass) {
		t.Fatal("the password reached the log")
	}
}

// The response's challenge expiry uses TwoStepChallengeSeconds; it must equal the approved,
// installed parameter the database uses for the real expiry.
func TestTheChallengeLifetimeMatchesTheApprovedParameter(t *testing.T) {
	e := newEnv(t)
	if n := e.count(`SELECT value FROM app.security_parameters WHERE key = 'two_step_challenge_seconds'`); n != TwoStepChallengeSeconds {
		t.Fatalf("installed two_step_challenge_seconds %d, Go constant %d", n, TwoStepChallengeSeconds)
	}
}

// CX-S2W2-1: the per-identifier limit counts every request, including requests refused by the
// address limit. CX-S2W2-2: employee-ID case variants share one counter, as the lookup
// upper-cases them.
func TestTheIdentifierLimitCannotBeSidestepped(t *testing.T) {
	e := newEnv(t)
	for i := 0; i < 30; i++ { // exhaust one address's failures on other identifiers
		e.signIn("filler"+string(rune('a'+i%26))+string(rune('a'+i/26))+"@tenant-a.example", "Wrong-Horse-Battery-9", from("198.18.1.1"))
	}
	for i := 0; i < 10; i++ { // refused by the address limit, but still counted for the identifier
		if w := e.signIn("bala@tenant-b.example", goodPass, from("198.18.1.1")); w.Code != 429 {
			t.Fatalf("blocked address request %d: %d", i+1, w.Code)
		}
	}
	if w := e.signIn("bala@tenant-b.example", goodPass, from("198.18.1.2")); w.Code != 429 {
		t.Fatalf("requests from a blocked address did not count for the identifier: %d", w.Code)
	}
	for i, v := range []string{"ats-000001", "Ats-000001", "aTS-000001", "ATS-000001 ", " ats-000001", "AtS-000001", "atS-000001", "ATs-000001", "ats-000001", "ATS-000001"} {
		if w := e.signIn(v, "Wrong-Horse-Battery-9", from("192.0.2."+string(rune('1'+i%9)))); w.Code != 401 {
			t.Fatalf("variant %d: %d", i+1, w.Code)
		}
	}
	if w := e.signIn("Ats-000001", goodPass, from("192.0.2.250")); w.Code != 429 {
		t.Fatalf("case variants of one employee ID used separate counters: %d", w.Code)
	}
}
