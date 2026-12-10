//go:build integration

package authn

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// enrol gives a user a confirmed authenticator whose secret is encrypted as the API stores it
// (D4), and returns the secret.
func (e *env) enrol(userID, tenantID string) []byte {
	e.t.Helper()
	secret := make([]byte, 20)
	_, _ = rand.Read(secret)
	ct, err := e.fields.Seal(identity.TOTPSecretContext(userID), secret)
	if err != nil {
		e.t.Fatal(err)
	}
	e.exec(`INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES ($1, $2, $3, now())`, userID, tenantID, ct)
	return secret
}

// challenge signs in an enrolled user and returns the challenge cookie's token.
func (e *env) challenge(identifier string, opts ...func(*http.Request)) string {
	e.t.Helper()
	w := e.signIn(identifier, goodPass, opts...)
	c := cookie(w, "__Host-acube_two_step")
	if w.Code != 200 || c == nil || cookie(w, "__Host-acube_session") != nil {
		e.t.Fatalf("no challenge: %d %s", w.Code, w.Body.String())
	}
	return c.Value
}

func (e *env) twoStep(challenge string, body map[string]any, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	b, _ := json.Marshal(body)
	r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/sign-in/two-step", bytes.NewReader(b))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	r.RemoteAddr = "198.51.100.7:4242"
	if challenge != "" {
		r.AddCookie(&http.Cookie{Name: "__Host-acube_two_step", Value: challenge})
	}
	for _, o := range opts {
		o(r)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}

func now6(secret []byte) string { return totp.Code(secret, time.Now().Unix()/totp.Period) }

func withTrusted(tok string) func(*http.Request) {
	return func(r *http.Request) { r.AddCookie(&http.Cookie{Name: "__Host-acube_trusted_device", Value: tok}) }
}

// AUTH-011: a valid authenticator code completes sign-in with a two-step-verified session; the
// challenge cookie is cleared; success is audited; the same code cannot be used again.
func TestATOTPCodeCompletesSignIn(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	code := now6(secret)
	w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp", "otp": code})
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	sc, ch := cookie(w, "__Host-acube_session"), cookie(w, "__Host-acube_two_step")
	if sc == nil || !sc.Secure || !sc.HttpOnly || sc.SameSite != http.SameSiteLaxMode || sc.MaxAge != 0 || ch == nil || ch.MaxAge >= 0 {
		t.Fatalf("cookies: session %+v, challenge %+v", sc, ch)
	}
	if cookie(w, "__Host-acube_trusted_device") != nil {
		t.Fatal("a trusted-device cookie without trustDevice")
	}
	var res struct {
		Outcome string `json:"outcome"`
		Session struct {
			User           struct{ ID string } `json:"user"`
			TwoStepEnabled bool                `json:"twoStepEnabled"`
		} `json:"session"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if res.Outcome != "signed_in" || res.Session.User.ID != userA1 || !res.Session.TwoStepEnabled {
		t.Fatalf("body %s", w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND mfa_verified_at IS NOT NULL`, sc.Value); n != 1 {
		t.Fatal("the session is not two-step verified")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.two_step_succeeded' AND actor_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d success audit rows", n)
	}
	if w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp", "otp": code}); w.Code != 401 {
		t.Fatalf("a used code worked again: %d", w.Code)
	}
}

