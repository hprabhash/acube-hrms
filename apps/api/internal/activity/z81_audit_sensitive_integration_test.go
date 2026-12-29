//go:build integration

package activity_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// UX-B-039 to UX-B-042 (D-80 (4), migration 00273): a read of someone else's bank details or
// Aadhaar is a sensitive view, listed under "Sensitive data" and counted in the day's figures; a
// read of one's own is not. Each event has its result, the session's address and client, and a
// settings change its fields before and after.
func TestAuditSensitiveViews(t *testing.T) {
	e := apitest.New(t)
	hr := e.User(apitest.TenantA, "audit-hr@tenant-a.example", "Audit HR")
	e.Grant(hr, "audit.view", "employees.bank.view", "employees.records.view", "organization.settings.manage")
	s := e.SignIn("audit-hr@tenant-a.example")
	// The test requests send no user agent; a browser's is kept on its session at sign-in.
	e.Exec(`UPDATE sessions SET user_agent = 'Mozilla/5.0 (test)' WHERE user_id = $1`, hr)

	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+testdb.EmployeeA+"/bank-accounts", s, nil), 200, "someone else's bank details")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+testdb.EmployeeA+"/aadhaar", s, nil), 200, "someone else's Aadhaar")
	// The reader's own record: the same reads are audited, never marked.
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, hr, testdb.EmployeeA)
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+testdb.EmployeeA+"/bank-accounts", s, nil), 200, "one's own bank details")
	e.Exec(`UPDATE employees SET user_id = NULL WHERE id = $1`, testdb.EmployeeA)

	type event struct {
		Action, Result string
		IP, Client     *string
		Sensitive      *string
		Changes        *[]struct {
			Field         string
			Before, After any
		}
	}
	list := func(q string) []event {
		return apitest.JSON[struct{ Data []event }](t, e.Do(http.MethodGet, "/api/v1/audit-events?limit=50"+q, s, nil), 200).Data
	}
	marked := list("&sensitive=true")
	kinds := map[string]string{}
	for _, x := range marked {
		if x.Sensitive == nil {
			t.Fatalf("an unmarked event under Sensitive data: %+v", x)
		}
		kinds[x.Action] += *x.Sensitive + ","
	}
	if len(marked) != 2 || kinds["employee.bank_accounts_viewed"] != "bank," || kinds["employee.aadhaar_viewed"] != "aadhaar," {
		t.Fatalf("sensitive views: %+v", kinds)
	}
	own := list("&action=employee.bank_accounts_viewed")
	if len(own) != 2 || own[0].Sensitive != nil || own[1].Sensitive == nil {
		t.Fatalf("one's own read is not marked: %+v", own)
	}
	if x := own[0]; x.Result != "success" || x.IP == nil || *x.IP != "198.51.100.7" || x.Client == nil || *x.Client != "Mozilla/5.0 (test)" {
		t.Fatalf("source: %+v", x)
	}
	sum := apitest.JSON[struct{ SensitiveViewsToday int }](t, e.Do(http.MethodGet, "/api/v1/audit-events/summary", s, nil), 200)
	if sum.SensitiveViewsToday != 2 {
		t.Fatalf("sensitive views today: %d", sum.SensitiveViewsToday)
	}

	e.Exec(`INSERT INTO audit_events (tenant_id, actor_type, action, entity_type) VALUES ($1, 'unauthenticated', 'auth.sign_in_failed', 'user')`, apitest.TenantA)
	if f := list("&action=auth.sign_in_failed"); len(f) != 1 || f[0].Result != "failure" || f[0].IP != nil {
		t.Fatalf("a failed sign-in: %+v", f)
	}

	// A settings change: the first save sets the company's values; the second changes two.
	input := map[string]any{"targets": map[string]any{"urgent": 2, "high": 8, "normal": 24, "low": 72}, "reopenDays": 5, "dueSoonPercent": 80}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/helpdesk/settings", s, input, "If-Match", `"0"`), 200, "first save")
	input["reopenDays"], input["dueSoonPercent"] = 9, 70
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/helpdesk/settings", s, input, "If-Match", `"1"`), 200, "second save")
	saved := list("&action=helpdesk.settings_updated")
	if len(saved) != 2 || saved[0].Changes == nil {
		t.Fatalf("settings events: %+v", saved)
	}
	c := *saved[0].Changes
	if len(c) != 2 || c[0].Field != "due_soon_percent" || c[0].Before != float64(80) || c[0].After != float64(70) ||
		c[1].Field != "reopen_days" || c[1].Before != float64(5) || c[1].After != float64(9) {
		t.Fatalf("changes: %+v", c)
	}

	// UX-B-040: the toolbar's search (actor, action, record type, request ID, address), Module and
	// Result filters and the Settings category.
	count := func(q string) int { return len(list(q)) }
	if n, all := count("&q=AUDIT%20hr"), count(""); n == 0 || n != all-1 {
		t.Fatalf("by the actor's name, case ignored: %d of %d (the failed sign-in has no actor)", n, all)
	}
	if n := count("&q=198.51"); n == 0 || n != count("&q=AUDIT%20hr") {
		t.Fatalf("by the address's start: %d", n)
	}
	if n := count("&q=aadhaar_v"); n != 1 {
		t.Fatalf("by the action: %d", n)
	}
	if h, a, n := count("&modules=helpdesk"), count("&modules=auth"), count("&modules=helpdesk&modules=auth"); h != 2 || a < 2 || n != h+a {
		t.Fatalf("modules: helpdesk %d, auth %d (the sign-in and the failed one), both %d", h, a, n)
	}
	if n := count("&result=failure"); n != 1 {
		t.Fatalf("failed: %d", n)
	}
	if n := count("&settings=true"); n != 2 {
		t.Fatalf("settings changes: %d", n)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events?q=%20a%20", s, nil), 422, "one character is too short to search")
}
