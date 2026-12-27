//go:build integration && perf

// Package perf_test is the NFR-004 performance pass (NFR-04b: reads at most 300 ms and writes
// at most 500 ms at the 95th percentile, exports and reports excluded from the targets but
// measured). It seeds the demo, adds a production-like volume (1,000 more people with sign-in
// accounts and positions, three approved leave requests each, 100,000 audit events), then
// times key operations through the whole API stack in process: routing, authentication,
// tenant binding, row-level security and the database. Network time is not included. Run with
// `go test -tags "integration perf" ./internal/perf/ -v -count=1`; set ACUBE_PERF_OUT to also
// write the table as Markdown.
package perf_test

import (
	"fmt"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	people   = 1000
	audits   = 100_000
	samples  = 30
	warmup   = 3
	readMax  = 300 * time.Millisecond
	writeMax = 500 * time.Millisecond
)

type op struct {
	name, method, path string
	body               func(i int) any
	report             bool   // a report or export: measured, not held to the target
	as                 string // who calls it: the demo person who would; Asha when empty
}

func volume(e *apitest.Env) {
	e.Exec(`INSERT INTO users (tenant_id, email, display_name, status)
	  SELECT $1, 'perf' || g || '@acubetech.example', 'Perf Person ' || g, 'active' FROM generate_series(1, $2) g`, apitest.TenantA, people)
	e.Exec(`INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  SELECT $1, u.id, 'ATS-5' || lpad(g::text, 5, '0'), 'Perf', 'Person ' || g, u.email, DATE '2024-01-01' + (g % 700), 'active'
	    FROM generate_series(1, $2) g JOIN users u ON u.tenant_id = $1 AND u.email = 'perf' || g || '@acubetech.example'`, apitest.TenantA, people)
	// Positions over every branch, department and designation; one person in fifty reports to Asha.
	e.Exec(`WITH b AS (SELECT array_agg(id ORDER BY id) a FROM branches WHERE tenant_id = $1),
	              d AS (SELECT array_agg(id ORDER BY id) a FROM departments WHERE tenant_id = $1),
	              s AS (SELECT array_agg(id ORDER BY id) a FROM designations WHERE tenant_id = $1),
	              m AS (SELECT id FROM employees WHERE tenant_id = $1 AND user_id = $2),
	              p AS (SELECT id, row_number() OVER (ORDER BY id) n, joining_date FROM employees WHERE tenant_id = $1 AND employee_code LIKE 'ATS-5%')
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
	  SELECT $1, p.id, p.joining_date, b.a[1 + p.n % array_length(b.a, 1)], d.a[1 + p.n % array_length(d.a, 1)], s.a[1 + p.n % array_length(s.a, 1)],
	         CASE WHEN p.n % 50 = 0 THEN m.id END
	    FROM p, b, d, s, m`, apitest.TenantA, apitest.UserA1)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
	  SELECT $1, p.id, (SELECT id FROM leave_types WHERE tenant_id = $1 ORDER BY id LIMIT 1),
	         DATE '2026-01-05' + (k * 90 + p.n % 60)::int, DATE '2026-01-05' + (k * 90 + p.n % 60)::int, 1, 'approved'
	    FROM (SELECT id, row_number() OVER (ORDER BY id) n FROM employees WHERE tenant_id = $1 AND employee_code LIKE 'ATS-5%') p,
	         generate_series(0, 2) k`, apitest.TenantA)
	// Twenty draft timesheet weeks and three (cancelled) attendance corrections per person.
	e.Exec(`INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start, status)
	  SELECT $1, p.id, DATE '2026-01-05' + 7 * k, 'draft'
	    FROM employees p, generate_series(0, 19) k WHERE p.tenant_id = $1 AND p.employee_code LIKE 'ATS-5%'`, apitest.TenantA)
	e.Exec(`INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status)
	  SELECT $1, p.id, DATE '2026-02-02' + 7 * k, TIME '09:00', TIME '18:00', 'Forgot to check in', 'cancelled'
	    FROM employees p, generate_series(0, 2) k WHERE p.tenant_id = $1 AND p.employee_code LIKE 'ATS-5%'`, apitest.TenantA)
	e.Exec(`INSERT INTO audit_events (tenant_id, occurred_at, actor_type, actor_user_id, action, entity_type, entity_id)
	  SELECT $1, now() - make_interval(mins => g), 'user', $2, 'employee.bank_accounts_viewed', 'employee', NULL
	    FROM generate_series(1, $3) g`, apitest.TenantA, apitest.UserA1, audits)
	e.Exec(`ANALYZE`)
}

func TestPerformance(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	volume(e)
	a := e.SignIn("Asha@tenant-a.example")
	// KL-180: an HR holder for one branch only (Chennai head office), who pays the per-row checks.
	bh := e.User(apitest.TenantA, "branch.hr@acubetech.example", "Branch HR")
	e.Exec(`INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step)
	  VALUES ('00000000-0000-7000-8000-0000000fe001', $1, 'branch_hr_perf', 'Branch HR', false, false)`, apitest.TenantA)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
	  SELECT $1, '00000000-0000-7000-8000-0000000fe001', c, 'use' FROM unnest(ARRAY['leave.view', 'attendance.view', 'timesheets.view']) c`, apitest.TenantA)
	e.Exec(`INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by)
	  VALUES ('00000000-0000-7000-8000-0000000fe002', $1, $2, '00000000-0000-7000-8000-0000000fe001', false, $2)`, apitest.TenantA, bh)
	e.Exec(`INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id)
	  VALUES ($1, '00000000-0000-7000-8000-0000000fe002', '00000000-0000-7000-8000-0000000000a2')`, apitest.TenantA)
	people := map[string]apitest.Session{
		"":       a,
		"priya":  e.SignIn("priya.venkatesh@acubetech.example"),
		"suresh": e.SignIn("suresh.babu@acubetech.example"),
		"branch": e.SignIn("branch.hr@acubetech.example"),
	}
	year := time.Now().Year()
	month := time.Now().Format("2006-01")
	from, to := fmt.Sprintf("%d-01-01", year), fmt.Sprintf("%d-12-31", year)

	ops := []op{
		{name: "Directory, first page", method: http.MethodGet, path: "/api/v1/employees?limit=25"},
		{name: "Directory, search", method: http.MethodGet, path: "/api/v1/employees?limit=25&q=Person%2042"},
		{name: "Users, first page", method: http.MethodGet, path: "/api/v1/users?limit=25"},
		{name: "Roles", method: http.MethodGet, path: "/api/v1/roles"},
		{name: "Signed in now", method: http.MethodGet, path: "/api/v1/live-sessions"},
		{name: "Audit log, first page", method: http.MethodGet, path: "/api/v1/audit-events?limit=50"},
		// UX-B-040 (migration 00273): the toolbar's filters at their worst, matching none of the 100,000
		// events, so the whole log is read.
		{name: "Audit log, sensitive data", method: http.MethodGet, path: "/api/v1/audit-events?limit=50&sensitive=true"},
		{name: "Audit log, failed", method: http.MethodGet, path: "/api/v1/audit-events?limit=50&result=failure"},
		{name: "Audit log, settings", method: http.MethodGet, path: "/api/v1/audit-events?limit=50&settings=true"},
		{name: "Audit log, search", method: http.MethodGet, path: "/api/v1/audit-events?limit=50&q=zzqx"},
		{name: "Audit log, module", method: http.MethodGet, path: "/api/v1/audit-events?limit=50&modules=helpdesk"},
		{name: "Leave requests (HR)", method: http.MethodGet, path: "/api/v1/leave/requests?limit=25"},
		{name: "Team leave", method: http.MethodGet, path: "/api/v1/leave/requests?team=true&from=" + from + "&to=" + to + "&limit=100"},
		{name: "Attendance corrections (HR)", method: http.MethodGet, path: "/api/v1/attendance/corrections?limit=25"},
		{name: "Timesheet weeks (HR)", method: http.MethodGet, path: "/api/v1/timesheets?limit=25"},
		{name: "Leave requests (branch HR)", as: "branch", method: http.MethodGet, path: "/api/v1/leave/requests?limit=25"},
		{name: "Attendance corrections (branch HR)", as: "branch", method: http.MethodGet, path: "/api/v1/attendance/corrections?limit=25"},
		{name: "Timesheet weeks (branch HR)", as: "branch", method: http.MethodGet, path: "/api/v1/timesheets?limit=25"},
		{name: "Approvals inbox", method: http.MethodGet, path: "/api/v1/approvals/inbox"},
		{name: "My notifications", method: http.MethodGet, path: "/api/v1/me/notifications"},
		{name: "Unread count", method: http.MethodGet, path: "/api/v1/me/notifications/unread-count"},
		{name: "My leave balances", method: http.MethodGet, path: fmt.Sprintf("/api/v1/me/leave/balances?year=%d", year)},
		{name: "My attendance month", method: http.MethodGet, path: "/api/v1/me/attendance/days?month=" + month},
		{name: "My profile", method: http.MethodGet, path: "/api/v1/me/profile"},
		{name: "Announcements", method: http.MethodGet, path: "/api/v1/announcements"},
		{name: "Onboarding (HR)", as: "priya", method: http.MethodGet, path: "/api/v1/hr/onboarding"},
		{name: "Exits (HR)", as: "priya", method: http.MethodGet, path: "/api/v1/hr/exits"},
		{name: "Payroll runs", method: http.MethodGet, path: "/api/v1/payroll/runs"},
		{name: "Projects", method: http.MethodGet, path: "/api/v1/projects"},
		{name: "Help desk queue", as: "suresh", method: http.MethodGet, path: "/api/v1/helpdesk/queue"},
		{name: "Headcount report", method: http.MethodGet, path: "/api/v1/reports/headcount?on=" + time.Now().Format("2006-01-02"), report: true},
		{name: "Leave report", method: http.MethodGet, path: "/api/v1/reports/leave?from=" + from + "&to=" + to, report: true},
		{name: "Notification preferences", method: http.MethodPut, path: "/api/v1/me/notification-preferences", body: func(i int) any {
			return map[string]any{"email": []map[string]any{{"category": "payroll", "enabled": i%2 == 0}}}
		}},
		{name: "Create an employee", method: http.MethodPost, path: "/api/v1/employees", body: func(i int) any {
			return map[string]any{"firstName": "Perf", "lastName": fmt.Sprintf("Write %d", i), "joiningDate": "2026-03-02", "status": "probation",
				"position": map[string]any{"branchId": "00000000-0000-7000-8000-0000000000a2", "departmentId": "00000000-0000-7000-8000-0000000000a3", "designationId": "00000000-0000-7000-8000-0000000000a4"}}
		}},
		{name: "Draft an announcement", as: "priya", method: http.MethodPost, path: "/api/v1/hr/announcements", body: func(i int) any {
			return map[string]any{"title": fmt.Sprintf("Performance note %d", i), "body": "Synthetic.", "audience": map[string]any{"kind": "all"}, "pinned": false, "emailRequested": false, "when": "draft"}
		}},
	}

	var rows []string
	var breaches []string
	for _, o := range ops {
		var times []time.Duration
		// The limiter still runs on every request (its cost is measured); its counters are reset
		// between operations so the run measures handlers, not the per-session cap.
		e.Exec(`DELETE FROM app.rate_limit_counters`)
		for i := 0; i < warmup+samples; i++ {
			var b any
			if o.body != nil {
				b = o.body(i)
			}
			start := time.Now()
			w := e.Do(o.method, o.path, people[o.as], b)
			d := time.Since(start)
			if w.Code >= 300 {
				t.Fatalf("%s: %d %s", o.name, w.Code, strings.TrimSpace(w.Body.String()))
			}
			if i >= warmup {
				times = append(times, d)
			}
		}
		slices.Sort(times)
		p50, p95 := times[len(times)/2], times[(len(times)*95+99)/100-1]
		limit := readMax
		if o.method != http.MethodGet {
			limit = writeMax
		}
		verdict := "within"
		switch {
		case o.report:
			verdict = "report (measured only)"
		case p95 > limit:
			verdict = "OVER"
			breaches = append(breaches, fmt.Sprintf("%s: p95 %v > %v", o.name, p95.Round(time.Millisecond), limit))
		}
		rows = append(rows, fmt.Sprintf("| %s | `%s %s` | %d | %d | %d | %s |", o.name, o.method, strings.TrimPrefix(o.path, "/api/v1"),
			p50.Milliseconds(), p95.Milliseconds(), limit.Milliseconds(), verdict))
	}
	table := "| Operation | Request | p50 ms | p95 ms | Target ms | Verdict |\n| --- | --- | --- | --- | --- | --- |\n" + strings.Join(rows, "\n") + "\n"
	t.Logf("\n%s", table)
	if out := os.Getenv("ACUBE_PERF_OUT"); out != "" {
		if err := os.WriteFile(out, []byte(table), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if len(breaches) > 0 {
		t.Fatalf("over target:\n%s", strings.Join(breaches, "\n"))
	}
}