// "Trust this browser": a trusted-device cookie for the approved maximum; the next sign-in
// on that browser skips the step, for that user only.
func TestTrustThisBrowser(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	e.enrol(userB1, tenantB)
	w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp", "otp": now6(secret), "trustDevice": true})
	td := cookie(w, "__Host-acube_trusted_device")
	if w.Code != 200 || td == nil || !td.Secure || !td.HttpOnly || td.SameSite != http.SameSiteLaxMode || td.Path != "/" ||
		td.MaxAge != 30*24*3600 || len(td.Value) != 64 {
		t.Fatalf("trusted-device cookie %+v (%d)", td, w.Code)
	}
	w = e.signIn("asha@tenant-a.example", goodPass, withTrusted(td.Value))
	sc := cookie(w, "__Host-acube_session")
	if w.Code != 200 || sc == nil || cookie(w, "__Host-acube_two_step") != nil && cookie(w, "__Host-acube_two_step").MaxAge >= 0 {
		t.Fatalf("a trusted browser was challenged: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND mfa_verified_at IS NOT NULL`, sc.Value); n != 1 {
		t.Fatal("a trusted-browser session is not two-step verified")
	}
	e.challenge("bala@tenant-b.example", withTrusted(td.Value)) // another user is still challenged
	e.exec(`UPDATE trusted_devices SET revoked_at = now()`)
	e.challenge("asha@tenant-a.example", withTrusted(td.Value)) // a revoked device is challenged
}

// Every refusal is the same 401: a wrong, stale or malformed code, a wrong recovery code, no,
// unknown or expired challenge, and a secret copied from another user (D4 context binding).
func TestTwoStepRefusalsLookTheSame(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	bsecret := e.enrol(userB1, tenantB)
	want := ""
	check := func(name string, w *httptest.ResponseRecorder) {
		t.Helper()
		got := problem(t, w)
		if want == "" {
			want = got
			if !strings.HasPrefix(want, "401 ") || !strings.Contains(want, `"code":"invalid_credentials"`) {
				t.Fatalf("%s: %s", name, want)
			}
		}
		if got != want {
			t.Errorf("%s: %s, want %s", name, got, want)
		}
		if cookie(w, "__Host-acube_session") != nil {
			t.Errorf("%s: a session cookie", name)
		}
	}
	check("wrong code", e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp", "otp": "000000"}))
	check("stale code", e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp", "otp": totp.Code(secret, time.Now().Unix()/totp.Period-3)}))
	check("no otp", e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp"}))
	e.exec(`UPDATE mfa_totp_factors SET failed_attempts = 0, locked_until = NULL`)
	check("wrong recovery code", e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "recovery_code", "recoveryCode": "nope-nope-nope"}))
	check("no challenge", e.twoStep("", map[string]any{"method": "totp", "otp": now6(secret)}))
	check("unknown challenge", e.twoStep(strings.Repeat("e", 64), map[string]any{"method": "totp", "otp": now6(secret)}))
	e.exec(`UPDATE mfa_totp_factors SET failed_attempts = 0, locked_until = NULL`)
	expired := e.challenge("asha@tenant-a.example")
	e.exec(`UPDATE two_step_challenges SET created_at = now() - interval '10 minutes', expires_at = now() - interval '1 second' WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, expired)
	check("expired challenge", e.twoStep(expired, map[string]any{"method": "totp", "otp": now6(secret)}))
	// Bala's ciphertext copied onto Asha's row: it does not decrypt for Asha.
	e.exec(`UPDATE mfa_totp_factors a SET secret_ciphertext = b.secret_ciphertext FROM mfa_totp_factors b WHERE a.user_id = $1 AND b.user_id = $2`, userA1, userB1)
	check("copied secret", e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp", "otp": now6(bsecret)}))
	if !strings.Contains(e.logText(), "two-step secret unusable") {
		t.Error("an undecryptable secret was not logged for operators")
	}
	if strings.Contains(e.logText(), now6(bsecret)) {
		t.Error("a code reached the logs")
	}
}

// BR-SEC-001: 3 wrong codes lock the authenticator for 15 minutes, even against a right code;
// each failure is audited with the request ID.
func TestThreeWrongCodesLock(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	ch := e.challenge("asha@tenant-a.example")
	for i := 0; i < 3; i++ {
		if w := e.twoStep(ch, map[string]any{"method": "totp", "otp": "000000"}); w.Code != 401 {
			t.Fatalf("wrong code %d: %d", i+1, w.Code)
		}
	}
	if w := e.twoStep(ch, map[string]any{"method": "totp", "otp": now6(secret)}); w.Code != 401 {
		t.Fatalf("a locked authenticator accepted a right code: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM mfa_totp_factors WHERE user_id = $1 AND locked_until > now() + interval '14 minutes'`, userA1); n != 1 {
		t.Fatal("not locked for 15 minutes")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.two_step_failed' AND entity_id = $1 AND request_id IS NOT NULL`, userA1); n < 3 {
		t.Fatalf("%d failure audit rows", n)
	}
}

// A recovery code works once and is audited; a wrong one is audited and counted.
func TestARecoveryCodeCompletesSignInOnce(t *testing.T) {
	e := newEnv(t)
	e.enrol(userA1, tenantA)
	e.exec(`INSERT INTO mfa_recovery_codes (tenant_id, user_id, code_hash) VALUES ($1, $2, sha256(convert_to('4444eeee4444eeee', 'UTF8')))`, tenantA, userA1)
	w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "recovery_code", "recoveryCode": "4444eeee4444eeee"})
	if w.Code != 200 || cookie(w, "__Host-acube_session") == nil {
		t.Fatalf("recovery code: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action IN ('auth.recovery_code_used', 'auth.two_step_succeeded') AND tenant_id = $1`, tenantA); n != 2 {
		t.Fatalf("%d audit rows", n)
	}
	if w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "recovery_code", "recoveryCode": "4444eeee4444eeee"}); w.Code != 401 {
		t.Fatalf("a used recovery code worked again: %d", w.Code)
	}
	if n := e.count(`SELECT failed_attempts FROM mfa_totp_factors WHERE user_id = $1`, userA1); n != 1 {
		t.Fatalf("failed attempts %d", n)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.two_step_failed' AND request_id IS NOT NULL`); n != 1 {
		t.Fatalf("%d failure audit rows", n)
	}
}

