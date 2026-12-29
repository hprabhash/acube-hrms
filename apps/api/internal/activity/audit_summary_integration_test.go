//go:build integration

package activity_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// addAudit adds an event straight to the log, at a moment given in SQL ($1 is the company). A
// failed sign-in is written as the sign-in paths write it, by nobody signed in.
func addAudit(e *apitest.Env, tenant, action, at string) {
	e.T.Helper()
	e.Exec(`INSERT INTO audit_events (tenant_id, occurred_at, actor_type, action, entity_type)
		VALUES ($1, `+at+`, CASE WHEN $2 LIKE 'auth.%sign_in_failed' THEN 'unauthenticated' ELSE 'system' END, $2, 'employee')`, tenant, action)
}

// startOfDay is the first moment of the company's business date, in its own time zone.
const startOfDay = `(SELECT (now() AT TIME ZONE t.timezone)::date::timestamp AT TIME ZONE t.timezone FROM tenants t WHERE t.id = $1)`

// AUD-001: the log filtered by the first part of the action name (its module): whole name
// parts only, the caller's company only, and the same all-branch audit.view as the log itself.
func TestAuditActionPrefix(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "auditor@tenant-a.example", "Auditor"), "audit.view")
	s := e.SignIn("auditor@tenant-a.example")
	for _, a := range []string{"employee.updated", "employee.created", "employee_bank.updated", "client.created", "payroll.run.approved", "payroll.runner.added"} {
		addAudit(e, apitest.TenantA, a, "now()")
	}
	addAudit(e, apitest.TenantB, "employee.updated", "now()")
	addAudit(e, apitest.TenantB, "client.created", "now()")

	actions := func(query string) map[string]int {
		t.Helper()
		l := apitest.JSON[struct{ Data []event }](t, e.Do(http.MethodGet, "/api/v1/audit-events?limit=100&"+query, s, nil), 200)
		m := map[string]int{}
		for _, ev := range l.Data {
			m[ev.Action]++
		}
		return m
	}
	// The module: its own actions, not a longer name that starts the same way, not company B's.
	if m := actions("actionPrefix=employee"); len(m) != 2 || m["employee.updated"] != 1 || m["employee.created"] != 1 {
		t.Fatalf("employee: %v", m)
	}
	if m := actions("actionPrefix=employee_bank"); len(m) != 1 || m["employee_bank.updated"] != 1 {
		t.Fatalf("employee_bank: %v", m)
	}
	if m := actions("actionPrefix=client"); len(m) != 1 || m["client.created"] != 1 {
		t.Fatalf("client: %v", m)
	}
	// More than one part, and with the other filters.
	if m := actions("actionPrefix=payroll.run"); len(m) != 1 || m["payroll.run.approved"] != 1 {
		t.Fatalf("payroll.run: %v", m)
	}
	if m := actions("actionPrefix=payroll"); len(m) != 2 {
		t.Fatalf("payroll: %v", m)
	}
	if m := actions("actionPrefix=employee&action=employee.created"); len(m) != 1 || m["employee.created"] != 1 {
		t.Fatalf("prefix and action: %v", m)
	}
	if m := actions("actionPrefix=employee&action=client.created"); len(m) != 0 {
		t.Fatalf("prefix and another module's action: %v", m)
	}
	if m := actions("actionPrefix=nothing"); len(m) != 0 {
		t.Fatalf("a module with no events: %v", m)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events?actionPrefix=Employee%25", s, nil), 422, "not a name")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events?actionPrefix=employee.", s, nil), 422, "a trailing dot")

	b := e.User(apitest.TenantA, "branch-auditor@tenant-a.example", "Branch auditor")
	e.GrantIn(b, []string{headOffice}, "audit.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events?actionPrefix=employee", e.SignIn("branch-auditor@tenant-a.example"), nil), 403, "branch-limited")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events?actionPrefix=employee", e.SignIn("Asha@tenant-a.example"), nil), 403, "no audit.view")
}

