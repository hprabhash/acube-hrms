//go:build integration

package employees_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-B-016, UX-B-019 (D-80 (1), (2), (3)): online within 5 minutes for readers of the record only;
// a records manager marks the record verified, never an employee, and an address change clears
// it; Profile strength counts the company's items, each done or not. Synthetic data only.
func TestProfileStatus(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	type status struct {
		Online   bool
		Verified *struct{ By string }
		Cleared  *struct{ Reason string }
		Strength struct {
			Items []struct {
				Key  string
				Done bool
			}
			Done, Total int
		}
		CanVerify bool
	}
	path := "/api/v1/employees/" + asha + "/profile-status"
	get := func(s apitest.Session) status {
		return apitest.JSON[status](t, e.Do(http.MethodGet, path, s, nil), 200)
	}

	s := get(h)
	if !s.Online || s.Verified != nil || s.Cleared != nil || !s.CanVerify || s.Strength.Total != 10 || len(s.Strength.Items) != 10 || s.Strength.Items[0].Key != "personal_email" {
		t.Fatalf("Asha just signed in: %+v", s)
	}
	// Presence is its own row (user_presence); the session row keeps its own rule, written only
	// halfway through the idle window, so it is not rewritten by this activity.
	e.Exec(`UPDATE user_presence SET seen_at = now() - interval '10 minutes' WHERE user_id = (SELECT user_id FROM employees WHERE id = $1)`, asha)
	e.Exec(`UPDATE sessions SET last_seen_at = now() - interval '10 minutes' WHERE user_id = (SELECT user_id FROM employees WHERE id = $1)`, asha)
	if get(h).Online {
		t.Fatal("not seen for 10 minutes: not online")
	}
	// Asha's own read counts as activity again (seen over 2 minutes ago).
	mine := apitest.JSON[status](t, e.Do(http.MethodGet, "/api/v1/me/profile-status", a, nil), 200)
	if mine.CanVerify || mine.Strength.Total != 10 {
		t.Fatalf("my status: %+v", mine)
	}
	if !get(h).Online {
		t.Fatal("active again")
	}
	if n := e.Count(`SELECT count(*) FROM sessions WHERE user_id = (SELECT user_id FROM employees WHERE id = $1) AND last_seen_at > now() - interval '9 minutes'`, asha); n != 0 {
		t.Fatalf("presence rewrote %d of Asha's sessions on a read", n)
	}
	apitest.Status(t, e.Do(http.MethodGet, path, a, nil), 403, "an employee reads only their own, at /me")
	other := e.User(apitest.TenantA, "pune.hr@tenant-a.example", "Pune HR")
	e.GrantIn(other, []string{pune(e)}, "employees.records.view", "employees.records.manage")
	apitest.Status(t, e.Do(http.MethodGet, path, e.SignIn("pune.hr@tenant-a.example"), nil), 404, "not in their branch")

	// Verified by HR, audited; an address change clears it.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/verification", a, nil), 403, "an employee")
	v := apitest.JSON[status](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/verification", h, nil), 200)
	if v.Verified == nil || v.Verified.By != "HR A" || v.Cleared != nil {
		t.Fatalf("verified: %+v", v)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.verified' AND entity_id = $1`, asha); n != 1 {
		t.Fatalf("audited %d", n)
	}
	e.Exec(`UPDATE employees SET current_city = 'Kochi Z79' WHERE id = $1`, asha)
	if c := get(h); c.Verified != nil || c.Cleared == nil || c.Cleared.Reason != "address" {
		t.Fatalf("cleared by the address: %+v", c)
	}

	// The company counts two items.
	w := e.Do(http.MethodGet, "/api/v1/employee-record-settings", h, nil)
	etag := w.Header().Get("ETag")
	body := func(items ...string) map[string]any {
		return map[string]any{"certificationReminderDays": 60, "travelReminderDays": 60, "profileStrengthItems": items}
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, body("mobile", "mobile"), "If-Match", etag), 422, "an item twice")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employee-record-settings", h, body("mobile", "family"), "If-Match", etag), 200, "two items")
	if s := get(h); s.Strength.Total != 2 || s.Strength.Items[0].Key != "mobile" || s.Strength.Items[1].Key != "family" {
		t.Fatalf("two items: %+v", s.Strength)
	}
	e.Exec(`INSERT INTO employee_family_members (tenant_id, employee_id, full_name, relation, birth_date, created_by, updated_by)
		SELECT tenant_id, id, 'Fictional Parent', 'father', '1960-01-01', user_id, user_id FROM employees WHERE id = $1`, asha)
	if s := get(h); !s.Strength.Items[1].Done {
		t.Fatalf("family filled: %+v", s.Strength)
	}
}