// D7 P3 (owner): 30 failed two-step attempts per address per 15 minutes; then 429 before any
// verification.
func TestTwoStepRateLimit(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	ch := e.challenge("asha@tenant-a.example")
	for i := 0; i < 30; i++ {
		if w := e.twoStep(ch, map[string]any{"method": "totp", "otp": "000000"}); w.Code != 401 {
			t.Fatalf("attempt %d: %d", i+1, w.Code)
		}
	}
	e.exec(`UPDATE mfa_totp_factors SET failed_attempts = 0, locked_until = NULL`)
	w := e.twoStep(ch, map[string]any{"method": "totp", "otp": now6(secret)})
	if w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatalf("attempt 31: %d", w.Code)
	}
	if w := e.twoStep(e.challenge("asha@tenant-a.example", from("192.0.2.9")), map[string]any{"method": "totp", "otp": now6(secret)}, from("192.0.2.9")); w.Code != 200 {
		t.Fatalf("another address was limited: %d %s", w.Code, w.Body.String())
	}
}

// One challenge, one code, five parallel submissions: exactly one session.
func TestConcurrentTwoStepCompletions(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	before := e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`, userA1) // fixtures may hold sessions
	ch, code := e.challenge("asha@tenant-a.example"), now6(secret)
	var wg sync.WaitGroup
	codes := make([]int, 5)
	for i := range codes {
		wg.Add(1)
		go func() { defer wg.Done(); codes[i] = e.twoStep(ch, map[string]any{"method": "totp", "otp": code}).Code }()
	}
	wg.Wait()
	ok := 0
	for _, c := range codes {
		switch c {
		case 200:
			ok++
		case 401:
		default:
			t.Errorf("status %d", c)
		}
	}
	if ok != 1 || e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`, userA1) != before+1 {
		t.Fatalf("%d successes, codes %v", ok, codes)
	}
}

// CX-S2W4-1 and CX-S2W4-3: a user's TOTP attempts are serialised without waiting. While
// another attempt holds the user's lock, a further attempt (even with a right code) is refused
// at once and holds no connection; once the lock is free, the right code works. Parallel
// guesses therefore cannot outrun the 3-attempt lock, nor fill the pool.
func TestParallelGuessesCannotOutrunTheLock(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	ch := e.challenge("asha@tenant-a.example")
	ctx := context.Background()
	holder, err := e.d.Owner(t).Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer holder.Rollback(ctx)
	if _, err := holder.Exec(ctx, `SELECT pg_advisory_xact_lock($1, hashtext($2))`, db.TwoStepLockClass, userA1); err != nil {
		t.Fatal(err)
	}
	done := make(chan int, 1)
	go func() { done <- e.twoStep(ch, map[string]any{"method": "totp", "otp": now6(secret)}).Code }()
	select {
	case c := <-done:
		if c != 401 {
			t.Fatalf("an attempt during another's lock: %d", c)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the attempt waited for the user's lock, holding a connection")
	}
	if n := e.count(`SELECT failed_attempts FROM mfa_totp_factors WHERE user_id = $1`, userA1); n != 0 {
		t.Fatalf("a refused-while-busy attempt counted against the user: %d", n)
	}
	if err := holder.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if w := e.twoStep(ch, map[string]any{"method": "totp", "otp": now6(secret)}); w.Code != 200 {
		t.Fatalf("the right code after the lock was freed: %d %s", w.Code, w.Body.String())
	}
}
