//go:build integration

package platformadmin_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// IMP-129: the platform zone over the real database. Synthetic data only (platform.example,
// tenant-a.example). Red first: before IMP-129 every platform operation answered 404 unserved.

const base = "/api/v1/platform"

func problemCode(t *testing.T, body string) string {
	t.Helper()
	var p struct{ Code string }
	_ = json.Unmarshal([]byte(body), &p)
	return p.Code
}

func TestPlatformSignInAndFirstEnrolment(t *testing.T) {
	e := apitest.New(t)
	a := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")

	// A wrong password: the one generic 401, audited as a failed sign-in.
	w := e.PlatformDo(http.MethodPost, base+"/auth/sign-in", nil, "", map[string]any{"email": a.Email, "password": "Wrong-Horse-Battery-0"})
	apitest.Status(t, w, http.StatusUnauthorized, "wrong password")
	if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE action = 'platform.sign_in_failed' AND platform_user_id = $1`, a.ID); n != 1 {
		t.Fatalf("sign-in failures audited %d, want 1", n)
	}
	// An unknown address: the same 401.
	w = e.PlatformDo(http.MethodPost, base+"/auth/sign-in", nil, "", map[string]any{"email": "nobody@platform.example", "password": apitest.Password})
	apitest.Status(t, w, http.StatusUnauthorized, "unknown admin")

	s := e.PlatformSignIn(a.Email)
	if s.Token == "" || s.CSRF == "" {
		t.Fatal("no platform session or CSRF token")
	}
	sess := apitest.JSON[struct {
		TwoStepEnrolled, TwoStepVerified bool
		Admin                            struct{ Email string }
	}](t, e.P(http.MethodGet, base+"/auth/session", s, nil), http.StatusOK)
	if sess.TwoStepEnrolled || sess.TwoStepVerified || sess.Admin.Email != a.Email {
		t.Fatalf("new session: %+v", sess)
	}

	// Unverified: nothing but the session, sign-out and two-step.
	for _, p := range []string{"/tenants", "/overview", "/audit-events"} {
		apitest.Status(t, e.P(http.MethodGet, base+p, s, nil), http.StatusUnauthorized, "unverified "+p)
	}
	// Verify before enrolment: 409 two_step_not_enrolled.
	w = e.P(http.MethodPost, base+"/auth/two-step", s, map[string]any{"method": "totp", "otp": "123456"})
	if b := apitest.Status(t, w, http.StatusConflict, "verify before enrolment"); problemCode(t, b) != "two_step_not_enrolled" {
		t.Fatalf("code %s", b)
	}

	// CSRF is required for the start.
	w = e.PlatformDo(http.MethodPost, base+"/auth/two-step/totp", s.Cookies(), "", map[string]any{"enrolmentCode": a.Enrol})
	apitest.Status(t, w, http.StatusForbidden, "start without CSRF")

	// A body outside the schema is 422 validation_failed and is not counted.
	w = e.P(http.MethodPost, base+"/auth/two-step/totp", s, map[string]any{"enrolmentCode": strings.Repeat("a", 65)})
	if b := apitest.Status(t, w, http.StatusUnprocessableEntity, "too long"); problemCode(t, b) != "validation_failed" {
		t.Fatalf("too long: %s", b)
	}
	if n := e.Count(`SELECT otp_failed_attempts FROM platform_users WHERE id = $1`, a.ID); n != 0 {
		t.Fatalf("a schema refusal was counted: %d", n)
	}

	// E10: a wrong, an empty and a malformed code are each counted; the third locks.
	for i, code := range []any{"0000000000000000000000000000000000000000000000000000000000000000", "", "not-a-code"} {
		w = e.P(http.MethodPost, base+"/auth/two-step/totp", s, map[string]any{"enrolmentCode": code})
		if b := apitest.Status(t, w, http.StatusUnprocessableEntity, "wrong enrolment code"); problemCode(t, b) != "enrolment_code_invalid" {
			t.Fatalf("attempt %d: %s", i, b)
		}
		if n := e.Count(`SELECT otp_failed_attempts FROM platform_users WHERE id = $1`, a.ID); n != i+1 {
			t.Fatalf("attempt %d counted %d", i, n)
		}
	}
	// Locked: even the right code is 429 two_step_locked with Retry-After, and not counted.
	w = e.P(http.MethodPost, base+"/auth/two-step/totp", s, map[string]any{"enrolmentCode": a.Enrol})
	if b := apitest.Status(t, w, http.StatusTooManyRequests, "locked"); problemCode(t, b) != "two_step_locked" {
		t.Fatalf("locked: %s", b)
	}
	if ra := w.Header().Get("Retry-After"); ra == "" || ra == "0" {
		t.Fatalf("Retry-After %q", ra)
	}
	if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE action = 'platform.totp_enrolment_failed' AND platform_user_id = $1`, a.ID); n != 4 {
		t.Fatalf("enrolment failures audited %d, want 4", n)
	}
	if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE details::text LIKE '%' || $1 || '%'`, a.Enrol); n != 0 {
		t.Fatal("the enrolment code reached the audit")
	}
	if strings.Contains(e.Logs(), a.Enrol) {
		t.Fatal("the enrolment code reached the logs")
	}

	// After the lock: the right code starts the enrolment, no-store.
	e.Exec(`UPDATE platform_users SET otp_locked_until = now() - interval '1 second' WHERE id = $1`, a.ID)
	w = e.P(http.MethodPost, base+"/auth/two-step/totp", s, map[string]any{"enrolmentCode": a.Enrol})
	st := apitest.JSON[struct{ Secret, OtpauthUri string }](t, w, http.StatusOK)
	if w.Header().Get("Cache-Control") != "no-store" || st.Secret == "" || !strings.HasPrefix(st.OtpauthUri, "otpauth://totp/ACUBE%20HRMS%20Platform:") {
		t.Fatalf("start: %q %+v", w.Header().Get("Cache-Control"), st)
	}
	if strings.Contains(e.Logs(), st.Secret) {
		t.Fatal("the authenticator secret reached the logs")
	}
	secret := apitest.TOTPSecret(st.Secret)

	// Another session of the same admin cannot confirm (r5 C.4).
	other := e.PlatformSignIn(a.Email)
	w = e.P(http.MethodPost, base+"/auth/two-step/totp/confirm", other, map[string]any{"otp": apitest.TOTPNow(secret)})
	apitest.Status(t, w, http.StatusUnprocessableEntity, "confirm from another session")

	// A wrong confirmation code is counted (U-5).
	w = e.P(http.MethodPost, base+"/auth/two-step/totp/confirm", s, map[string]any{"otp": "000000"})
	apitest.Status(t, w, http.StatusUnprocessableEntity, "wrong confirmation code")
	if n := e.Count(`SELECT otp_failed_attempts FROM platform_users WHERE id = $1`, a.ID); n != 1 {
		t.Fatalf("wrong confirmation counted %d", n)
	}

	w = e.P(http.MethodPost, base+"/auth/two-step/totp/confirm", s, map[string]any{"otp": apitest.TOTPNow(secret)})
	rc := apitest.JSON[struct{ Codes []string }](t, w, http.StatusOK)
	if len(rc.Codes) == 0 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("confirm: %d codes, %q", len(rc.Codes), w.Header().Get("Cache-Control"))
	}
	v := apitest.PlatformSessionFrom(w, apitest.PlatformSession{})
	if v.Token == "" || v.Token == s.Token {
		t.Fatal("confirmation did not rotate the session")
	}
	apitest.Status(t, e.P(http.MethodGet, base+"/auth/session", s, nil), http.StatusUnauthorized, "the old session after confirmation")
	v.CSRF = e.PlatformCSRF(v)
	apitest.Status(t, e.P(http.MethodGet, base+"/overview", v, nil), http.StatusOK, "verified overview")

	// Starting again once confirmed: 409.
	w = e.P(http.MethodPost, base+"/auth/two-step/totp", v, map[string]any{"enrolmentCode": a.Enrol})
	apitest.Status(t, w, http.StatusConflict, "start after confirmation")

	// Regenerate recovery codes: no-store; the old ones stop working.
	w = e.P(http.MethodPost, base+"/auth/two-step/recovery-codes", v, nil)
	rc2 := apitest.JSON[struct{ Codes []string }](t, w, http.StatusOK)
	if len(rc2.Codes) == 0 || rc2.Codes[0] == rc.Codes[0] || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("recovery codes not regenerated")
	}

	// Sign out, then the session is gone.
	apitest.Status(t, e.P(http.MethodPost, base+"/auth/sign-out", v, nil), http.StatusNoContent, "sign out")
	apitest.Status(t, e.P(http.MethodGet, base+"/auth/session", v, nil), http.StatusUnauthorized, "after sign-out")

	// A later sign-in: an old recovery code fails; a new one verifies.
	s2 := e.PlatformSignIn(a.Email)
	w = e.P(http.MethodPost, base+"/auth/two-step", s2, map[string]any{"method": "recovery_code", "recoveryCode": rc.Codes[0]})
	apitest.Status(t, w, http.StatusUnprocessableEntity, "a replaced recovery code")
	w = e.P(http.MethodPost, base+"/auth/two-step", s2, map[string]any{"method": "recovery_code", "recoveryCode": rc2.Codes[0]})
	apitest.Status(t, w, http.StatusOK, "a recovery code")
}

func TestPlatformTwoStepCountsAndLocks(t *testing.T) {
	e := apitest.New(t)
	a := e.NewPlatformAdmin("ravi@platform.example", "Ravi Platform")
	_, secret, _ := e.PlatformEnrolled(a)

	s := e.PlatformSignIn(a.Email)
	for i := 0; i < 3; i++ {
		w := e.P(http.MethodPost, base+"/auth/two-step", s, map[string]any{"method": "totp", "otp": "000000"})
		apitest.Status(t, w, http.StatusUnprocessableEntity, "wrong code")
	}
	if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE action = 'platform.two_step_failed' AND platform_user_id = $1`, a.ID); n != 3 {
		t.Fatalf("two-step failures audited %d", n)
	}
	next := totp.Code(secret, time.Now().Unix()/totp.Period+1)
	w := e.P(http.MethodPost, base+"/auth/two-step", s, map[string]any{"method": "totp", "otp": next})
	if b := apitest.Status(t, w, http.StatusTooManyRequests, "locked two-step"); problemCode(t, b) != "two_step_locked" || w.Header().Get("Retry-After") == "" {
		t.Fatalf("locked: %s", b)
	}
	e.Exec(`UPDATE platform_users SET otp_locked_until = NULL, otp_failed_attempts = 0 WHERE id = $1`, a.ID)
	w = e.P(http.MethodPost, base+"/auth/two-step", s, map[string]any{"method": "totp", "otp": next})
	apitest.Status(t, w, http.StatusOK, "verify")
	v := apitest.PlatformSessionFrom(w, apitest.PlatformSession{})
	if v.Token == "" || v.Token == s.Token {
		t.Fatal("verification did not rotate the session")
	}
	// Verified already: 409.
	v.CSRF = e.PlatformCSRF(v)
	w = e.P(http.MethodPost, base+"/auth/two-step", v, map[string]any{"method": "totp", "otp": "000000"})
	if b := apitest.Status(t, w, http.StatusConflict, "verify twice"); problemCode(t, b) != "two_step_already_verified" {
		t.Fatalf("twice: %s", b)
	}
}

