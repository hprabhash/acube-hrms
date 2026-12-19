//go:build integration

package access_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// TestAccountRecovery: Z-05 (owner decision D-03; KL-18, KL-24). "Recover user accounts"
// (users.recovery.manage, Organization admin by default) changes a sign-in email, resets an
// authenticator or unlinks Google. An unprotected person is recovered at once; a protected one
// (holding sensitive permissions) waits for a second administrator, who sees the address asked for.
func TestAccountRecovery(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey() // the old-address notice is queued only while a mailer key is active
	asha := admin(e)
	dev := e.User(apitest.TenantA, "dev@tenant-a.example", "Dev D")
	e.GrantRoleKey(dev, "employee")
	e.GrantRoleKey(dev, "org_admin")
	d := e.SignIn("dev@tenant-a.example")
	e.VerifySessions(dev)
	plain := e.User(apitest.TenantA, "plain@tenant-a.example", "Plain P")
	e.GrantRoleKey(plain, "employee")
	p := e.SignIn("plain@tenant-a.example")
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	e.GrantRoleKey(chitra, "hr") // sensitive permissions: a protected target
	hr := e.SignIn("chitra@tenant-a.example")
	e.VerifySessions(chitra)

	rec := func(s apitest.Session, user string, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/users/"+user+"/recovery", s, body)
	}
	// Only a holder of the permission; HR has users.manage but not this.
	apitest.Status(t, rec(hr, plain, map[string]any{"action": "reset_authenticator"}), 403, "HR without Recover user accounts")
	apitest.Status(t, rec(asha, plain, map[string]any{"action": "change_email"}), 422, "an email change without the address")
	apitest.Status(t, rec(asha, plain, map[string]any{"action": "change_email", "email": "dev@tenant-a.example"}), 422, "an address in use")
	apitest.Status(t, rec(asha, plain, map[string]any{"action": "bogus"}), 422, "an unknown action")
	if pr := apitest.JSON[problem](t, rec(asha, apitest.UserA1, map[string]any{"action": "reset_authenticator"}), 403); pr.Code != "delegation_self" {
		t.Fatalf("own account: %s", pr.Code)
	}
	if pr := apitest.JSON[problem](t, rec(asha, plain, map[string]any{"action": "reset_authenticator"}), 409); pr.Code != "no_change" {
		t.Fatalf("nothing to reset: %s", pr.Code)
	}

	// An unprotected person: done at once; signed out; the new address is shown.
	type account struct{ ID, Email string }
	a := apitest.JSON[account](t, rec(asha, plain, map[string]any{"action": "change_email", "email": "plain.new@tenant-a.example"}), 200)
	if a.ID != plain || a.Email != "plain.new@tenant-a.example" {
		t.Fatalf("recovered account %+v", a)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", p, nil), 401, "the recovered person's session ended")
	if e.Count(`SELECT count(*) FROM app.auth_email_outbox WHERE user_id = $1 AND kind = 'email_changed_notice' AND recipient_email = 'plain@tenant-a.example'`, plain) != 1 {
		t.Fatal("the old address was not told")
	}
	if e.Count(`SELECT count(*) FROM recovery_restrictions WHERE target_user_id = $1 AND set_email = 'plain.new@tenant-a.example'`, plain) != 1 {
		t.Fatal("the restriction does not keep the address it set (KL-24)")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE entity_id = $1 AND action = 'user.email_changed' AND actor_user_id = $2`, plain, apitest.UserA1) != 1 {
		t.Fatal("not audited")
	}
	// The recoverer is restricted for that person now (v16 11.17).
	e.Exec(`INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES ($1, $2, '\x01', now())`, plain, apitest.TenantA)
	if pr := apitest.JSON[problem](t, rec(asha, plain, map[string]any{"action": "reset_authenticator"}), 403); pr.Code != "restricted_actor" {
		t.Fatalf("recovering again: %s", pr.Code)
	}
	apitest.Status(t, rec(d, plain, map[string]any{"action": "reset_authenticator"}), 200, "another administrator resets the authenticator")
	if e.Count(`SELECT count(*) FROM mfa_totp_factors WHERE user_id = $1`, plain) != 0 {
		t.Fatal("the authenticator was not removed")
	}

	// A protected person: a request; the second administrator sees the address and approves.
	r := apitest.JSON[struct{ RequestID, Status string }](t, rec(asha, chitra, map[string]any{"action": "change_email", "email": "chitra.new@tenant-a.example"}), 202)
	if r.Status != "pending" {
		t.Fatalf("pending %+v", r)
	}
	type listed struct {
		ID, Action, TargetState string
		NewEmail                *string
		MayDecide               bool
	}
	var req *listed
	for _, x := range apitest.JSON[struct{ Data []listed }](t, e.Do(http.MethodGet, "/api/v1/account-action-requests", d, nil), 200).Data {
		if x.ID == r.RequestID {
			req = &x
		}
	}
	if req == nil || req.Action != "change_email" || req.NewEmail == nil || *req.NewEmail != "chitra.new@tenant-a.example" || !req.MayDecide {
		t.Fatalf("the request as the approver sees it %+v", req)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/account-action-requests/"+r.RequestID+"/approve", d, map[string]any{"targetState": req.TargetState}), 204, "approve")
	if e.Count(`SELECT count(*) FROM users WHERE id = $1 AND email = 'chitra.new@tenant-a.example'`, chitra) != 1 {
		t.Fatal("the approved change was not made")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", hr, nil), 401, "the protected person's session ended")
}

// TestForgetTrustedBrowsers: KL-19. users.manage ends another person's trusted browsers; never
// one's own, and never by an administrator whose recovery of that person is open (v16 11.17).
func TestForgetTrustedBrowsers(t *testing.T) {
	e := apitest.New(t)
	asha := admin(e)
	plain := e.User(apitest.TenantA, "plain@tenant-a.example", "Plain P")
	e.GrantRoleKey(plain, "employee")
	p := e.SignIn("plain@tenant-a.example")
	e.Exec(`INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at) VALUES ($1, $2, sha256('t1'), now() + interval '30 days'), ($1, $2, sha256('t2'), now() + interval '30 days')`,
		apitest.TenantA, plain)

	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/users/"+plain+"/trusted-devices", p, nil), 403, "without users.manage")
	if pr := apitest.JSON[problem](t, e.Do(http.MethodDelete, "/api/v1/users/"+apitest.UserA1+"/trusted-devices", asha, nil), 403); pr.Code != "delegation_self" {
		t.Fatalf("own browsers: %s", pr.Code)
	}
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/users/"+plain+"/trusted-devices", asha, nil), 204, "forget")
	if e.Count(`SELECT count(*) FROM trusted_devices WHERE user_id = $1 AND revoked_at IS NULL`, plain) != 0 {
		t.Fatal("a trusted browser is still in effect")
	}
	if e.Count(`SELECT count(*) FROM sessions WHERE user_id = $1 AND revoked_at IS NULL`, plain) != 1 {
		t.Fatal("forgetting browsers must not end sessions")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE entity_id = $1 AND action = 'user.trusted_devices_revoked' AND (details ->> 'revoked_count')::int = 2`, plain) != 1 {
		t.Fatal("not audited with the count")
	}
}
