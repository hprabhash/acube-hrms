//go:build integration

package authn

import (
	"bytes"
	"encoding/base32"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

// verified signs an enrolled user in through two-step and returns the verified session's token
// and, when trust is set, the trusted-device token.
func (e *env) verified(identifier string, secret []byte, trust bool) (string, string) {
	e.t.Helper()
	// Test setup only: forget the last accepted step, so several sign-ins within one 30-second
	// step are possible (the database rightly refuses a step it has already accepted).
	e.exec(`UPDATE mfa_totp_factors SET last_totp_step = NULL`)
	w := e.twoStep(e.challenge(identifier), map[string]any{"method": "totp", "otp": now6(secret), "trustDevice": trust})
	sc := cookie(w, "__Host-acube_session")
	if w.Code != 200 || sc == nil {
		e.t.Fatalf("two-step for the test failed: %d %s", w.Code, w.Body.String())
	}
	td := ""
	if c := cookie(w, "__Host-acube_trusted_device"); c != nil {
		td = c.Value
	}
	return sc.Value, td
}

// write sends an unsafe request with the session's own CSRF token and an optional JSON body.
func (e *env) write(method, path, token string, body any, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	r := httptest.NewRequest(method, path, rd)
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	r.Header.Set("Origin", origin)
	r.Header.Set("X-CSRF-Token", session.CSRFToken(e.csrfKey, token))
	r.RemoteAddr = "198.51.100.7:4242"
	r.AddCookie(&http.Cookie{Name: "__Host-acube_session", Value: token})
	for _, o := range opts {
		o(r)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}

func deviceID(e *env, tok string) string {
	e.t.Helper()
	var id string
	if err := e.d.Owner(e.t).QueryRow(e.t.Context(), `SELECT id::text FROM trusted_devices WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, tok).Scan(&id); err != nil {
		e.t.Fatal(err)
	}
	return id
}

// listMyTrustedDevices returns the caller's own browsers that still skip two-step: not those
// revoked or expired, and never another user's.
func TestListMyTrustedDevices(t *testing.T) {
	e := newEnv(t)
	a, b := e.enrol(userA1, tenantA), e.enrol(userB1, tenantB)
	tok, live := e.verified("asha@tenant-a.example", a, true)
	_, revoked := e.verified("asha@tenant-a.example", a, true)
	_, expired := e.verified("asha@tenant-a.example", a, true)
	e.verified("bala@tenant-b.example", b, true)
	e.exec(`UPDATE trusted_devices SET revoked_at = now() WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, revoked)
	e.exec(`UPDATE trusted_devices SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second'
	         WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, expired)

	w := e.call(http.MethodGet, "/api/v1/me/trusted-devices", tok)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
		t.Fatalf("status %d, cache %q: %s", w.Code, w.Header().Get("Cache-Control"), w.Body.String())
	}
	var res struct {
		Data []struct {
			ID        string `json:"id"`
			CreatedAt string `json:"createdAt"`
			ExpiresAt string `json:"expiresAt"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	if len(res.Data) != 1 || res.Data[0].ID != deviceID(e, live) || res.Data[0].CreatedAt == "" || res.Data[0].ExpiresAt == "" {
		t.Fatalf("devices: %s", w.Body.String())
	}
	// No device at all is an empty list, not null.
	e.exec(`UPDATE trusted_devices SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, userA1)
	if w := e.call(http.MethodGet, "/api/v1/me/trusted-devices", tok); w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"data":[]}` {
		t.Fatalf("no devices: %d %s", w.Code, w.Body.String())
	}
}

// forgetMyTrustedDevice revokes one of the caller's own browsers, audited; that browser is
// challenged again. Another user's, an unknown, and an already-forgotten device are 404, and
// the other user's device keeps working.
func TestForgetMyTrustedDevice(t *testing.T) {
	e := newEnv(t)
	a, b := e.enrol(userA1, tenantA), e.enrol(userB1, tenantB)
	tok, mine := e.verified("asha@tenant-a.example", a, true)
	_, theirs := e.verified("bala@tenant-b.example", b, true)
	path := "/api/v1/me/trusted-devices/" + deviceID(e, mine)

	if w := e.call(http.MethodDelete, path, tok); w.Code != 403 {
		t.Fatalf("no CSRF token: %d", w.Code)
	}
	if w := e.write(http.MethodDelete, path, tok, nil); w.Code != 204 {
		t.Fatalf("forget: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.trusted_device_revoked' AND actor_user_id = $1
	                  AND entity_type = 'trusted_device' AND entity_id = $2::uuid AND request_id IS NOT NULL`, userA1, deviceID(e, mine)); n != 1 {
		t.Fatalf("%d audit rows", n)
	}
	e.challenge("asha@tenant-a.example", withTrusted(mine))

	_, expired := e.verified("asha@tenant-a.example", a, true)
	e.exec(`UPDATE trusted_devices SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second'
	         WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, expired)
	want := ""
	for name, p := range map[string]string{
		"expired":           "/api/v1/me/trusted-devices/" + deviceID(e, expired),
		"another user's":    "/api/v1/me/trusted-devices/" + deviceID(e, theirs),
		"unknown":           "/api/v1/me/trusted-devices/00000000-0000-7000-8000-00000000dead",
		"already forgotten": path,
	} {
		w := e.write(http.MethodDelete, p, tok, nil)
		got := strings.Replace(problem(t, w), p, "{id}", 1) // instance names the path
		if want == "" {
			want = got
			if !strings.HasPrefix(want, "404 ") {
				t.Fatalf("%s: %s", name, got)
			}
		}
		if got != want {
			t.Errorf("%s: %s, want %s", name, got, want)
		}
	}
	if n := e.count(`SELECT count(*) FROM trusted_devices WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND revoked_at IS NULL`, theirs); n != 1 {
		t.Fatal("another user's device was revoked")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.trusted_device_revoked'`); n != 1 {
		t.Fatalf("a refused forget was audited: %d rows", n)
	}
}

var recoveryCode = regexp.MustCompile(`^[0-9a-f]{16}$`)

// regenerateRecoveryCodes, from a two-step-verified session, returns 10 new codes once (owner
// format, design 11.19) and the old codes stop working. It is audited by the database.
func TestRegenerateRecoveryCodes(t *testing.T) {
	e := newEnv(t)
	a := e.enrol(userA1, tenantA)
	e.exec(`INSERT INTO mfa_recovery_codes (tenant_id, user_id, code_hash) VALUES ($1, $2, sha256(convert_to('4444eeee4444eeee', 'UTF8')))`, tenantA, userA1)
	tok, _ := e.verified("asha@tenant-a.example", a, false)

	if w := e.call(http.MethodPost, "/api/v1/me/two-step/recovery-codes", tok); w.Code != 403 {
		t.Fatalf("no CSRF token: %d", w.Code)
	}
	w := e.write(http.MethodPost, "/api/v1/me/two-step/recovery-codes", tok, nil)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	var res struct{ Codes []string }
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	seen := map[string]bool{}
	for _, c := range res.Codes {
		if !recoveryCode.MatchString(c) || seen[c] {
			t.Fatalf("code %q in %v", c, res.Codes)
		}
		seen[c] = true
	}
	if len(res.Codes) != 10 {
		t.Fatalf("%d codes", len(res.Codes))
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.recovery_codes_regenerated' AND actor_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d audit rows", n)
	}
	if w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "recovery_code", "recoveryCode": "4444eeee4444eeee"}); w.Code != 401 {
		t.Fatalf("an old code still works: %d", w.Code)
	}
	if w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "recovery_code", "recoveryCode": res.Codes[3]}); w.Code != 200 {
		t.Fatalf("a new code does not work: %d %s", w.Code, w.Body.String())
	}
}

// Without a confirmed authenticator, or from a session that is not two-step verified, there is
// nothing to regenerate: 409, nothing written.
func TestRegenerateRecoveryCodesNeedsAVerifiedAuthenticator(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example") // no authenticator
	w := e.write(http.MethodPost, "/api/v1/me/two-step/recovery-codes", tok, nil)
	if w.Code != 409 || !strings.Contains(w.Body.String(), `"code":"two_step_not_enabled"`) {
		t.Fatalf("no authenticator: %d %s", w.Code, w.Body.String())
	}
	// A session from before enrolment is not two-step verified.
	e.enrol(userB1, tenantB)
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/recovery-codes", tok, nil); w.Code != 409 {
		t.Fatalf("unverified session: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM mfa_recovery_codes WHERE user_id = $1`, userB1); n != 0 {
		t.Fatalf("%d codes written", n)
	}
}

// D7 P3 (owner): enrolment and recovery-code regeneration are limited to 10 per hour per
// session, counting every request.
func TestTwoStepSettingsAreRateLimitedPerSession(t *testing.T) {
	e := newEnv(t)
	a := e.enrol(userA1, tenantA)
	tok, _ := e.verified("asha@tenant-a.example", a, false)
	for i := 0; i < 10; i++ {
		if w := e.write(http.MethodPost, "/api/v1/me/two-step/recovery-codes", tok, nil); w.Code != 200 {
			t.Fatalf("request %d: %d", i+1, w.Code)
		}
	}
	w := e.write(http.MethodPost, "/api/v1/me/two-step/recovery-codes", tok, nil)
	if w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatalf("request 11: %d", w.Code)
	}
}

