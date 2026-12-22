//go:build integration

package reports_test

import (
	"context"
	"math"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40c1 (owner decision D-24 (6); KL-96): a manager's team versions of the leave, attendance and
// timesheet reports count their current direct reports only, as the HR reports count them, with
// no grant; someone who manages no one gets empty reports; the HR routes still need their codes.
func TestTeamReports(t *testing.T) {
	e, hr, _, _, other := setup(t)
	const ravi, mani = "00000000-0000-7000-8000-000000000e11", "00000000-0000-7000-8000-000000000e13"
	mgrUser := e.User(apitest.TenantA, "meera@tenant-a.example", "Meera Manager")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
	  VALUES ('00000000-0000-7000-8000-000000004c01', $1, $2, 'ATS-000104', 'Meera', 'M', '2026-01-01', 'active')`, apitest.TenantA, mgrUser)
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = '00000000-0000-7000-8000-000000004c01' WHERE employee_id = $1`, ravi)
	// Meera also reads leave, attendance and timesheets company-wide, so row security alone would
	// show her Mani: only the team filter keeps her team reports to her direct reports.
	e.Grant(mgrUser, "leave.view", "attendance.view", "timesheets.view")
	mgr := e.SignIn("meera@tenant-a.example")

	// Leave: Ravi (a report) 10 Nov, and 30 Nov to 1 Dec across the period's end; Mani (not a report) 20 Nov.
	e.Exec(`WITH t AS (INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'CL40', 'Casual leave', true, 12) RETURNING id)
	  INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
	  SELECT $1, v.emp::uuid, t.id, v.f::date, v.l::date, app.leave_halves($1, v.emp::uuid, v.f::date, v.l::date, 'full', 'full') / 2.0, 'approved'
	    FROM t, (VALUES ($2, '2026-11-10', '2026-11-10'), ($2, '2026-11-30', '2026-12-01'), ($3, '2026-11-20', '2026-11-20')) v (emp, f, l)`,
		apitest.TenantA, ravi, mani)
	var wantDays float64
	if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT (app.leave_halves($1, $2, '2026-11-10', '2026-11-10', 'full', 'full')
	    + app.leave_halves($1, $2, '2026-11-30', '2026-11-30', 'full', 'full')) / 2.0::float8`, apitest.TenantA, ravi).Scan(&wantDays); err != nil {
		t.Fatal(err)
	}
	// Attendance: each checks in once.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
	  ($1, $2, 'in', '2026-11-10 03:30Z'), ($1, $2, 'in', '2026-11-12 03:30Z'), ($1, $3, 'in', '2026-11-11 03:30Z')`, apitest.TenantA, ravi, mani)
	// Timesheets: 5 approved hours for Ravi and 3 for Mani on one project.
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-000000004c07', $1, 'CL4C', 'Client 4C')`, apitest.TenantA)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable)
	  VALUES ('00000000-0000-7000-8000-000000004c08', $1, '00000000-0000-7000-8000-000000004c07', 'P4C', 'Project 4C', '2026-01-01', true)`, apitest.TenantA)
	e.Exec(`INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable)
	  SELECT $1, '00000000-0000-7000-8000-000000004c08', x, '2026-11-01', 50, true FROM unnest(ARRAY[$2, $3]::uuid[]) x`, apitest.TenantA, ravi, mani)
	for _, w := range []struct {
		emp   string
		hours int
	}{{ravi, 5}, {mani, 3}} {
		e.Exec(`WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ($1, $2, '2026-11-09') RETURNING id)
		  INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
		  SELECT $1, w.id, $2, '2026-11-11', '00000000-0000-7000-8000-000000004c08', 'Work', 1, $3 FROM w`, apitest.TenantA, w.emp, w.hours)
		e.Exec(`WITH r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
		    SELECT $1, 'timesheet.week', id, '00000000-0000-7000-8000-0000000000a1' FROM timesheet_weeks WHERE employee_id = $2 AND week_start = '2026-11-09' RETURNING id, subject_id)
		  UPDATE timesheet_weeks t SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE t.id = r.subject_id`, apitest.TenantA, w.emp)
		e.Exec(`UPDATE timesheet_weeks SET status = 'approved' WHERE employee_id = $1 AND week_start = '2026-11-09'`, w.emp)
	}

	const q = "?from=2026-11-01&to=2026-11-30"
	type leave struct {
		Rows []struct {
			ApprovedDays     float64
			ApprovedRequests int
			People           int
		}
	}
	lv := apitest.JSON[leave](t, e.Do(http.MethodGet, "/api/v1/team/reports/leave"+q, mgr, nil), 200)
	if len(lv.Rows) != 1 || math.Abs(lv.Rows[0].ApprovedDays-wantDays) > 1e-9 || lv.Rows[0].ApprovedRequests != 2 || lv.Rows[0].People != 1 {
		t.Fatalf("team leave: %+v, want %v days of Ravi's 2 requests", lv.Rows, wantDays)
	}
	type attendance struct {
		Rows []struct{ People, DaysPresent int }
	}
	at := apitest.JSON[attendance](t, e.Do(http.MethodGet, "/api/v1/team/reports/attendance"+q, mgr, nil), 200)
	if len(at.Rows) != 1 || at.Rows[0].People != 1 || at.Rows[0].DaysPresent != 2 {
		t.Fatalf("team attendance: %+v, want Ravi's 2 days", at.Rows)
	}
	type hours struct {
		Rows []struct {
			ApprovedHours float64
			People        int
		}
	}
	ts := apitest.JSON[hours](t, e.Do(http.MethodGet, "/api/v1/team/reports/timesheet-hours"+q, mgr, nil), 200)
	if len(ts.Rows) != 1 || ts.Rows[0].ApprovedHours != 5 || ts.Rows[0].People != 1 {
		t.Fatalf("team timesheets: %+v, want Ravi's 5 hours", ts.Rows)
	}

	// HR's company report counts both, so the team filter is what left Mani out.
	all := apitest.JSON[hours](t, e.Do(http.MethodGet, "/api/v1/reports/timesheet-hours"+q, hr, nil), 200)
	if len(all.Rows) != 1 || all.Rows[0].ApprovedHours != 8 {
		t.Fatalf("company timesheets: %+v, want 8 hours", all.Rows)
	}
	// Someone who manages no one gets empty reports; the manager still cannot open the HR reports.
	for _, p := range []string{"leave", "attendance", "timesheet-hours"} {
		if n := apitest.JSON[hours](t, e.Do(http.MethodGet, "/api/v1/team/reports/"+p+q, other, nil), 200); len(n.Rows) != 0 {
			t.Fatalf("%s for someone without reports: %+v", p, n.Rows)
		}
		problem(t, e, "/api/v1/reports/"+p+q, mgr, 403, "")
	}
	problem(t, e, "/api/v1/team/reports/leave?from=2026-01-01&to=2027-06-30", mgr, 422, "too_long")
}
