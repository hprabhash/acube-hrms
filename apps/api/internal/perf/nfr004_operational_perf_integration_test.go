//go:build integration && perf

package perf_test

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// operationalVolume adds a year of work to reportVolume's 2,000 people (NFR-004; IMP-387): in 2026
// each person active on a working day (Monday to Friday) checks in and out once, everyone is on one
// billable project from joining, and each week has an 8-hour entry per working day, approved for the
// first 48 weeks and submitted after. About a million punches and half a million timesheet entries.
// The rows are synthetic, so the seed switches off two per-row guards while it writes and gives
// what they would compute: the punch stamp's work date (a day shift in Asia/Kolkata) and the entry
// guard's checks, which the rows meet by construction. Both are switched back on before timing.
func operationalVolume(e *apitest.Env) {
	e.Exec(`ALTER TABLE attendance_punches DISABLE TRIGGER attendance_punches_stamp`)
	e.Exec(`ALTER TABLE timesheet_entries DISABLE TRIGGER timesheet_entries_guard`)
	e.Exec(`WITH c AS (INSERT INTO clients (tenant_id, code, name) VALUES ($1, 'PERF-CLIENT', 'Perf Client') RETURNING id)
	  INSERT INTO projects (id, tenant_id, client_id, code, name, billable, start_date, status)
	  SELECT '00000000-0000-7000-8000-0000000fe101', $1, c.id, 'PERF-PROJ', 'Perf project', true, DATE '2019-01-01', 'active' FROM c`, apitest.TenantA)
	e.Exec(`INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable)
	  SELECT $1, '00000000-0000-7000-8000-0000000fe101', id, joining_date, exit_date, 100, true
	    FROM employees WHERE tenant_id = $1 AND employee_code LIKE 'ATS-6%'`, apitest.TenantA)
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, work_date, direction, punched_at)
	  SELECT $1, p.id, d::date, x.dir,
	         (d::date + CASE x.dir WHEN 'in' THEN TIME '09:00' ELSE TIME '18:00' END + make_interval(mins => (p.n % 40)::int)) AT TIME ZONE 'Asia/Kolkata'
	    FROM (SELECT id, joining_date, exit_date, row_number() OVER (ORDER BY id) n FROM employees WHERE tenant_id = $1 AND employee_code LIKE 'ATS-6%') p,
	         generate_series(DATE '2026-01-01', DATE '2026-12-31', interval '1 day') d,
	         (VALUES ('in'), ('out')) x (dir)
	   WHERE extract(isodow FROM d) < 6 AND p.joining_date <= d::date AND (p.exit_date IS NULL OR p.exit_date >= d::date)`, apitest.TenantA)
	// Each week's approval request is made with it: a week other than a draft has one.
	e.Exec(`WITH src AS MATERIALIZED (
	    SELECT p.id emp, DATE '2026-01-05' + 7 * k ws, k, uuidv7() wid, uuidv7() rid
	      FROM employees p, generate_series(0, 50) k
	     WHERE p.tenant_id = $1 AND p.employee_code LIKE 'ATS-6%' AND p.joining_date <= DATE '2026-01-05' + 7 * k
	       AND (p.exit_date IS NULL OR p.exit_date >= DATE '2026-01-05' + 7 * k + 4)),
	  r AS (INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id, status, decided_at)
	        SELECT rid, $1, 'timesheet.week', wid, $2, CASE WHEN k < 48 THEN 'approved' ELSE 'pending' END, CASE WHEN k < 48 THEN now() END FROM src)
	  INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start, status, approval_request_id)
	  SELECT wid, $1, emp, ws, CASE WHEN k < 48 THEN 'approved' ELSE 'submitted' END, rid FROM src`, apitest.TenantA, apitest.UserA1)
	e.Exec(`INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
	  SELECT $1, w.id, w.employee_id, w.week_start + d, '00000000-0000-7000-8000-0000000fe101', 'Perf work', 8, 8
	    FROM timesheet_weeks w, generate_series(0, 4) d
	   WHERE w.tenant_id = $1 AND w.approval_request_id IS NOT NULL AND w.week_start >= DATE '2026-01-05'`, apitest.TenantA)
	e.Exec(`ALTER TABLE attendance_punches ENABLE TRIGGER attendance_punches_stamp`)
	e.Exec(`ALTER TABLE timesheet_entries ENABLE TRIGGER timesheet_entries_guard`)
	e.Exec(`ANALYZE`)
}

// TestOperationalReportPerformance holds the reports Z-40a did not measure (attendance, timesheet
// hours, utilisation, billable expenses, assets, help desk, claims and advances, access review) to
// 300 ms at p95 (owner decision D-24 (9)) at 2,000 people with a year of attendance and
// timesheets, for an all-branch and a one-branch reader. Run with
// `go test -tags "integration perf" ./internal/perf/ -run TestOperationalReportPerformance -v -count=1`.
func TestOperationalReportPerformance(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	reportVolume(e)
	operationalVolume(e)
	if n := e.Count(`SELECT count(*) FROM attendance_punches WHERE work_date >= DATE '2026-01-01'`); n < 800_000 {
		t.Fatalf("only %d punches seeded", n)
	}
	if n := e.Count(`SELECT count(*) FROM timesheet_entries WHERE title = 'Perf work'`); n < 400_000 {
		t.Fatalf("only %d timesheet entries seeded", n)
	}
	a := e.SignIn("Asha@tenant-a.example")
	bh := e.User(apitest.TenantA, "branch.ops@acubetech.example", "Branch operations")
	e.Exec(`INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step)
	  VALUES ('00000000-0000-7000-8000-0000000fe111', $1, 'branch_ops_perf', 'Branch operations', false, false)`, apitest.TenantA)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
	  SELECT $1, '00000000-0000-7000-8000-0000000fe111', c, 'use'
	    FROM unnest(ARRAY['reports.view', 'employees.directory.view', 'attendance.view', 'timesheets.view', 'projects.master.view']) c`, apitest.TenantA)
	e.Exec(`INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by)
	  VALUES ('00000000-0000-7000-8000-0000000fe112', $1, $2, '00000000-0000-7000-8000-0000000fe111', false, $2)`, apitest.TenantA, bh)
	e.Exec(`INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id)
	  VALUES ($1, '00000000-0000-7000-8000-0000000fe112', '00000000-0000-7000-8000-0000000000a2')`, apitest.TenantA)
	// Claims and advances is money data (D-24 (6)): reports.view, employees.directory.view and
	// all-branch payroll.salary.view, which Asha does not hold.
	pay := e.User(apitest.TenantA, "payroll.perf@acubetech.example", "Payroll reader")
	e.Grant(pay, "reports.view", "employees.directory.view", "payroll.salary.view")
	as := map[string]apitest.Session{"": a, "branch": e.SignIn("branch.ops@acubetech.example"), "pay": e.SignIn("payroll.perf@acubetech.example")}
	// ACUBE_PERF_HOLD (a duration such as 30m) keeps the seeded database for profiling with psql
	// instead of timing: the test logs the database's name, waits, and passes.
	if hold := os.Getenv("ACUBE_PERF_HOLD"); hold != "" {
		d, err := time.ParseDuration(hold)
		if err != nil {
			t.Fatal(err)
		}
		var name string
		if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT current_database()`).Scan(&name); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(os.Stderr, "ACUBE_PERF_HOLD: database %s held for %v\n", name, d)
		time.Sleep(d)
		return
	}

	const year, month = "from=2026-01-01&to=2026-12-31", "from=2026-03-01&to=2026-03-31"
	ops := []op{}
	for _, who := range []string{"", "branch"} {
		label := map[string]string{"": "all branches", "branch": "one branch"}[who]
		for _, r := range []struct{ name, path string }{
			{"Attendance", "/api/v1/reports/attendance"},
			{"Timesheet hours", "/api/v1/reports/timesheet-hours"},
			{"Utilisation", "/api/v1/reports/utilisation"},
		} {
			ops = append(ops,
				op{name: r.name + ", a year, " + label, as: who, method: http.MethodGet, path: r.path + "?" + year},
				op{name: r.name + ", a month, " + label, as: who, method: http.MethodGet, path: r.path + "?" + month})
		}
	}
	for _, r := range []struct{ name, path string }{
		{"Billable expenses, a year", "/api/v1/reports/billable-expenses?" + year},
		{"Assets, a year", "/api/v1/reports/assets?" + year},
		{"Help desk, a year", "/api/v1/reports/helpdesk?" + year},
		{"Claims and advances, a year", "/api/v1/reports/claims-advances?" + year},
		{"Access review", "/api/v1/reports/access-review"},
	} {
		who := ""
		if strings.HasPrefix(r.name, "Claims and advances") {
			who = "pay"
		}
		ops = append(ops, op{name: r.name + ", all branches", as: who, method: http.MethodGet, path: r.path})
	}

	var rows, breaches []string
	for _, o := range ops {
		var times []time.Duration
		e.Exec(`DELETE FROM app.rate_limit_counters`)
		for i := 0; i < warmup+samples; i++ {
			start := time.Now()
			w := e.Do(o.method, o.path, as[o.as], nil)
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
		verdict := "within"
		if p95 > readMax {
			verdict = "OVER"
			breaches = append(breaches, fmt.Sprintf("%s: p95 %v > %v", o.name, p95.Round(time.Millisecond), readMax))
		}
		rows = append(rows, fmt.Sprintf("| %s | `%s` | %d | %d | %s |", o.name, strings.TrimPrefix(o.path, "/api/v1"), p50.Milliseconds(), p95.Milliseconds(), verdict))
		t.Log(rows[len(rows)-1]) // each row as measured, so a later failure keeps the figures
	}
	table := "| Report | Request | p50 ms | p95 ms | Verdict (300 ms) |\n| --- | --- | --- | --- | --- |\n" + strings.Join(rows, "\n") + "\n"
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