// startTotp starts enrolment and returns the raw secret decoded from the response.
func (e *env) startTotp(tok string) ([]byte, map[string]string) {
	e.t.Helper()
	w := e.write(http.MethodPost, "/api/v1/me/two-step/totp", tok, map[string]any{"currentPassword": goodPass}) // D-04
	var res map[string]string
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
		e.t.Fatalf("start enrolment: %d %s", w.Code, w.Body.String())
	}
	secret, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(res["secret"])
	if err != nil {
		e.t.Fatalf("secret %q: %v", res["secret"], err)
	}
	return secret, res
}

// AUTH-011: enrolment stores a new secret encrypted for this user (D4) and returns it once;
// confirming with a current code turns two-step on, returns 10 recovery codes once, marks
// this session verified, revokes the user's other unverified sessions, and is audited. The
// next sign-in asks for a code.
func TestTotpEnrolment(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	other := e.signedIn("bala@tenant-b.example")
	secret, res := e.startTotp(tok)
	if len(secret) != 20 || res["otpauthUri"] != "otpauth://totp/ACUBE%20HRMS:bala%40tenant-b.example?secret="+res["secret"]+"&issuer=ACUBE%20HRMS" {
		t.Fatalf("enrolment %v", res)
	}
	var ct []byte
	if err := e.d.Owner(t).QueryRow(t.Context(), `SELECT secret_ciphertext FROM mfa_totp_factors WHERE user_id = $1 AND confirmed_at IS NULL`, userB1).Scan(&ct); err != nil {
		t.Fatal(err)
	}
	if got, err := e.fields.Open(identity.TOTPSecretContext(userB1), ct); err != nil || !bytes.Equal(got, secret) {
		t.Fatalf("stored secret does not open to the shown one: %v", err)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.totp_enrolment_started' AND actor_user_id = $1 AND request_id IS NOT NULL`, userB1); n != 1 {
		t.Fatalf("%d start audit rows", n)
	}

	for name, body := range map[string]any{"wrong code": map[string]any{"otp": "000000"}, "stale code": map[string]any{"otp": totp.Code(secret, time.Now().Unix()/totp.Period-3)}} {
		if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, body); w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/otp"`) {
			t.Fatalf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
	w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": now6(secret)})
	if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
		t.Fatalf("confirm: %d %s", w.Code, w.Body.String())
	}
	var codes struct{ Codes []string }
	_ = json.Unmarshal(w.Body.Bytes(), &codes)
	if len(codes.Codes) != 10 || !recoveryCode.MatchString(codes.Codes[0]) {
		t.Fatalf("codes %v", codes.Codes)
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND mfa_verified_at IS NOT NULL AND revoked_at IS NULL`, tok); n != 1 {
		t.Fatal("the confirming session is not verified")
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", other); w.Code != 401 {
		t.Fatalf("another unverified session survived enrolment: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.totp_enabled' AND actor_user_id = $1`, userB1); n != 1 {
		t.Fatalf("%d enabled audit rows", n)
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", tok); !strings.Contains(w.Body.String(), `"twoStepEnabled":true`) {
		t.Fatalf("session after enrolment: %s", w.Body.String())
	}
	e.exec(`UPDATE mfa_totp_factors SET last_totp_step = NULL`)
	e.verified("bala@tenant-b.example", secret, false)
	if w := e.twoStep(e.challenge("bala@tenant-b.example"), map[string]any{"method": "recovery_code", "recoveryCode": codes.Codes[9]}); w.Code != 200 {
		t.Fatalf("a returned recovery code does not work: %d", w.Code)
	}
}