// The zones never accept each other's sessions (X-14, ADR-008).
func TestPlatformAndTenantSessionsAreIsolated(t *testing.T) {
	e := apitest.New(t)
	a := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(a)
	ts := e.SignIn("asha@tenant-a.example")

	// A tenant session on the platform zone: 401, under either cookie name.
	for name, cookies := range map[string]map[string]string{
		"tenant cookie":                {apitest.TenantCookie: ts.Token},
		"tenant token as platform one": {apitest.PlatformCookie: ts.Token},
	} {
		apitest.Status(t, e.PlatformDo(http.MethodGet, base+"/auth/session", cookies, "", nil), http.StatusUnauthorized, name)
		apitest.Status(t, e.PlatformDo(http.MethodGet, base+"/tenants", cookies, "", nil), http.StatusUnauthorized, name)
	}
	// A platform session on the tenant zone: 401, under either cookie name.
	apitest.Status(t, e.PlatformDo(http.MethodGet, "/api/v1/auth/session", v.Cookies(), "", nil), http.StatusUnauthorized, "platform cookie on tenant zone")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", apitest.Session{Token: v.Token}, nil), http.StatusUnauthorized, "platform token as tenant one")

	// Holding both cookies: each zone reads its own only.
	both := map[string]string{apitest.TenantCookie: ts.Token, apitest.PlatformCookie: v.Token}
	apitest.Status(t, e.PlatformDo(http.MethodGet, base+"/tenants", both, "", nil), http.StatusOK, "both cookies, platform")
	apitest.Status(t, e.PlatformDo(http.MethodGet, "/api/v1/auth/session", both, "", nil), http.StatusOK, "both cookies, tenant")
	// The tenant CSRF token does not pass for the platform session.
	w := e.PlatformDo(http.MethodPost, base+"/tenants/"+apitest.TenantB+"/suspend", both, ts.CSRF, map[string]any{"reason": "Test"})
	apitest.Status(t, w, http.StatusForbidden, "tenant CSRF on the platform zone")
	// createTenant with an Idempotency-Key and both cookies stores nothing under the tenant session.
	e.MailerKey()
	w = e.PlatformDo(http.MethodPost, base+"/tenants", both, v.CSRF, map[string]any{"name": "Kestrel Labs", "slug": "kestrel-labs", "employeeIdPrefix": "KST",
		"timezone": "Asia/Kolkata", "firstAdmin": map[string]any{"email": "owner@kestrel.example", "displayName": "Kavya Rao"}}, "Idempotency-Key", "k-1")
	apitest.Status(t, w, http.StatusCreated, "create with both cookies")
	if n := e.Count(`SELECT count(*) FROM idempotency_keys`); n != 0 {
		t.Fatalf("a platform answer was stored under a tenant session: %d", n)
	}
}

