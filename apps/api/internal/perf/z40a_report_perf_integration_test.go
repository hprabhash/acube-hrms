//go:build integration && perf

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

// reportVolume is owner decision D-24 (9)'s volume (Z-40a): a company of 2,000 employees with five
// years of data, 2022 to 2026. People joined over 2019 to 2026, about one in seven left at a date in
// those five years (half of them resigned, with an exit case), and each has eight leave requests a
// year of one to three days, some crossing a month's end.
func reportVolume(e *apitest.Env) {
	const n = 2000
	e.Exec(`INSERT INTO employees (tenant_id, employee_code, first_name, last_name, work_email, joining_date, exit_date, status)
	  SELECT $1, 'ATS-6' || lpad(g::text, 5, '0'), 'Report', 'Person ' || g, 'report' || g || '@acubetech.example',
	         DATE '2019-01-01' + (g * 37 % 2900),
	         CASE WHEN g % 7 = 0 THEN greatest(DATE '2019-01-01' + (g * 37 % 2900) + 30, DATE '2022-01-01' + (g * 53 % 1800)) END,
	         CASE WHEN g % 7 = 0 THEN 'exited' ELSE 'active' END
	    FROM generate_series(1, $2) g`, apitest.TenantA, n)
	e.Exec(`UPDATE employees SET exit_date = NULL, status = 'active' WHERE tenant_id = $1 AND employee_code LIKE 'ATS-6%' AND exit_date > DATE '2026-12-31'`, apitest.TenantA)
	e.Exec(`WITH b AS (SELECT array_agg(id ORDER BY id) a FROM branches WHERE tenant_id = $1),
	              d AS (SELECT array_agg(id ORDER BY id) a FROM departments WHERE tenant_id = $1),
	              s AS (SELECT array_agg(id ORDER BY id) a FROM designations WHERE tenant_id = $1),
	              p AS (SELECT id, row_number() OVER (ORDER BY id) n, joining_date FROM employees WHERE tenant_id = $1 AND employee_code LIKE 'ATS-6%')
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, p.id, p.joining_date, b.a[1 + p.n % array_length(b.a, 1)], d.a[1 + p.n % array_length(d.a, 1)], s.a[1 + p.n % array_length(s.a, 1)]
	    FROM p, b, d, s`, apitest.TenantA)
	e.Exec(`INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
	    final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by)
	  SELECT $1, e.id, CASE WHEN row_number() OVER (ORDER BY e.id) % 2 = 0 THEN 'resignation' ELSE 'termination' END, 'Synthetic',
	         e.exit_date - 30, e.exit_date, 30, e.exit_date, e.exit_date, 0, 0, true, 'clearing', $2, $2, now(), $2
	    FROM employees e WHERE e.tenant_id = $1 AND e.employee_code LIKE 'ATS-6%' AND e.exit_date IS NOT NULL`, apitest.TenantA, apitest.UserA1)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
	  SELECT $1, p.id, (SELECT id FROM leave_types WHERE tenant_id = $1 ORDER BY id LIMIT 1),
	         DATE '2022-01-03' + (k * 45 + p.n % 40)::int, DATE '2022-01-03' + (k * 45 + p.n % 40 + k % 3)::int, (k % 3) + 1,
	         CASE WHEN k % 10 = 9 THEN 'pending' ELSE 'approved' END
	    FROM (SELECT id, row_number() OVER (ORDER BY id) n FROM employees WHERE tenant_id = $1 AND employee_code LIKE 'ATS-6%') p,
	         generate_series(0, 39) k`, apitest.TenantA)
	e.Exec(`ANALYZE`)
}

// TestReportPerformance holds the reports Z-40a changed (headcount, joiners and leavers, leave) to
// 300 ms at p95 (owner decision D-24 (9)) for an all-branch and a one-branch reader. Run with
// `go test -tags "integration perf" ./internal/perf/ -run TestReportPerformance -v -count=1`.
func TestReportPerformance(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	reportVolume(e)
	a := e.SignIn("Asha@tenant-a.example")
	bh := e.User(apitest.TenantA, "branch.reports@acubetech.example", "Branch reports")
	e.Exec(`INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step)
	  VALUES ('00000000-0000-7000-8000-0000000fe011', $1, 'branch_reports_perf', 'Branch reports', false, false)`, apitest.TenantA)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
	  SELECT $1, '00000000-0000-7000-8000-0000000fe011', c, 'use' FROM unnest(ARRAY['reports.view', 'employees.directory.view', 'leave.view']) c`, apitest.TenantA)
	e.Exec(`INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by)
	  VALUES ('00000000-0000-7000-8000-0000000fe012', $1, $2, '00000000-0000-7000-8000-0000000fe011', false, $2)`, apitest.TenantA, bh)
	e.Exec(`INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id)
	  VALUES ($1, '00000000-0000-7000-8000-0000000fe012', '00000000-0000-7000-8000-0000000000a2')`, apitest.TenantA)
	as := map[string]apitest.Session{"": a, "branch": e.SignIn("branch.reports@acubetech.example")}

	ops := []op{}
	for _, who := range []string{"", "branch"} {
		label := map[string]string{"": "all branches", "branch": "one branch"}[who]
		ops = append(ops,
			op{name: "Headcount, " + label, as: who, method: http.MethodGet, path: "/api/v1/reports/headcount?on=2026-06-30"},
			op{name: "Joiners and leavers, a year, " + label, as: who, method: http.MethodGet, path: "/api/v1/reports/movement?from=2026-01-01&to=2026-12-31"},
			op{name: "Joiners and leavers, a month, " + label, as: who, method: http.MethodGet, path: "/api/v1/reports/movement?from=2026-03-01&to=2026-03-31"},
			op{name: "Leave, a year, " + label, as: who, method: http.MethodGet, path: "/api/v1/reports/leave?from=2026-01-01&to=2026-12-31"},
			op{name: "Leave, a month, " + label, as: who, method: http.MethodGet, path: "/api/v1/reports/leave?from=2026-03-01&to=2026-03-31"},
		)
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