// Starting again replaces the pending secret: a code from the old one no longer confirms.
// With nothing pending, confirming is the same 422.
func TestTotpEnrolmentRestartReplacesTheSecret(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": "123456"}); w.Code != 422 {
		t.Fatalf("nothing pending: %d %s", w.Code, w.Body.String())
	}
	old, _ := e.startTotp(tok)
	fresh, _ := e.startTotp(tok)
	if bytes.Equal(old, fresh) {
		t.Fatal("the same secret twice")
	}
	if now6(old) != now6(fresh) {
		if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": now6(old)}); w.Code != 422 {
			t.Fatalf("the replaced secret confirmed: %d", w.Code)
		}
	}
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": now6(fresh)}); w.Code != 200 {
		t.Fatalf("the new secret: %d %s", w.Code, w.Body.String())
	}
}

// A user with two-step on cannot start or confirm another enrolment (design 11.6:
// re-enrolment goes through removeTotp); the authenticator is unchanged.
func TestTotpEnrolmentWhenAlreadyEnabled(t *testing.T) {
	e := newEnv(t)
	a := e.enrol(userA1, tenantA)
	tok, _ := e.verified("asha@tenant-a.example", a, false)
	w := e.write(http.MethodPost, "/api/v1/me/two-step/totp", tok, nil)
	if w.Code != 409 || !strings.Contains(w.Body.String(), `"code":"two_step_already_enabled"`) {
		t.Fatalf("start: %d %s", w.Code, w.Body.String())
	}
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": now6(a)}); w.Code != 422 {
		t.Fatalf("confirm: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action IN ('auth.totp_enrolment_started', 'auth.totp_enabled')`); n != 0 {
		t.Fatalf("%d audit rows for refused enrolment", n)
	}
	e.exec(`UPDATE mfa_totp_factors SET last_totp_step = NULL`)
	e.verified("asha@tenant-a.example", a, false) // the original authenticator still works
}