type auditSummary struct {
	Date               string
	EventsToday        *int
	FailedSignInsToday *int
}

// AUD-001: the log's figures for today, the company's own day: every event of the company
// since its midnight, and the failed sign-ins among them. Another company's are never counted.
func TestAuditSummary(t *testing.T) {
	e := apitest.New(t)
	// A zone far from the server's: the day is the company's, not the server's or UTC's.
	e.Exec(`UPDATE tenants SET timezone = 'Pacific/Kiritimati' WHERE id = $1`, apitest.TenantA)
	e.Grant(e.User(apitest.TenantA, "auditor@tenant-a.example", "Auditor"), "audit.view")
	s := e.SignIn("auditor@tenant-a.example")
	get := func() auditSummary {
		t.Helper()
		x := apitest.JSON[auditSummary](t, e.Do(http.MethodGet, "/api/v1/audit-events/summary", s, nil), 200)
		if x.EventsToday == nil || x.FailedSignInsToday == nil {
			t.Fatalf("no figures: %+v", x)
		}
		return x
	}
	before := get()
	var today string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT to_char((now() AT TIME ZONE timezone)::date, 'YYYY-MM-DD') FROM tenants WHERE id = $1`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	if before.Date != today || *before.FailedSignInsToday != 0 {
		t.Fatalf("before: %+v, company's date %s", before, today)
	}
	// Reading the figures writes nothing to the log.
	if again := get(); *again.EventsToday != *before.EventsToday {
		t.Fatalf("the read changed the count: %d then %d", *before.EventsToday, *again.EventsToday)
	}

	// A real failed sign-in is one event more, and a failed sign-in.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": "Asha@tenant-a.example", "password": "not the password"}), 401, "a wrong password")
	real := get()
	if *real.EventsToday != *before.EventsToday+1 || *real.FailedSignInsToday != 1 {
		t.Fatalf("after a wrong password: %d events (was %d), %d failed sign-ins", *real.EventsToday, *before.EventsToday, *real.FailedSignInsToday)
	}
	before = real

	addAudit(e, apitest.TenantA, "employee.updated", "now()")
	addAudit(e, apitest.TenantA, "employee.updated", startOfDay)                          // the day's first moment
	addAudit(e, apitest.TenantA, "employee.updated", startOfDay+" - interval '1 second'") // yesterday's last
	addAudit(e, apitest.TenantA, "auth.sign_in_failed", "now()")
	addAudit(e, apitest.TenantA, "auth.oidc_sign_in_failed", startOfDay)
	addAudit(e, apitest.TenantA, "auth.sign_in_failed", startOfDay+" - interval '1 second'")
	addAudit(e, apitest.TenantA, "auth.sign_in_succeeded", "now()") // a sign-in, not a failed one
	addAudit(e, apitest.TenantB, "auth.sign_in_failed", "now()")
	addAudit(e, apitest.TenantB, "employee.updated", "now()")

	after := get()
	if *after.EventsToday != *before.EventsToday+5 || *after.FailedSignInsToday != 3 {
		t.Fatalf("after: %d events (was %d), %d failed sign-ins", *after.EventsToday, *before.EventsToday, *after.FailedSignInsToday)
	}
	// The count is the log's own for the same day.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND occurred_at >= `+startOfDay, apitest.TenantA); n != *after.EventsToday {
		t.Fatalf("log has %d today, counted %d", n, *after.EventsToday)
	}

	// The same permission as the log: all-branch audit.view.
	b := e.User(apitest.TenantA, "branch-auditor@tenant-a.example", "Branch auditor")
	e.GrantIn(b, []string{headOffice}, "audit.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events/summary", e.SignIn("branch-auditor@tenant-a.example"), nil), 403, "branch-limited")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/audit-events/summary", e.SignIn("Asha@tenant-a.example"), nil), 403, "no audit.view")
}
