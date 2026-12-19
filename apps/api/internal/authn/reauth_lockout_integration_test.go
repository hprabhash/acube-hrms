//go:build integration

package authn

import (
	"net/http"
	"strings"
	"testing"
)

// sessionLive reports whether a session token still names a live session.
func (e *env) sessionLive(tok string) bool {
	e.t.Helper()
	return e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND revoked_at IS NULL`, tok) == 1
}

// D-04 (owner, 2026-12-20; KL-51): a wrong current password typed to change the password counts
// toward the account's sign-in lockout (5 in 15 minutes). The failure that reaches it locks
// password sign-in and signs the person out of every session, with a clear 401.
func TestReauthPasswordFailuresReachTheSignInLockout(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	other := e.signedIn("bala@tenant-b.example")
	before := e.count(`SELECT count(*) FROM password_credentials WHERE user_id = $1 AND password_hash IS NOT NULL`, userB1)
	for i := range 4 {
		w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": "wrong-password", "newPassword": "A-Brand-New-Password-7"})
		if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/currentPassword"`) {
			t.Fatalf("failure %d: %d %s", i+1, w.Code, w.Body.String())
		}
	}
	if !e.sessionLive(tok) || !e.sessionLive(other) {
		t.Fatal("signed out before the lockout")
	}
	w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": "wrong-password", "newPassword": "A-Brand-New-Password-7"})
	if w.Code != 401 || !strings.Contains(w.Body.String(), `"code":"reauth_locked"`) {
		t.Fatalf("the fifth failure: %d %s", w.Code, w.Body.String())
	}
	if e.sessionLive(tok) || e.sessionLive(other) {
		t.Fatal("the lockout did not sign the person out everywhere")
	}
	if n := e.count(`SELECT count(*) FROM password_credentials WHERE user_id = $1 AND locked_until > now()`, userB1); n != 1 {
		t.Fatal("password sign-in is not locked")
	}
	if w := e.signIn("bala@tenant-b.example", goodPass); w.Code == 200 {
		t.Fatal("the right password still signs in during the lock")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.reauth_failed' AND entity_id = $1`, userB1); n != 5 {
		t.Fatalf("%d auth.reauth_failed rows, want 5", n)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.reauth_locked' AND entity_id = $1`, userB1); n != 1 {
		t.Fatalf("%d auth.reauth_locked rows", n)
	}
	if n := e.count(`SELECT count(*) FROM password_credentials WHERE user_id = $1 AND password_hash IS NOT NULL`, userB1); n != before {
		t.Fatal("a refused change altered the password")
	}
}

// D-04: failures on the sign-in page and in a session add up to the same lockout.
func TestSignInAndReauthFailuresShareTheLockout(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	for range 3 {
		if w := e.signIn("bala@tenant-b.example", "wrong-password"); w.Code == 200 {
			t.Fatal("a wrong password signed in")
		}
	}
	e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": "wrong-password", "newPassword": "A-Brand-New-Password-7"})
	w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": "wrong-password", "newPassword": "A-Brand-New-Password-7"})
	if w.Code != 401 || !strings.Contains(w.Body.String(), `"code":"reauth_locked"`) {
		t.Fatalf("3 sign-in and 2 in-session failures did not lock: %d %s", w.Code, w.Body.String())
	}
}

// D-04: wrong authenticator codes typed to turn two-step off count toward the authenticator's
// lock (3 attempts); the third locks it and signs the person out.
func TestReauthCodeFailuresLockTheAuthenticator(t *testing.T) {
	e := newEnv(t)
	secret := e.enrol(userA1, tenantA)
	tok, _ := e.verified("asha@tenant-a.example", secret, false)
	wrong := "000000"
	if now6(secret) == wrong {
		wrong = "111111"
	}
	for i := range 2 {
		w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", tok, map[string]any{"method": "totp", "otp": wrong})
		if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/otp"`) {
			t.Fatalf("failure %d: %d %s", i+1, w.Code, w.Body.String())
		}
	}
	w := e.write(http.MethodDelete, "/api/v1/me/two-step/totp", tok, map[string]any{"method": "totp", "otp": wrong})
	if w.Code != 401 || !strings.Contains(w.Body.String(), `"code":"reauth_locked"`) {
		t.Fatalf("the third failure: %d %s", w.Code, w.Body.String())
	}
	if e.sessionLive(tok) {
		t.Fatal("still signed in")
	}
	if n := e.count(`SELECT count(*) FROM mfa_totp_factors WHERE user_id = $1 AND locked_until > now() AND confirmed_at IS NOT NULL`, userA1); n != 1 {
		t.Fatal("the authenticator is not locked; two-step is still on")
	}
}

