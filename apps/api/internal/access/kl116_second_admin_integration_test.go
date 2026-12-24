//go:build integration

package access_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

func wantCode(t *testing.T, w *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	if p := apitest.JSON[problem](t, w, status); p.Code != code {
		t.Fatalf("code %q, want %q", p.Code, code)
	}
}

// KL-116 (IMP-389; design 04-06 and 02-07; v16 11.11): a single-administrator company asks the
// platform team for a second administrator; the platform team sees the request without the
// recipient's address or name and fulfils it; the company sees each state. Only the company's
// only administrator may file or cancel; an employee may not read it.
func TestSecondAdminRequest(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey() // fulfilment queues the invitation through the encrypted outbox
	adm := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	cs := e.SignIn("chitra@tenant-a.example")

	type request struct {
		ID, Status, RecipientName            string
		RequestedByName, InvitationExpiresAt *string
		FulfilledAt, ClosedAt                *string
	}
	type state struct {
		Available bool
		Request   *request
	}
	const path = "/api/v1/second-admin-request"

	apitest.Status(t, e.Do(http.MethodGet, path, cs, nil), http.StatusForbidden, "an employee may not read it")
	apitest.Status(t, e.Do(http.MethodPost, path, cs, map[string]any{"email": "x@tenant-a.example", "displayName": "X"}), http.StatusForbidden, "nor file one")

	s := apitest.JSON[state](t, e.Do(http.MethodGet, path, adm, nil), http.StatusOK)
	if !s.Available || s.Request != nil {
		t.Fatalf("no request yet: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodPost, path, adm, map[string]any{"email": "not an email", "displayName": "Arun Prakash"}), http.StatusUnprocessableEntity, "an invalid email")
	apitest.Status(t, e.Do(http.MethodPost, path, adm, map[string]any{"email": "arun@tenant-a.example", "displayName": "  "}), http.StatusUnprocessableEntity, "a blank name")

	s = apitest.JSON[state](t, e.Do(http.MethodPost, path, adm, map[string]any{"email": "arun@tenant-a.example", "displayName": "Arun Prakash"}), http.StatusCreated)
	if s.Available || s.Request == nil || s.Request.Status != "open" || s.Request.RecipientName != "Arun Prakash" ||
		s.Request.RequestedByName == nil || *s.Request.RequestedByName != "Asha A" {
		t.Fatalf("filed: %+v %+v", s, s.Request)
	}
	if w := e.Do(http.MethodGet, path, adm, nil); strings.Contains(w.Body.String(), "arun@") {
		t.Fatal("the company's view carries the recipient's email")
	}
	wantCode(t, e.Do(http.MethodPost, path, adm, map[string]any{"email": "bala@tenant-a.example", "displayName": "Bala"}), http.StatusConflict, "second_admin_not_available")

	apitest.Status(t, e.Do(http.MethodDelete, path, adm, nil), http.StatusNoContent, "cancel")
	s = apitest.JSON[state](t, e.Do(http.MethodGet, path, adm, nil), http.StatusOK)
	if !s.Available || s.Request == nil || s.Request.Status != "cancelled" || s.Request.ClosedAt == nil {
		t.Fatalf("cancelled: %+v", s.Request)
	}
	wantCode(t, e.Do(http.MethodDelete, path, adm, nil), http.StatusConflict, "second_admin_not_available")

	s = apitest.JSON[state](t, e.Do(http.MethodPost, path, adm, map[string]any{"email": "arun@tenant-a.example", "displayName": "Arun Prakash"}), http.StatusCreated)
	rid := s.Request.ID

	// The platform team: the open request, without the recipient.
	pa := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(pa)
	type summary struct{ ID, TenantID, TenantName, RequestedAt, ExpiresAt string }
	w := e.P(http.MethodGet, "/api/v1/platform/second-admin-requests", v, nil)
	page := apitest.JSON[struct{ Data []summary }](t, w, http.StatusOK)
	if len(page.Data) != 1 || page.Data[0].ID != rid || page.Data[0].TenantID != apitest.TenantA || page.Data[0].TenantName == "" {
		t.Fatalf("platform list: %+v", page)
	}
	if b := w.Body.String(); strings.Contains(b, "arun") || strings.Contains(b, "Arun") {
		t.Fatal("the platform list carries the recipient")
	}

	fulfil := "/api/v1/platform/second-admin-requests/" + rid + "/fulfil"
	apitest.Status(t, e.P(http.MethodPost, fulfil, v, nil), http.StatusNoContent, "fulfil")
	wantCode(t, e.P(http.MethodPost, fulfil, v, nil), http.StatusConflict, "second_admin_not_fulfillable")
	wantCode(t, e.P(http.MethodPost, "/api/v1/platform/second-admin-requests/00000000-0000-7000-8000-0000000000ff/fulfil", v, nil),
		http.StatusConflict, "second_admin_not_fulfillable")
	if page = apitest.JSON[struct{ Data []summary }](t, e.P(http.MethodGet, "/api/v1/platform/second-admin-requests", v, nil), http.StatusOK); len(page.Data) != 0 {
		t.Fatalf("a fulfilled request is not open: %+v", page)
	}

	s = apitest.JSON[state](t, e.Do(http.MethodGet, path, adm, nil), http.StatusOK)
	if s.Available || s.Request.Status != "fulfilled" || s.Request.FulfilledAt == nil || s.Request.InvitationExpiresAt == nil {
		t.Fatalf("fulfilled: %+v", s.Request)
	}
	// D-07 (5): a fulfilled request not yet accepted may still be cancelled; the invitation is revoked.
	apitest.Status(t, e.Do(http.MethodDelete, path, adm, nil), http.StatusNoContent, "cancel after fulfilment")
	s = apitest.JSON[state](t, e.Do(http.MethodGet, path, adm, nil), http.StatusOK)
	if !s.Available || s.Request.Status != "cancelled" {
		t.Fatalf("cancelled after fulfilment: %+v", s.Request)
	}
	if n := e.Count(`SELECT count(*) FROM invitations i JOIN second_admin_requests r ON r.invitation_id = i.id WHERE r.id = $1 AND i.revoked_at IS NOT NULL`, rid); n != 1 {
		t.Fatalf("the invitation is not revoked: %d", n)
	}

	for action, want := range map[string]int{"second_admin.requested": 2, "second_admin.cancelled": 2} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = $2`, apitest.TenantA, action); n != want {
			t.Fatalf("%d %s, want %d", n, action, want)
		}
	}
	if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE action = 'platform.second_admin_fulfilled'`); n != 1 {
		t.Fatalf("%d platform.second_admin_fulfilled", n)
	}
}