// ADR-007: turning two-step off needs a recently verified session and re-authentication with
// the current password or a current code. It removes the authenticator and the recovery codes,
// is audited by the database, and the next sign-in asks for no code.
func TestRemoveTotp(t *testing.T) {
	e := newEnv(t)
	a, b := e.enrol(userA1, tenantA), e.enrol(userB1, tenantB)
	e.exec(`INSERT INTO mfa_recovery_codes (tenant_id, user_id, code_hash) VALUES ($1, $2, sha256(convert_to('5555ffff5555ffff', 'UTF8')))`, tenantA, userA1)
	ta, _ := e.verified("asha@tenant-a.example", a, false)
	tb, _ := e.verified("bala@tenant-b.example", b, false)
	noCSRF := func(r *http.Request) { r.Header.Del("X-CSRF-Token") }
	if w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", ta, map[string]any{"method": "password", "currentPassword": goodPass}, noCSRF); w.Code != 403 {
		t.Fatalf("no CSRF token: %d", w.Code)
	}
	if w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", ta, map[string]any{"method": "password", "currentPassword": goodPass}); w.Code != 204 {
		t.Fatalf("password: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT (SELECT count(*) FROM mfa_totp_factors WHERE user_id = $1) + (SELECT count(*) FROM mfa_recovery_codes WHERE user_id = $1)`, userA1); n != 0 {
		t.Fatalf("%d rows left", n)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.totp_removed' AND actor_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d audit rows", n)
	}
	if w := e.signIn("asha@tenant-a.example", goodPass); cookie(w, "__Host-acube_session") == nil {
		t.Fatalf("still challenged after removal: %d %s", w.Code, w.Body.String())
	}
	e.exec(`UPDATE mfa_totp_factors SET last_totp_step = NULL`)
	if w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", tb, map[string]any{"method": "totp", "otp": now6(b)}); w.Code != 204 {
		t.Fatalf("totp: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM mfa_totp_factors WHERE user_id = $1`, userB1); n != 0 {
		t.Fatal("the authenticator was not removed")
	}
}