func TestPlatformCompanies(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	a := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(a)

	body := map[string]any{"name": "Kestrel Labs", "legalName": "Kestrel Labs Pvt Ltd", "slug": "kestrel-labs", "employeeIdPrefix": "KST",
		"timezone": "Asia/Kolkata", "firstAdmin": map[string]any{"email": "owner@kestrel.example", "displayName": "Kavya Rao"}}
	w := e.P(http.MethodPost, base+"/tenants", v, body)
	created := apitest.JSON[struct{ Id, Name, Slug, Status, EmployeeIdPrefix string }](t, w, http.StatusCreated)
	if created.Status != "active" || created.EmployeeIdPrefix != "KST" || w.Header().Get("Location") != "/api/v1/platform/tenants/"+created.Id {
		t.Fatalf("created %+v %q", created, w.Header().Get("Location"))
	}
	// KL-114: a retry cannot create a second company; the slug or the prefix answers 409 with its field.
	for field, change := range map[string]map[string]any{"/slug": {"employeeIdPrefix": "KSX"}, "/employeeIdPrefix": {"slug": "kestrel-two"}} {
		b2 := map[string]any{}
		for k, x := range body {
			b2[k] = x
		}
		for k, x := range change {
			b2[k] = x
		}
		w = e.P(http.MethodPost, base+"/tenants", v, b2)
		b := apitest.Status(t, w, http.StatusConflict, "duplicate "+field)
		if problemCode(t, b) != "tenant_identifier_taken" || !strings.Contains(b, `"pointer":"`+field+`"`) {
			t.Fatalf("duplicate %s: %s", field, b)
		}
	}
	if n := e.Count(`SELECT count(*) FROM tenants WHERE name = 'Kestrel Labs'`); n != 1 {
		t.Fatalf("companies %d", n)
	}

	got := apitest.JSON[struct{ Id, Slug string }](t, e.P(http.MethodGet, base+"/tenants/"+created.Id, v, nil), http.StatusOK)
	if got.Slug != "kestrel-labs" {
		t.Fatalf("get %+v", got)
	}
	apitest.Status(t, e.P(http.MethodGet, base+"/tenants/00000000-0000-7000-8000-0000000000ff", v, nil), http.StatusNotFound, "unknown company")

	// Paging: limit 1 gives a cursor that reaches the next company.
	p1 := apitest.JSON[struct {
		Data []struct{ Id string }
		Page struct{ NextCursor *string }
	}](t, e.P(http.MethodGet, base+"/tenants?limit=1", v, nil), http.StatusOK)
	if len(p1.Data) != 1 || p1.Page.NextCursor == nil {
		t.Fatalf("page 1 %+v", p1)
	}
	p2 := apitest.JSON[struct{ Data []struct{ Id string } }](t, e.P(http.MethodGet, base+"/tenants?limit=1&cursor="+*p1.Page.NextCursor, v, nil), http.StatusOK)
	if len(p2.Data) != 1 || p2.Data[0].Id == p1.Data[0].Id {
		t.Fatalf("page 2 %+v", p2)
	}
	apitest.Status(t, e.P(http.MethodGet, base+"/tenants?cursor=bm90LWEtdXVpZA", v, nil), http.StatusUnprocessableEntity, "a bad cursor")
	// Suspend, again (409 no_change), reactivate.
	sus := apitest.JSON[struct {
		Status      string
		SuspendedAt *string
	}](t, e.P(http.MethodPost, base+"/tenants/"+created.Id+"/suspend", v, map[string]any{"reason": "Owner asked to pause"}), http.StatusOK)
	if sus.Status != "suspended" || sus.SuspendedAt == nil {
		t.Fatalf("suspend %+v", sus)
	}
	b := apitest.Status(t, e.P(http.MethodPost, base+"/tenants/"+created.Id+"/suspend", v, map[string]any{"reason": "Again"}), http.StatusConflict, "suspend twice")
	if problemCode(t, b) != "no_change" {
		t.Fatalf("twice: %s", b)
	}
	apitest.Status(t, e.P(http.MethodPost, base+"/tenants/00000000-0000-7000-8000-0000000000ff/suspend", v, map[string]any{"reason": "x"}), http.StatusNotFound, "suspend unknown")
	re := apitest.JSON[struct{ Status string }](t, e.P(http.MethodPost, base+"/tenants/"+created.Id+"/reactivate", v, map[string]any{"reason": "Resumed"}), http.StatusOK)
	if re.Status != "active" {
		t.Fatalf("reactivate %+v", re)
	}

	// Re-issue: allowed once; again within first_admin_reissue_min_seconds is 409.
	apitest.Status(t, e.P(http.MethodPost, base+"/tenants/"+created.Id+"/first-admin-invitation/reissue", v, nil), http.StatusNoContent, "re-issue")
	b = apitest.Status(t, e.P(http.MethodPost, base+"/tenants/"+created.Id+"/first-admin-invitation/reissue", v, nil), http.StatusConflict, "re-issue too soon")
	if problemCode(t, b) != "reissue_not_available" {
		t.Fatalf("re-issue: %s", b)
	}
	apitest.Status(t, e.P(http.MethodPost, base+"/tenants/00000000-0000-7000-8000-0000000000ff/first-admin-invitation/reissue", v, nil), http.StatusNotFound, "re-issue unknown")
	// A company with an active admin (Tenant A) has nothing to re-issue.
	apitest.Status(t, e.P(http.MethodPost, base+"/tenants/"+apitest.TenantA+"/first-admin-invitation/reissue", v, nil), http.StatusConflict, "re-issue with an active admin")

	// The audit log, newest first, names the admin and the company.
	ev := apitest.JSON[struct {
		Data []struct {
			Action           string
			Admin            *struct{ DisplayName string }
			TargetTenantName *string
		}
	}](t, e.P(http.MethodGet, base+"/audit-events?limit=50", v, nil), http.StatusOK)
	actions := map[string]bool{}
	for _, x := range ev.Data {
		actions[x.Action] = true
		if x.Action == "platform.tenant_suspended" && (x.Admin == nil || x.Admin.DisplayName != "Nila Platform" || x.TargetTenantName == nil || *x.TargetTenantName != "Kestrel Labs") {
			t.Fatalf("suspension event %+v", x)
		}
	}
	for _, act := range []string{"platform.tenant_created", "platform.tenant_suspended", "platform.tenant_reactivated", "platform.first_admin_invitation_reissued"} {
		if !actions[act] {
			t.Fatalf("audit lacks %s: %v", act, actions)
		}
	}
	if strings.Contains(e.Logs(), "owner@kestrel.example") {
		t.Fatal("the first admin's address reached the logs")
	}
	// The largest page (100, as the web zone asks) lists every company and every event too.
	all := apitest.JSON[struct{ Data []struct{ Id string } }](t, e.P(http.MethodGet, base+"/tenants?limit=100", v, nil), http.StatusOK)
	if n := e.Count(`SELECT count(*) FROM tenants`); len(all.Data) != int(n) || n < 3 {
		t.Fatalf("limit 100: %d of %d", len(all.Data), n)
	}
	evAll := apitest.JSON[struct{ Data []struct{ Id string } }](t, e.P(http.MethodGet, base+"/audit-events?limit=100", v, nil), http.StatusOK)
	if len(evAll.Data) == 0 {
		t.Fatal("audit events with limit 100: none")
	}
	// Exactly 100 events: one full page and no cursor to an empty page (Codex IMP-130, Medium).
	e.Exec(`SELECT app.write_platform_audit(platform_user_id, 'platform.sign_in_failed', NULL, '{"locked": false}')
	          FROM (SELECT platform_user_id FROM platform_audit_events WHERE platform_user_id IS NOT NULL LIMIT 1) a,
	               generate_series(1, 100 - (SELECT count(*) FROM platform_audit_events))`)
	full := apitest.JSON[struct {
		Data []struct{ Id string }
		Page struct{ NextCursor *string }
	}](t, e.P(http.MethodGet, base+"/audit-events?limit=100", v, nil), http.StatusOK)
	if len(full.Data) != 100 || full.Page.NextCursor != nil {
		t.Fatalf("exactly 100 events: %d, cursor %v", len(full.Data), full.Page.NextCursor)
	}
	e.Exec(`SELECT app.write_platform_audit(platform_user_id, 'platform.sign_in_failed', NULL, '{"locked": false}')
	          FROM (SELECT platform_user_id FROM platform_audit_events WHERE platform_user_id IS NOT NULL LIMIT 1) a`)
	more := apitest.JSON[struct {
		Data []struct{ Id string }
		Page struct{ NextCursor *string }
	}](t, e.P(http.MethodGet, base+"/audit-events?limit=100", v, nil), http.StatusOK)
	if len(more.Data) != 100 || more.Page.NextCursor == nil {
		t.Fatalf("101 events: %d, cursor %v", len(more.Data), more.Page.NextCursor)
	}
}

