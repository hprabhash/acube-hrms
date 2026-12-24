//go:build integration

package projects_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-61 (a) and (b), 2026-12-25: a person flag says how many weeks in a row it has held (the
// design's "Second week in a row"), and the approval queue carries the project manager's pending
// work-from-home requests beside timesheets. Fictional data.
func TestPmDashboardRepeatFlagsAndWorkFromHome(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	w, pmUser, _, _ := pmFixture(t, e, s)
	// The week before W: two days of Asha's approved leave leave 24 h available for her 40 h
	// (167 %), over as in W.
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) VALUES ($1, $2, $3, $4, $5, 2, 'approved')`,
		apitest.TenantA, asha, pmLeaveType, day(w, -7), day(w, -6))
	// Divya asks the project manager to work from home on W's Friday, one day, a day ago.
	req := "00000000-0000-7000-8000-000000001561"
	divyaUser := e.User(apitest.TenantA, "divya.pm@tenant-a.example", "Divya Natarajan")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, divyaUser, divyaEmployee)
	e.Exec(`INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id, submitted_at)
		VALUES ($1, $2, 'wfh.request', '00000000-0000-7000-8000-000000001562', $3, now() - interval '1 day')`, req, apitest.TenantA, divyaUser)
	e.Exec(`INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`, apitest.TenantA, req, pmUser)
	e.Exec(`INSERT INTO work_from_home_requests (id, tenant_id, employee_id, start_date, end_date, days, reason, approval_request_id)
		VALUES ('00000000-0000-7000-8000-000000001562', $1, $2, $3, $3, 1, 'Plumber visit', $4)`, apitest.TenantA, divyaEmployee, day(w, 4), req)

	type flag struct {
		Kind, Name  string
		WeeksInARow *int
	}
	type queued struct {
		Kind, RequestedBy  string
		WeekStart, Hours   *string
		StartDate, EndDate *string
		Days               *int
		WaitingDays        int
	}
	type board struct {
		Flags []flag
		Queue []queued
		Kpis  struct{ PendingApprovals int }
	}
	pm := e.SignIn("pm@tenant-a.example")
	d := apitest.JSON[board](t, e.Do(http.MethodGet, "/api/v1/pm/dashboard?week="+isoWeek(w), pm, nil), 200)
	rows := map[string]*int{}
	for _, f := range d.Flags {
		rows[f.Kind+":"+f.Name] = f.WeeksInARow
	}
	if n := rows["over_utilised:Asha A"]; n == nil || *n != 2 {
		t.Fatalf("Asha over two weeks in a row: %+v", d.Flags)
	}
	// Ravi, assigned from 30 days before W, has no timesheet in W or any week before: the run stops
	// at repeatWeeks (4).
	if n := rows["missing_timesheet:Ravi Shankar"]; n == nil || *n != 4 {
		t.Fatalf("Ravi missing four weeks in a row, the most counted: %+v", d.Flags)
	}
	// Divya was missing the week before, under in W: a different flag, so no run.
	if n, ok := rows["under_utilised:Divya Natarajan"]; !ok || n != nil {
		t.Fatalf("Divya's under flag is new: %+v", d.Flags)
	}
	if n, ok := rows["budget:POS Modernisation"]; !ok || n != nil {
		t.Fatalf("a project flag has no run: %+v", d.Flags)
	}

	if d.Kpis.PendingApprovals != 2 || len(d.Queue) != 2 {
		t.Fatalf("Asha's week and Divya's request wait: %+v %+v", d.Kpis, d.Queue)
	}
	ts, wfh := d.Queue[0], d.Queue[1]
	if ts.Kind != "timesheet_week" || ts.RequestedBy == "" || ts.WeekStart == nil || ts.StartDate != nil || ts.Days != nil {
		t.Fatalf("the timesheet, oldest first: %+v", ts)
	}
	if wfh.Kind != "work_from_home" || wfh.RequestedBy != "Divya Natarajan" || wfh.WeekStart != nil || wfh.Hours != nil ||
		wfh.StartDate == nil || *wfh.StartDate != day(w, 4) || wfh.EndDate == nil || *wfh.EndDate != day(w, 4) || wfh.Days == nil || *wfh.Days != 1 || wfh.WaitingDays != 1 {
		t.Fatalf("Divya's work from home: %+v", wfh)
	}
}

// D-61 (c): a part-time person's work percent scales their available hours on the dashboard and
// judges their planner allocation against their own capacity (migration 00248).
func TestPartTimeCapacity(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	w, _, _, _ := pmFixture(t, e, s)
	// Divya works a quarter of a full-time week: her approved 10 h are her whole 10 h available.
	e.Exec(`UPDATE employees SET work_percent = 25 WHERE id = $1`, divyaEmployee)
	pm := e.SignIn("pm@tenant-a.example")

	type person struct {
		Employee           struct{ DisplayName string }
		AvailableHours     string
		UtilisationPercent *int
		WorkPercent        int
	}
	d := apitest.JSON[struct {
		People []person
		Flags  []struct{ Kind, Name string }
	}](t, e.Do(http.MethodGet, "/api/v1/pm/dashboard?week="+isoWeek(w), pm, nil), 200)
	by := map[string]person{}
	for _, p := range d.People {
		by[p.Employee.DisplayName] = p
	}
	if p := by["Divya Natarajan"]; p.WorkPercent != 25 || p.AvailableHours != "10.00" || p.UtilisationPercent == nil || *p.UtilisationPercent != 100 {
		t.Fatalf("Divya's quarter week: %+v", p)
	}
	if p := by["Asha A"]; p.WorkPercent != 100 || p.AvailableHours != "40.00" {
		t.Fatalf("Asha full time: %+v", p)
	}
	for _, f := range d.Flags {
		if f.Name == "Divya Natarajan" {
			t.Fatalf("Divya is not under-utilised at a quarter week: %+v", d.Flags)
		}
	}

	type row struct {
		Employee                  struct{ DisplayName string }
		WorkPercent, TotalPercent int
		OverAllocated, Bench      bool
	}
	pl := apitest.JSON[struct{ Rows []row }](t, e.Do(http.MethodGet, "/api/v1/resource-planner", pm, nil), 200)
	got := map[string]row{}
	for _, r := range pl.Rows {
		got[r.Employee.DisplayName] = r
	}
	// Both are assigned 100 % of a full-time month; for Divya that is four times her capacity.
	if r := got["Divya Natarajan"]; r.WorkPercent != 25 || r.TotalPercent != 100 || !r.OverAllocated || r.Bench {
		t.Fatalf("Divya over her capacity: %+v", r)
	}
	if r := got["Asha A"]; r.WorkPercent != 100 || r.TotalPercent != 100 || r.OverAllocated {
		t.Fatalf("Asha at her capacity: %+v", r)
	}
}
