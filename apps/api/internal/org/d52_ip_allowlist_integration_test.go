//go:build integration

package org_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-52 (owner decision 2026-12-24; ADM-004; IMP-393): the IP allow-list for sign-in. Off by default.
// An org admin saves ranges; turning the list on is a request a second org admin approves; the
// caller is warned before a change that would leave their own address outside the list. While on,
// a sign-in from outside every range is refused with 403 network_not_allowed and recorded; a sign-in
// from inside works. Every request in these tests comes from 198.51.100.7.
func TestIPAllowlist(t *testing.T) {
	e := apitest.New(t)
	e.DefaultRoles(apitest.TenantA)
	e.GrantRoleKey(apitest.UserA1, "org_admin")
	asha := e.SignIn("asha@tenant-a.example")
	e.VerifySessions(apitest.UserA1)
	ravi := e.User(apitest.TenantA, "ravi@tenant-a.example", "Ravi R")
	e.GrantRoleKey(ravi, "employee")
	rs := e.SignIn("ravi@tenant-a.example")

	type request struct {
		ID, Status    string
		Ranges        []string
		RequestedByMe bool
	}
	type list struct {
		Enabled, CallerAllowed, SecondAdminAvailable bool
		Ranges                                       []string
		CallerAddress                                *string
		Request                                      *request
	}
	const path = "/api/v1/organization/ip-allowlist"
	get := func(s apitest.Session) (list, string) {
		w := e.Do(http.MethodGet, path, s, nil)
		return apitest.JSON[list](t, w, http.StatusOK), w.Header().Get("ETag")
	}
	put := func(s apitest.Session, etag string, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, path, s, body, "If-Match", etag)
	}

	apitest.Status(t, e.Do(http.MethodGet, path, rs, nil), http.StatusForbidden, "an employee may not read it")
	l, etag := get(asha)
	if l.Enabled || len(l.Ranges) != 0 || l.CallerAddress == nil || *l.CallerAddress != "198.51.100.7" || !l.CallerAllowed || l.SecondAdminAvailable || l.Request != nil {
		t.Fatalf("default %+v", l)
	}

	// Ranges are parsed, masked and saved while off; a bad entry names its line.
	w := put(asha, etag, map[string]any{"enabled": false, "ranges": []string{"10.0.0.0/8", "not an address"}})
	if p := apitest.JSON[struct{ Errors []struct{ Pointer string } }](t, w, http.StatusUnprocessableEntity); len(p.Errors) != 1 || p.Errors[0].Pointer != "/ranges/1" {
		t.Fatalf("errors %+v", p.Errors)
	}
	w = put(asha, etag, map[string]any{"enabled": false, "ranges": []string{"198.51.100.9/24", "2001:db8::1"}})
	l = apitest.JSON[list](t, w, http.StatusOK)
	if l.Enabled || len(l.Ranges) != 2 || l.Ranges[0] != "198.51.100.0/24" || l.Ranges[1] != "2001:db8::1/128" {
		t.Fatalf("saved %+v", l)
	}
	apitest.Status(t, put(asha, etag, map[string]any{"enabled": false, "ranges": []string{}}), http.StatusPreconditionFailed, "a stale ETag")
	etag = w.Header().Get("ETag")

	// Turning it on needs a second org admin.
	wantCode(t, put(asha, etag, map[string]any{"enabled": true, "ranges": []string{"198.51.100.0/24"}}), http.StatusConflict, "no_second_admin")
	divya := e.User(apitest.TenantA, "divya@tenant-a.example", "Divya D")
	e.GrantRoleKey(divya, "org_admin")
	ds := e.SignIn("divya@tenant-a.example")
	e.VerifySessions(divya)

	// From outside the ranges: warned first.
	wantCode(t, put(asha, etag, map[string]any{"enabled": true, "ranges": []string{"203.0.113.0/24"}}), http.StatusConflict, "would_lock_you_out")
	w = put(asha, etag, map[string]any{"enabled": true, "ranges": []string{"198.51.100.0/24"}})
	l = apitest.JSON[list](t, w, http.StatusAccepted)
	if l.Enabled || l.Request == nil || l.Request.Status != "open" || !l.Request.RequestedByMe {
		t.Fatalf("requested %+v", l)
	}
	reqID := l.Request.ID
	wantCode(t, e.Do(http.MethodPost, path+"/requests/"+reqID+"/approve", asha, map[string]any{}), http.StatusConflict, "own_request")
	apitest.Status(t, e.Do(http.MethodPost, path+"/requests/00000000-0000-7000-8000-00000000dead/approve", ds, map[string]any{}), http.StatusNotFound, "an unknown request")
	l = apitest.JSON[list](t, e.Do(http.MethodPost, path+"/requests/"+reqID+"/approve", ds, map[string]any{}), http.StatusOK)
	if !l.Enabled || l.Ranges[0] != "198.51.100.0/24" {
		t.Fatalf("approved %+v", l)
	}
	wantCode(t, e.Do(http.MethodPost, path+"/requests/"+reqID+"/reject", ds, nil), http.StatusConflict, "already_decided")

	// From inside, sign-in works.
	e.SignIn("ravi@tenant-a.example")

	// Narrowed past the caller's own address (accepted): sign-in from here is refused and recorded.
	_, etag = get(asha)
	wantCode(t, put(asha, etag, map[string]any{"enabled": true, "ranges": []string{"203.0.113.0/24"}}), http.StatusConflict, "would_lock_you_out")
	apitest.Status(t, put(asha, etag, map[string]any{"enabled": true, "ranges": []string{"203.0.113.0/24"}, "acceptSelfLockout": true}), http.StatusOK, "narrowed")
	wantCode(t, e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": "ravi@tenant-a.example", "password": apitest.Password}),
		http.StatusForbidden, "network_not_allowed")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": "ravi@tenant-a.example", "password": "wrong-password-1"}),
		http.StatusUnauthorized, "a wrong password is still the generic refusal")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'auth.sign_in_network_refused' AND entity_id = $1`, ravi); n != 1 {
		t.Fatalf("%d refusals recorded", n)
	}
	// Sessions already signed in run on; turning it off applies at once.
	_, etag = get(asha)
	apitest.Status(t, put(asha, etag, map[string]any{"enabled": false, "ranges": []string{"203.0.113.0/24"}}), http.StatusOK, "off")
	e.SignIn("ravi@tenant-a.example")

	for action, want := range map[string]int{"organization.ip_allowlist_updated": 3, "organization.ip_allowlist_requested": 1, "organization.ip_allowlist_approved": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Fatalf("%s: %d events, want %d", action, n, want)
		}
	}
}

func wantCode(t *testing.T, w *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	if p := apitest.JSON[struct{ Code string }](t, w, status); p.Code != code {
		t.Fatalf("code %q, want %q", p.Code, code)
	}
}

// D-52 part 2 (IMP-394): the platform team turns a company's list off with a reason, the recovery
// for a company whose org admins can no longer sign in from a listed address; sign-in works again.
func TestPlatformTurnsIPAllowlistOff(t *testing.T) {
	e := apitest.New(t)
	e.DefaultRoles(apitest.TenantA)
	e.Exec(`UPDATE ip_allowlists SET enabled = true, ranges = '{203.0.113.0/24}' WHERE tenant_id = $1`, apitest.TenantA)
	wantCode(t, e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": "asha@tenant-a.example", "password": apitest.Password}),
		http.StatusForbidden, "network_not_allowed")

	pa := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(pa)
	path := "/api/v1/platform/tenants/" + apitest.TenantA + "/ip-allowlist/disable"
	apitest.Status(t, e.P(http.MethodPost, path, v, map[string]any{"reason": "no"}), http.StatusUnprocessableEntity, "a reason of 3 characters at least")
	apitest.Status(t, e.P(http.MethodPost, "/api/v1/platform/tenants/00000000-0000-7000-8000-00000000dead/ip-allowlist/disable", v,
		map[string]any{"reason": "Admins locked out"}), http.StatusNotFound, "an unknown company")
	apitest.Status(t, e.P(http.MethodPost, path, v, map[string]any{"reason": "Admins locked out after an office move"}), http.StatusNoContent, "turned off")
	wantCode(t, e.P(http.MethodPost, path, v, map[string]any{"reason": "Admins locked out after an office move"}), http.StatusConflict, "not_enabled")
	e.SignIn("asha@tenant-a.example")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'organization.ip_allowlist_disabled_by_platform'`, apitest.TenantA); n != 1 {
		t.Fatalf("%d company records", n)
	}
	if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE action = 'platform.ip_allowlist_disabled'`); n != 1 {
		t.Fatalf("%d platform records", n)
	}
}