// D-04 (KL-53): starting enrolment needs the current password typed again, however recent the
// sign-in: without it 403 reauth_required, a wrong one 422 counted toward the lockout, the right
// one starts enrolment. A person without a password (Google only) re-confirms by signing in with
// Google: within 10 minutes of that sign-in they may start, after it 403 sign_in_again_required.
func TestStartingEnrolmentNeedsThePasswordAgain(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp", tok, nil); w.Code != 403 || !strings.Contains(w.Body.String(), `"code":"reauth_required"`) {
		t.Fatalf("no password, fresh sign-in: %d %s", w.Code, w.Body.String())
	}
	w := e.write(http.MethodPost, "/api/v1/me/two-step/totp", tok, map[string]any{"currentPassword": "wrong-password"})
	if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/currentPassword"`) {
		t.Fatalf("wrong password: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.reauth_failed' AND entity_id = $1`, userB1); n != 1 {
		t.Fatalf("the wrong password was not counted (%d)", n)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.totp_enrolment_started' AND actor_user_id = $1`, userB1); n != 0 {
		t.Fatalf("a refused start was audited as started (%d)", n)
	}
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp", tok, map[string]any{"currentPassword": goodPass}); w.Code != 200 {
		t.Fatalf("the right password: %d %s", w.Code, w.Body.String())
	}

	// Google only: no password to type.
	other := e.signedIn("bala@tenant-b.example")
	e.exec(`DELETE FROM password_credentials WHERE user_id = $1`, userB1)
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp", other, nil); w.Code != 200 {
		t.Fatalf("Google only, fresh sign-in: %d %s", w.Code, w.Body.String())
	}
	e.exec(`UPDATE sessions SET created_at = now() - interval '11 minutes' WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, other)
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp", other, nil); w.Code != 403 || !strings.Contains(w.Body.String(), `"code":"sign_in_again_required"`) {
		t.Fatalf("Google only, old sign-in: %d %s", w.Code, w.Body.String())
	}
}

// D-04: wrong enrolment codes count toward the authenticator lock; turning two-step on emails
// the owner (security.two_step_enabled, mandatory email).
func TestEnrolmentCodesCountAndTheOwnerIsEmailed(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	secret, _ := e.startTotp(tok)
	wrong := "000000"
	if now6(secret) == wrong {
		wrong = "111111"
	}
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": wrong}); w.Code != 422 {
		t.Fatalf("wrong code: %d", w.Code)
	}
	if n := e.count(`SELECT failed_attempts FROM mfa_totp_factors WHERE user_id = $1`, userB1); n != 1 {
		t.Fatalf("the wrong enrolment code was not counted (%d)", n)
	}
	if w := e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": now6(secret)}); w.Code != 200 {
		t.Fatalf("confirm: %d %s", w.Code, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM notifications WHERE notification_type = 'security.two_step_enabled' AND recipient_user_id = $1`, userB1); n != 1 {
		t.Fatalf("%d two-step notices", n)
	}
	if n := e.count(`SELECT count(*) FROM app.notification_types WHERE notification_type = 'security.two_step_enabled' AND email AND mandatory`); n != 1 {
		t.Fatal("the notice is not a mandatory email")
	}
}

// D-04: three wrong enrolment codes lock the pending authenticator and sign the person out.
func TestEnrolmentCodeFailuresLock(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	secret, _ := e.startTotp(tok)
	wrong := "000000"
	if now6(secret) == wrong {
		wrong = "111111"
	}
	var w interface{ Result() *http.Response }
	for range 3 {
		w = e.write(http.MethodPost, "/api/v1/me/two-step/totp/confirm", tok, map[string]any{"otp": wrong})
	}
	if r := w.Result(); r.StatusCode != 401 {
		t.Fatalf("the third wrong code: %d", r.StatusCode)
	}
	if e.sessionLive(tok) {
		t.Fatal("still signed in")
	}
}