// The overview carries counts and days only, never a name or address of a company's people.
func TestPlatformOverviewIsAggregatesOnly(t *testing.T) {
	e := apitest.New(t)
	a := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(a)
	e.SignIn("asha@tenant-a.example") // a sign-in day for Tenant A

	w := e.P(http.MethodGet, base+"/overview", v, nil)
	ov := apitest.JSON[struct {
		Totals    struct{ Companies, Active, Suspended, Employees, ActiveUsers int }
		Companies []struct {
			Id, Status   string
			Employees    int
			LastSignInOn *string
		}
		Security struct{ Admins, AdminsWithTwoStep int }
	}](t, w, http.StatusOK)
	if ov.Totals.Companies != len(ov.Companies) || ov.Totals.Companies < 2 || ov.Security.Admins != 1 || ov.Security.AdminsWithTwoStep != 1 {
		t.Fatalf("overview %+v", ov)
	}
	var seen bool
	for _, c := range ov.Companies {
		if c.Id == apitest.TenantA {
			seen = c.LastSignInOn != nil
		}
	}
	if !seen {
		t.Fatal("Tenant A has no sign-in day")
	}
	body := w.Body.String()
	for _, leak := range []string{"@tenant-a.example", "@tenant-b.example", "Asha", "password", "token"} {
		if strings.Contains(body, leak) {
			t.Fatalf("the overview carries %q", leak)
		}
	}
	// Admins as people appear only as the platform's own (the recent events).
	if strings.Contains(body, "platform.example") {
		t.Fatal("the overview carries an admin's address")
	}
}