// Wrong, missing or reused credentials are one 422 and remove nothing; a session verified too
// long ago (or never) is 403 recent_two_step_required.
func TestRemoveTotpRefusals(t *testing.T) {
	e := newEnv(t)
	a := e.enrol(userA1, tenantA)
	tok, _ := e.verified("asha@tenant-a.example", a, false)
	used := now6(a) // accepted by the sign-in just now
	for name, body := range map[string]any{
		"wrong password":   map[string]any{"method": "password", "currentPassword": "wrong-password"},
		"missing password": map[string]any{"method": "password"},
		"wrong code":       map[string]any{"method": "totp", "otp": "000000"},
		"missing code":     map[string]any{"method": "totp"},
		"reused code":      map[string]any{"method": "totp", "otp": used},
		"password as otp":  map[string]any{"method": "totp", "currentPassword": goodPass},
	} {
		// Each case starts from no counted failures: since D-04 (2026-12-20) the failures count
		// toward the lockout, which TestReauthCodeFailuresLockTheAuthenticator covers.
		e.exec(`UPDATE mfa_totp_factors SET failed_attempts = 0 WHERE user_id = $1`, userA1)
		e.exec(`UPDATE password_credentials SET failed_attempts = 0, first_failed_at = NULL WHERE user_id = $1`, userA1)
		w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", tok, body)
		got := problem(t, w)
		if w.Code != 422 {
			t.Errorf("%s: %s", name, got)
			continue
		}
		var p struct{ Errors []struct{ Code string } }
		_ = json.Unmarshal(w.Body.Bytes(), &p)
		if len(p.Errors) != 1 || p.Errors[0].Code != "invalid" {
			t.Errorf("%s: %s", name, got)
		}
	}
	if n := e.count(`SELECT count(*) FROM mfa_totp_factors WHERE user_id = $1`, userA1); n != 1 {
		t.Fatal("a refused removal removed the authenticator")
	}
	e.exec(`UPDATE sessions SET mfa_verified_at = now() - interval '1 day' WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, tok)
	w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", tok, map[string]any{"method": "password", "currentPassword": goodPass})
	if w.Code != 403 || !strings.Contains(w.Body.String(), `"code":"recent_two_step_required"`) {
		t.Fatalf("stale verification: %d %s", w.Code, w.Body.String())
	}
	e.exec(`UPDATE sessions SET mfa_verified_at = NULL WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, tok)
	if w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", tok, map[string]any{"method": "password", "currentPassword": goodPass}); w.Code != 403 {
		t.Fatalf("unverified session: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM mfa_totp_factors WHERE user_id = $1`, userA1); n != 1 {
		t.Fatal("removed without a recent verification")
	}
}

// KL-63: a trusted browser is listed with the user agent it was trusted from, so people can tell
// which is which before forgetting one.
func TestTrustedDeviceKeepsItsUserAgent(t *testing.T) {
	e := newEnv(t)
	a := e.enrol(userA1, tenantA)
	e.exec(`UPDATE mfa_totp_factors SET last_totp_step = NULL`)
	ua := "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15"
	w := e.twoStep(e.challenge("asha@tenant-a.example"), map[string]any{"method": "totp", "otp": now6(a), "trustDevice": true},
		func(r *http.Request) { r.Header.Set("User-Agent", ua) })
	sc := cookie(w, "__Host-acube_session")
	if w.Code != 200 || sc == nil {
		t.Fatalf("two-step: %d %s", w.Code, w.Body.String())
	}
	var res struct {
		Data []struct {
			UserAgent *string `json:"userAgent"`
		} `json:"data"`
	}
	got := e.call(http.MethodGet, "/api/v1/me/trusted-devices", sc.Value)
	if err := json.Unmarshal(got.Body.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	if len(res.Data) != 1 || res.Data[0].UserAgent == nil || *res.Data[0].UserAgent != ua {
		t.Fatalf("devices: %s", got.Body.String())
	}
}
