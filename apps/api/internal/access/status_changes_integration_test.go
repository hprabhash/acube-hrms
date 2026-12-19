//go:build integration

package access_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-06 (owner decision D-06; KL-6, KL-74): disabling and enabling sign-in name a reason from a
// fixed list. The code is audited; the optional note is kept in the status history only, read
// by holders of users.manage covering the person.
func TestStatusReasons(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	base := "/api/v1/users/" + chitra

	apitest.Status(t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{}), 422, "no reason")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{"reason": "returned"}), 422, "a re-enabling reason")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{"reason": "other", "note": strings.Repeat("x", 501)}), 422, "a note over 500")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{"reason": "long_leave", "note": "  On sabbatical until March. "}), 200, "disable")
	if e.Count(`SELECT count(*) FROM audit_events WHERE entity_id = $1 AND action = 'user.disabled' AND details = '{"reason_code": "long_leave"}'::jsonb`, chitra) != 1 {
		t.Fatal("user.disabled should carry the reason code only")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE details::text LIKE '%sabbatical%'`) != 0 {
		t.Fatal("the note must never reach the audit log")
	}

	apitest.Status(t, e.Do(http.MethodPost, base+"/enable", s, nil), 415, "an old client without a body")
	apitest.Status(t, e.Do(http.MethodPost, base+"/enable", s, map[string]any{}), 422, "enabling needs a reason")
	apitest.Status(t, e.Do(http.MethodPost, base+"/enable", s, map[string]any{"reason": "long_leave"}), 422, "a disabling reason")
	apitest.Status(t, e.Do(http.MethodPost, base+"/enable", s, map[string]any{"reason": "returned", "note": nil}), 200, "enable")

	type change struct {
		Status, Reason string
		Note           *string
		ChangedBy      struct{ ID, DisplayName string }
		RequestID      *string
	}
	h := apitest.JSON[struct{ Data []change }](t, e.Do(http.MethodGet, base+"/status-changes", s, nil), 200).Data
	if len(h) != 2 || h[0].Status != "active" || h[0].Reason != "returned" || h[0].Note != nil ||
		h[1].Status != "disabled" || h[1].Reason != "long_leave" || h[1].Note == nil || *h[1].Note != "On sabbatical until March." ||
		h[1].ChangedBy.ID != apitest.UserA1 || h[1].ChangedBy.DisplayName == "" || h[1].RequestID != nil {
		t.Fatalf("history %+v", h)
	}

	// Not another company's user; not without users.manage.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users/"+apitest.UserB1+"/status-changes", s, nil), 404, "foreign history")
	cs := e.SignIn("chitra@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, base+"/status-changes", cs, nil), 403, "an employee")
}
