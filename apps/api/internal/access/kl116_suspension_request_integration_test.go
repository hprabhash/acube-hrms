//go:build integration

package access_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// KL-116 part 2 (IMP-391; design 04-07 and 02-07; v16 11.17): an administrator restricted for a
// person (an open account recovery), with no other administrator able to approve containment,
// asks the platform team to suspend the company. The platform team sees the company, the reason,
// the time and the status only, and dismisses or suspends; the person is never shown anything.
func TestCompanySuspensionRequest(t *testing.T) {
	e := apitest.New(t)
	adm := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	cs := e.SignIn("chitra@tenant-a.example")

	type request struct{ ID, Status, ReasonCode string }
	type state struct {
		Available, OtherOpen bool
		Request              *request
	}
	path := "/api/v1/users/" + chitra + "/suspension-request"
	hostile := map[string]any{"reasonCode": "hostile_or_compromised_account"}

	apitest.Status(t, e.Do(http.MethodGet, path, cs, nil), http.StatusForbidden, "an employee may not read it")
	s := apitest.JSON[state](t, e.Do(http.MethodGet, path, adm, nil), http.StatusOK)
	if s.Available || s.Request != nil {
		t.Fatalf("Asha is not restricted for Chitra: %+v", s)
	}
	wantCode(t, e.Do(http.MethodPost, path, adm, hostile), http.StatusConflict, "suspension_request_not_available")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users/00000000-0000-7000-8000-0000000000ff/suspension-request", adm, nil), http.StatusNotFound, "an unknown person")

	// Asha recovered Chitra's account, so she is restricted for her; nobody else can approve containment.
	e.Exec(`INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch) VALUES ($1, $2, $3, 'reactivate', 0)`,
		apitest.TenantA, chitra, apitest.UserA1)
	if s = apitest.JSON[state](t, e.Do(http.MethodGet, path, adm, nil), http.StatusOK); !s.Available {
		t.Fatalf("now available: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodPost, path, adm, map[string]any{"reasonCode": "because"}), http.StatusUnprocessableEntity, "an unknown reason")
	s = apitest.JSON[state](t, e.Do(http.MethodPost, path, adm, hostile), http.StatusCreated)
	if s.Available || s.Request == nil || s.Request.Status != "open" || s.Request.ReasonCode != "hostile_or_compromised_account" {
		t.Fatalf("filed: %+v %+v", s, s.Request)
	}
	wantCode(t, e.Do(http.MethodPost, path, adm, map[string]any{"reasonCode": "other"}), http.StatusConflict, "suspension_request_not_available")

	// The filer cancels; a second cancel finds it decided.
	cancel := "/api/v1/suspension-requests/" + s.Request.ID
	apitest.Status(t, e.Do(http.MethodDelete, cancel, cs, nil), http.StatusForbidden, "the person may not cancel")
	apitest.Status(t, e.Do(http.MethodDelete, cancel, adm, nil), http.StatusNoContent, "cancel")
	wantCode(t, e.Do(http.MethodDelete, cancel, adm, nil), http.StatusConflict, "already_decided")
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/suspension-requests/00000000-0000-7000-8000-0000000000ff", adm, nil), http.StatusNotFound, "an unknown request")

	// The platform team: company, reason, time, status; never the people.
	s = apitest.JSON[state](t, e.Do(http.MethodPost, path, adm, map[string]any{"reasonCode": "other"}), http.StatusCreated)
	pa := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(pa)
	type summary struct{ ID, TenantID, TenantName, ReasonCode, Status string }
	w := e.P(http.MethodGet, "/api/v1/platform/suspension-requests", v, nil)
	page := apitest.JSON[struct{ Data []summary }](t, w, http.StatusOK)
	if len(page.Data) != 2 || page.Data[1].ID != s.Request.ID || page.Data[1].Status != "open" || page.Data[1].ReasonCode != "other" ||
		page.Data[0].Status != "cancelled" || page.Data[1].TenantID != apitest.TenantA {
		t.Fatalf("platform list: %+v", page)
	}
	if b := strings.ToLower(w.Body.String()); strings.Contains(b, "chitra") || strings.Contains(b, "asha") {
		t.Fatal("the platform list names a person")
	}
	base := "/api/v1/platform/suspension-requests/"
	apitest.Status(t, e.P(http.MethodPost, base+s.Request.ID+"/dismiss", v, nil), http.StatusNoContent, "dismiss")
	wantCode(t, e.P(http.MethodPost, base+s.Request.ID+"/dismiss", v, nil), http.StatusConflict, "already_decided")
	wantCode(t, e.P(http.MethodPost, base+s.Request.ID+"/action", v, nil), http.StatusConflict, "already_decided")
	apitest.Status(t, e.P(http.MethodPost, base+"00000000-0000-7000-8000-0000000000ff/action", v, nil), http.StatusNotFound, "an unknown request")
	if s = apitest.JSON[state](t, e.Do(http.MethodGet, path, adm, nil), http.StatusOK); s.Request.Status != "dismissed" || !s.Available {
		t.Fatalf("dismissed: %+v", s.Request)
	}

	// Suspended from a request: everyone in the company is signed out.
	s = apitest.JSON[state](t, e.Do(http.MethodPost, path, adm, hostile), http.StatusCreated)
	apitest.Status(t, e.P(http.MethodPost, base+s.Request.ID+"/action", v, nil), http.StatusNoContent, "suspend the company")
	if n := e.Count(`SELECT count(*) FROM tenants WHERE id = $1 AND status = 'suspended'`, apitest.TenantA); n != 1 {
		t.Fatal("the company is not suspended")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", adm, nil), http.StatusUnauthorized, "the company's sessions end")

	for action, want := range map[string]int{"company_suspension.requested": 3, "company_suspension.cancelled": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = $2`, apitest.TenantA, action); n != want {
			t.Fatalf("%d %s, want %d", n, action, want)
		}
	}
	for action, want := range map[string]int{"platform.suspension_request_dismissed": 1, "platform.suspension_request_actioned": 1} {
		if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE action = $1`, action); n != want {
			t.Fatalf("%d %s, want %d", n, action, want)
		}
	}
}