// Every refusal of a platform operation without a session is 401, never 404 unserved.
func TestPlatformOperationsAreServed(t *testing.T) {
	e := apitest.New(t)
	for _, op := range []struct{ m, p string }{
		{http.MethodGet, "/auth/session"}, {http.MethodPost, "/auth/sign-out"}, {http.MethodPost, "/auth/two-step"},
		{http.MethodPost, "/auth/two-step/totp"}, {http.MethodPost, "/auth/two-step/totp/confirm"}, {http.MethodPost, "/auth/two-step/recovery-codes"},
		{http.MethodGet, "/tenants"}, {http.MethodPost, "/tenants"}, {http.MethodGet, "/tenants/" + apitest.TenantA},
		{http.MethodPost, "/tenants/" + apitest.TenantA + "/suspend"}, {http.MethodPost, "/tenants/" + apitest.TenantA + "/reactivate"},
		{http.MethodGet, "/audit-events"}, {http.MethodGet, "/overview"}, {http.MethodPost, "/tenants/" + apitest.TenantA + "/first-admin-invitation/reissue"},
		// Z-50a: the trial and seats.
		{http.MethodGet, "/tenants/" + apitest.TenantA + "/limits"}, {http.MethodPut, "/tenants/" + apitest.TenantA + "/limits"},
	} {
		var body any
		switch op.p {
		case "/auth/two-step":
			body = map[string]any{"method": "totp", "otp": "123456"}
		case "/auth/two-step/totp":
			body = map[string]any{"enrolmentCode": "x"}
		case "/auth/two-step/totp/confirm":
			body = map[string]any{"otp": "123456"}
		case "/tenants":
			if op.m == http.MethodPost {
				body = map[string]any{"name": "N", "slug": "n", "employeeIdPrefix": "NN", "timezone": "UTC", "firstAdmin": map[string]any{"email": "a@n.example", "displayName": "A"}}
			}
		}
		if strings.HasSuffix(op.p, "/suspend") || strings.HasSuffix(op.p, "/reactivate") {
			body = map[string]any{"reason": "x"}
		}
		if op.m == http.MethodPut && strings.HasSuffix(op.p, "/limits") {
			body = map[string]any{"trialEndsOn": nil, "seatLimit": nil, "reason": "x"}
		}
		w := e.PlatformDo(op.m, base+op.p, nil, "", body)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("%s %s: %d %s", op.m, op.p, w.Code, w.Body.String())
		}
	}
}

