//go:build integration

package reports_test

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/reports"
)

const (
	headOffice  = "00000000-0000-7000-8000-0000000000a2"
	engineering = "00000000-0000-7000-8000-0000000000a3"
	coimbatore  = "00000000-0000-7000-8000-000000000e01"
	sales       = "00000000-0000-7000-8000-000000000e02"
)

type ref struct{ ID, Name string }
type headcount struct {
	On    string
	Total int
	Rows  []struct {
		Branch, Department *ref
		Total              int
	}
}
type movement struct {
	Opening, Closing, Joiners, Leavers int
	AttritionPercent                   *string
	Months                             []struct {
		Month            string
		Joiners, Leavers int
	}
}

func name(r *ref) string {
	if r == nil {
		return "-"
	}
	return r.Name
}

func problem(t *testing.T, e *apitest.Env, path string, s apitest.Session, want int, code string) {
	t.Helper()
	if body := apitest.Status(t, e.Do(http.MethodGet, path, s, nil), want, code); code != "" && !strings.Contains(body, `"`+code+`"`) {
		t.Fatalf("want %s: %s", code, body)
	}
}

// people: Asha (joined 2026-01-05) is in the fixtures; she is placed in head office,
// Engineering. Ravi joined head office on 2026-03-01; Lata joined Coimbatore Sales on
// 2025-06-01 and left on 2026-06-30; Mani joined Coimbatore Sales on 2026-11-15, on probation.
func people(e *apitest.Env) {
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', $2, $3, '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, headOffice, engineering)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name, city, state) VALUES ($1, $2, 'CBE', 'Coimbatore', 'Coimbatore', 'Tamil Nadu')`, coimbatore, apitest.TenantA)
	e.Exec(`INSERT INTO departments (id, tenant_id, name) VALUES ($1, $2, 'Sales')`, sales, apitest.TenantA)
	e.Exec(`WITH p (id, code, first, joined, left_on, status, branch, dept) AS (VALUES
	    ('00000000-0000-7000-8000-000000000e11'::uuid, 'ATS-000101', 'Ravi', '2026-03-01'::date, NULL::date, 'active', $2::uuid, $3::uuid),
	    ('00000000-0000-7000-8000-000000000e12'::uuid, 'ATS-000102', 'Lata', '2025-06-01'::date, '2026-06-30'::date, 'exited', $4::uuid, $5::uuid),
	    ('00000000-0000-7000-8000-000000000e13'::uuid, 'ATS-000103', 'Mani', '2026-11-15'::date, NULL::date, 'probation', $4::uuid, $5::uuid)),
	  e AS (INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, exit_date, status)
	        SELECT id, $1, code, first, 'R', lower(first) || '@tenant-a.example', joined, left_on, status FROM p RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, p.id, p.joined, p.branch, p.dept, '00000000-0000-7000-8000-0000000000a4' FROM p JOIN e ON e.id = p.id`,
		apitest.TenantA, headOffice, engineering, coimbatore, sales)
}

// setup: HR reads reports for all branches; a Coimbatore-only reporter; someone with
// reports.view but not the directory; someone with no codes.
func setup(t *testing.T) (e *apitest.Env, hr, cbe, noDir, other apitest.Session) {
	e = apitest.New(t)
	people(e)
	e.Grant(e.User(apitest.TenantA, "hr@tenant-a.example", "HR person"), "reports.view", "employees.directory.view", "leave.view", "attendance.view", "timesheets.view", "projects.master.view")
	cbeID := e.User(apitest.TenantA, "cbe@tenant-a.example", "CBE reporter")
	e.Grant(cbeID, "employees.directory.view")
	e.GrantIn(cbeID, []string{coimbatore}, "reports.view")
	e.Grant(e.User(apitest.TenantA, "nodir@tenant-a.example", "No directory"), "reports.view")
	e.User(apitest.TenantA, "other@tenant-a.example", "Other person")
	return e, e.SignIn("hr@tenant-a.example"), e.SignIn("cbe@tenant-a.example"), e.SignIn("nodir@tenant-a.example"), e.SignIn("other@tenant-a.example")
}

func TestAttrition(t *testing.T) {
	for _, c := range []struct {
		l, o, c int
		want    string
	}{{1, 1, 3, "50.00"}, {1, 1, 1, "100.00"}, {1, 2, 1, "66.67"}, {2, 7, 8, "26.67"}, {0, 5, 5, "0.00"}} {
		if got := reports.Attrition(c.l, c.o, c.c); got == nil || *got != c.want {
			t.Errorf("Attrition(%d, %d, %d) = %v, want %s", c.l, c.o, c.c, got, c.want)
		}
	}
	if reports.Attrition(0, 0, 0) != nil {
		t.Error("no headcount gives no rate")
	}
}

// RPT-001: headcount on a day, by branch and department, within the grant's branches.
func TestHeadcount(t *testing.T) {
	e, hr, cbe, noDir, other := setup(t)
	h := apitest.JSON[headcount](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01", hr, nil), 200)
	got := []string{}
	for _, r := range h.Rows {
		got = append(got, fmt.Sprintf("%s/%s=%d", name(r.Branch), name(r.Department), r.Total))
	}
	if h.Total != 3 || strings.Join(got, ",") != "Coimbatore/Sales=1,Head office A/Engineering=2" {
		t.Fatalf("on 1 Dec: %d %v", h.Total, got)
	}
	// Lata counts in June, before she left; Mani not yet.
	if h := apitest.JSON[headcount](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-06-15", hr, nil), 200); h.Total != 3 {
		t.Fatalf("on 15 Jun: %+v", h)
	}
	if h := apitest.JSON[headcount](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01&branchId="+headOffice, hr, nil), 200); h.Total != 2 || len(h.Rows) != 1 {
		t.Fatalf("head office: %+v", h)
	}
	if h := apitest.JSON[headcount](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01&departmentId="+sales, hr, nil), 200); h.Total != 1 {
		t.Fatalf("sales: %+v", h)
	}
	// A Coimbatore grant counts Coimbatore people only, whatever is asked.
	if h := apitest.JSON[headcount](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01", cbe, nil), 200); h.Total != 1 {
		t.Fatalf("Coimbatore reporter: %+v", h)
	}
	problem(t, e, "/api/v1/reports/headcount?on=2026-12-01", noDir, 403, "")
	problem(t, e, "/api/v1/reports/headcount?on=2026-12-01", other, 403, "")
	// CL-S14-1 #1: Ravi moves to Coimbatore on 2 Dec. The Coimbatore reader is covered for him
	// today, but on 1 Dec he was in head office, which the grant does not cover: a person
	// counts only when the reader covers them today and their branch on the report's day.
	e.Exec(`UPDATE employee_positions SET effective_to = '2026-12-02' WHERE employee_id = '00000000-0000-7000-8000-000000000e11'`)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  VALUES ($1, '00000000-0000-7000-8000-000000000e11', '2026-12-02', $2, $3, '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, coimbatore, sales)
	if h := apitest.JSON[headcount](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01", cbe, nil), 200); h.Total != 1 {
		t.Fatalf("Coimbatore reporter after Ravi's move: %+v", h)
	}
	if h := apitest.JSON[headcount](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on=2026-12-01&branchId="+headOffice, cbe, nil), 200); h.Total != 0 {
		t.Fatalf("Coimbatore reporter asking for head office: %+v", h)
	}
}

// RPT-001: joiners and leavers, by month, with attrition.
func TestMovement(t *testing.T) {
	e, hr, cbe, _, other := setup(t)
	m := apitest.JSON[movement](t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2026-01-01&to=2026-12-31", hr, nil), 200)
	if m.Opening != 1 || m.Closing != 3 || m.Joiners != 3 || m.Leavers != 1 || m.AttritionPercent == nil || *m.AttritionPercent != "50.00" || len(m.Months) != 12 {
		t.Fatalf("2026: %+v", m)
	}
	months := map[string]string{}
	for _, x := range m.Months {
		months[x.Month] = fmt.Sprintf("%d/%d", x.Joiners, x.Leavers)
	}
	if months["2026-01"] != "1/0" || months["2026-03"] != "1/0" || months["2026-06"] != "0/1" || months["2026-11"] != "1/0" || months["2026-02"] != "0/0" {
		t.Fatalf("months: %v", months)
	}
	// A period that starts mid-month counts only its own days.
	if m := apitest.JSON[movement](t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2026-01-06&to=2026-03-01", hr, nil), 200); m.Joiners != 1 || len(m.Months) != 3 || m.Months[0].Joiners != 0 {
		t.Fatalf("6 Jan to 1 Mar: %+v", m)
	}
	if m := apitest.JSON[movement](t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2026-01-01&to=2026-12-31", cbe, nil), 200); m.Opening != 1 || m.Closing != 1 || m.Leavers != 1 || *m.AttritionPercent != "100.00" {
		t.Fatalf("Coimbatore: %+v", m)
	}
	problem(t, e, "/api/v1/reports/movement?from=2026-02-01&to=2026-01-31", hr, 422, "before_from")
	problem(t, e, "/api/v1/reports/movement?from=2025-01-01&to=2026-01-02", hr, 422, "too_long")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2025-01-01&to=2026-01-01", hr, nil), 200, "366 days")
	problem(t, e, "/api/v1/reports/movement?from=2026-01-01&to=2026-12-31", other, 403, "")
	// CL-S14-1 #3: permission is checked before the period, so a caller without access learns
	// nothing from a malformed request.
	problem(t, e, "/api/v1/reports/movement?from=2026-12-31&to=2026-01-01", other, 403, "")
}

// RPT-001: leave, attendance and timesheet reports over the demo data agree with direct
// counts, and each needs its module's code.
func TestModuleReports(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	a := e.SignIn("Asha@tenant-a.example") // the demo's administrator holds every report code
	owner := e.D.Owner(t)
	ctx := context.Background()
	var tz string
	if err := owner.QueryRow(ctx, `SELECT (now() AT TIME ZONE timezone)::date::text FROM tenants WHERE id = $1`, apitest.TenantA).Scan(&tz); err != nil {
		t.Fatal(err)
	}
	from, to := tz[:4]+"-01-01", tz[:4]+"-12-31"
	q := "?from=" + from + "&to=" + to

	var wantDays float64
	var wantPending int
	// Z-40a (D-24 (3)) changed the rule: requests with a day in the period, counting only their days
	// inside it (they used to be counted whole by their start date).
	if err := owner.QueryRow(ctx, `SELECT coalesce(sum(CASE WHEN start_date >= $2::date AND end_date <= $3::date THEN days
	        ELSE least(days, app.leave_halves(tenant_id, employee_id, greatest(start_date, $2::date), least(end_date, $3::date),
	             CASE WHEN start_date >= $2::date THEN start_half ELSE 'full' END, CASE WHEN end_date <= $3::date THEN end_half ELSE 'full' END) / 2.0) END)
	        FILTER (WHERE status = 'approved'), 0)::float8, count(*) FILTER (WHERE status = 'pending')
	    FROM leave_requests WHERE tenant_id = $1 AND start_date <= $3::date AND end_date >= $2::date`, apitest.TenantA, from, to).Scan(&wantDays, &wantPending); err != nil {
		t.Fatal(err)
	}
	lv := apitest.JSON[struct {
		Rows []struct {
			ApprovedDays    float64
			PendingRequests int
		}
	}](t, e.Do(http.MethodGet, "/api/v1/reports/leave"+q, a, nil), 200)
	var days float64
	var pending int
	for _, r := range lv.Rows {
		days += r.ApprovedDays
		pending += r.PendingRequests
	}
	if len(lv.Rows) == 0 || math.Abs(days-wantDays) > 1e-9 || pending != wantPending {
		t.Fatalf("leave: %v days %d pending, want %v and %d", days, pending, wantDays, wantPending)
	}

	var wantPresent int
	if err := owner.QueryRow(ctx, `SELECT count(*) FROM (SELECT DISTINCT employee_id, work_date FROM attendance_punches
	    WHERE tenant_id = $1 AND direction = 'in' AND work_date BETWEEN $2 AND $3) d`, apitest.TenantA, from, to).Scan(&wantPresent); err != nil {
		t.Fatal(err)
	}
	at := apitest.JSON[struct{ Rows []struct{ DaysPresent int } }](t, e.Do(http.MethodGet, "/api/v1/reports/attendance"+q, a, nil), 200)
	present := 0
	for _, r := range at.Rows {
		present += r.DaysPresent
	}
	if wantPresent == 0 || present != wantPresent {
		t.Fatalf("attendance: %d, want %d", present, wantPresent)
	}

	var wantApproved, wantAwaiting float64
	if err := owner.QueryRow(ctx, `SELECT coalesce(sum(te.actual_hours) FILTER (WHERE w.status = 'approved'), 0)::float8,
	           coalesce(sum(te.actual_hours) FILTER (WHERE w.status = 'submitted'), 0)::float8
	      FROM timesheet_entries te JOIN timesheet_weeks w ON w.id = te.week_id
	     WHERE te.tenant_id = $1 AND te.work_date BETWEEN $2 AND $3`, apitest.TenantA, from, to).Scan(&wantApproved, &wantAwaiting); err != nil {
		t.Fatal(err)
	}
	ts := apitest.JSON[struct {
		Rows []struct{ ApprovedHours, AwaitingHours float64 }
	}](t, e.Do(http.MethodGet, "/api/v1/reports/timesheet-hours"+q, a, nil), 200)
	var approved, awaiting float64
	for _, r := range ts.Rows {
		approved += r.ApprovedHours
		awaiting += r.AwaitingHours
	}
	if wantApproved == 0 || approved != wantApproved || awaiting != wantAwaiting {
		t.Fatalf("timesheets: %v/%v, want %v/%v", approved, awaiting, wantApproved, wantAwaiting)
	}

	// reports.view and the directory without a module's code read none of its reports.
	e.Grant(e.User(apitest.TenantA, "dir@tenant-a.example", "Directory only"), "reports.view", "employees.directory.view")
	d := e.SignIn("dir@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on="+tz, d, nil), 200, "headcount")
	for _, p := range []string{"leave", "attendance", "timesheet-hours"} {
		problem(t, e, "/api/v1/reports/"+p+q, d, 403, "")
	}
}
