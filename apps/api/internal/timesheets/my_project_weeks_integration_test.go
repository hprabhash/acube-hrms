//go:build integration

package timesheets_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type myWeeks struct {
	Data []struct {
		Project     named
		TotalHours  float64
		ManagerName *string
		Weeks       []struct {
			WeekStart string
			Hours     float64
		}
	}
}

// PRJ-004: my hours by project also carry the last eight weeks (this week and the seven before,
// oldest first; the caller's own entries, a rejected week left out as in the totals) and the
// project manager's name when the project has one. Nobody else's hours, no other company's.
func TestMyProjectHoursWeeksAndManager(t *testing.T) {
	e, _, m, a := setup(t)
	const manager = "00000000-0000-7000-8000-000000000e01"
	e.Exec(`UPDATE projects SET manager_employee_id = $2 WHERE id = $1`, pos, manager)
	var today time.Time
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT (now() AT TIME ZONE timezone)::date FROM tenants WHERE id = $1`, apitest.TenantA).Scan(&today); err != nil {
		t.Fatal(err)
	}
	monday := today.AddDate(0, 0, -int((today.Weekday()+6)%7))
	// log records hours on a project on the Monday of the week so many weeks ago.
	log := func(tenant, employee, project string, weeksAgo int, status string, hours float64) {
		t.Helper()
		ws := monday.AddDate(0, 0, -7*weeksAgo).Format(time.DateOnly)
		e.Exec(`WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ($1, $2, $3::date)
			  ON CONFLICT (tenant_id, employee_id, week_start) DO UPDATE SET week_start = EXCLUDED.week_start RETURNING id)
			INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
			SELECT $1, w.id, $2, $3::date, $4, 'Build', $5, $5 FROM w`, tenant, employee, ws, project, hours)
		if status != "draft" {
			e.Exec(`UPDATE timesheet_weeks SET status = $4 WHERE tenant_id = $1 AND employee_id = $2 AND week_start = $3::date`, tenant, employee, ws, status)
		}
	}
	// Everyone is assigned for the whole year (an entry needs an assignment on its day).
	e.Exec(`UPDATE project_assignments SET start_date = '2026-01-01', end_date = NULL WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES ($1, $2, $3, '2026-01-01', 50, true)`,
		apitest.TenantA, pos, manager)
	log(apitest.TenantA, asha, pos, 0, "draft", 4)
	log(apitest.TenantA, asha, pos, 1, "draft", 3)
	log(apitest.TenantA, asha, claims, 1, "draft", 2)
	log(apitest.TenantA, asha, pos, 7, "draft", 1.5)  // the oldest week shown
	log(apitest.TenantA, asha, pos, 8, "draft", 8)    // before the eight weeks: in the total only
	log(apitest.TenantA, manager, pos, 0, "draft", 6) // a colleague's hours on the same project
	// Another company's person on its own project.
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-000000000f20', $1, 'OTH', 'Other client')`, apitest.TenantB)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, status)
		VALUES ('00000000-0000-7000-8000-000000000f21', $1, '00000000-0000-7000-8000-000000000f20', 'POS', 'Their project', '2026-01-01', true, 'active')`, apitest.TenantB)
	e.Exec(`INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable)
		VALUES ($1, '00000000-0000-7000-8000-000000000f21', '00000000-0000-7000-8000-0000000000b5', '2026-01-01', 50, true)`, apitest.TenantB)
	log(apitest.TenantB, "00000000-0000-7000-8000-0000000000b5", "00000000-0000-7000-8000-000000000f21", 0, "draft", 7)

	get := func(s apitest.Session) myWeeks {
		t.Helper()
		return apitest.JSON[myWeeks](t, e.Do(http.MethodGet, "/api/v1/me/project-hours", s, nil), 200)
	}
	check := func(who string, got myWeeks, want map[string][8]float64, total map[string]float64) {
		t.Helper()
		if len(got.Data) != len(want) {
			t.Fatalf("%s: rows %+v", who, got.Data)
		}
		for _, r := range got.Data {
			w, ok := want[r.Project.ID]
			if !ok || len(r.Weeks) != 8 || r.TotalHours != total[r.Project.ID] {
				t.Fatalf("%s: row %+v", who, r)
			}
			for i, wk := range r.Weeks {
				if wk.WeekStart != monday.AddDate(0, 0, -7*(7-i)).Format(time.DateOnly) || wk.Hours != w[i] {
					t.Fatalf("%s, %s week %d: %+v, want %v hours", who, r.Project.Code, i, wk, w[i])
				}
			}
		}
	}
	mine := get(a)
	check("Asha", mine, map[string][8]float64{pos: {1.5, 0, 0, 0, 0, 0, 3, 4}, claims: {0, 0, 0, 0, 0, 0, 2, 0}}, map[string]float64{pos: 16.5, claims: 2})
	for _, r := range mine.Data {
		switch {
		case r.Project.ID == pos && (r.ManagerName == nil || *r.ManagerName != "Manager Person"):
			t.Fatalf("the project's manager: %v", r.ManagerName)
		case r.Project.ID == claims && r.ManagerName != nil:
			t.Fatalf("a project without a manager: %q", *r.ManagerName)
		}
	}
	// A rejected week leaves the weeks as it leaves the totals.
	// (submitted with its own request, then rejected, as the week guard requires).
	last := monday.AddDate(0, 0, -7).Format(time.DateOnly)
	e.Exec(`WITH r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
		  SELECT w.tenant_id, 'timesheet.week', w.id, $3 FROM timesheet_weeks w WHERE w.employee_id = $1 AND w.week_start = $2::date RETURNING id, subject_id)
		UPDATE timesheet_weeks w SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE w.id = r.subject_id`, asha, last, apitest.UserA1)
	e.Exec(`UPDATE timesheet_weeks SET status = 'rejected' WHERE employee_id = $1 AND week_start = $2::date`, asha, last)
	check("Asha after a rejection", get(a), map[string][8]float64{pos: {1.5, 0, 0, 0, 0, 0, 0, 4}}, map[string]float64{pos: 13.5})
	// The colleague sees their own six hours, company B's person their own seven.
	check("the manager", get(m), map[string][8]float64{pos: {0, 0, 0, 0, 0, 0, 0, 6}}, map[string]float64{pos: 6})
	check("company B", get(e.SignIn("bala@tenant-b.example")), map[string][8]float64{"00000000-0000-7000-8000-000000000f21": {0, 0, 0, 0, 0, 0, 0, 7}},
		map[string]float64{"00000000-0000-7000-8000-000000000f21": 7})
}