// The demo's platform seed loads, the demo admin signs in with the documented authenticator at
// once (the seed's code is the previous step's), and the new admin enrols with its documented code.
func TestSeedPlatform(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	apitest.SeedPlatform(e, true)
	s := e.PlatformSignIn(apitest.PlatformDemoAdmin)
	w := e.P(http.MethodPost, base+"/auth/two-step", s, map[string]any{"method": "totp", "otp": apitest.TOTPNow(apitest.TOTPSecret(apitest.PlatformDemoTOTP))})
	apitest.Status(t, w, http.StatusOK, "demo admin two-step")
	v := apitest.PlatformSessionFrom(w, apitest.PlatformSession{})
	ov := apitest.JSON[struct {
		Totals    struct{ Companies, Active, Suspended int }
		Companies []struct {
			Name              string
			FirstAdminPending bool
		}
	}](t, e.P(http.MethodGet, base+"/overview", v, nil), http.StatusOK)
	pending := map[string]bool{}
	for _, c := range ov.Companies {
		pending[c.Name] = c.FirstAdminPending
	}
	if ov.Totals.Companies != 5 || ov.Totals.Suspended != 1 || !pending["Kestrel Labs"] || pending["Tidewater Logistics"] {
		t.Fatalf("seeded overview %+v", ov)
	}
	n := e.PlatformSignIn(apitest.PlatformNewAdmin)
	apitest.Status(t, e.P(http.MethodPost, base+"/auth/two-step/totp", n, map[string]any{"enrolmentCode": apitest.PlatformNewAdminCode}), http.StatusOK, "new admin enrolment")
}
