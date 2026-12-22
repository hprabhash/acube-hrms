//go:build integration

package reports_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40c2 (owner decision D-24 (6); KL-96): a project manager's utilisation report covers the people
// assigned to the projects whose manager is their own employee record, with their hours on every
// project (utilisation is against the whole working week), and only their own projects' hours.
func TestProjectUtilisationReport(t *testing.T) {
	e, _, _, _, other := setup(t)
	const asha, ravi = "00000000-0000-7000-8000-0000000000a5", "00000000-0000-7000-8000-000000000e11"
	pmUser := e.User(apitest.TenantA, "pooja@tenant-a.example", "Pooja PM")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
	  VALUES ('00000000-0000-7000-8000-000000004d01', $1, $2, 'ATS-000105', 'Pooja', 'P', '2026-01-01', 'active')`, apitest.TenantA, pmUser)
	e.Grant(pmUser, "projects.master.view")
	pm := e.SignIn("pooja@tenant-a.example")
	idle := e.User(apitest.TenantA, "ishan@tenant-a.example", "Ishan Idle")
	e.Grant(idle, "projects.master.view")
	ishan := e.SignIn("ishan@tenant-a.example")

	// Pooja manages "mine" (Asha, billable); "theirs" has no manager (Asha non-billable, Ravi billable).
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-000000004d07', $1, 'CL4D', 'Client 4D')`, apitest.TenantA)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, manager_employee_id) VALUES
	  ('00000000-0000-7000-8000-000000004d08', $1, '00000000-0000-7000-8000-000000004d07', 'P4D', 'Mine 4D', '2026-01-01', true, '00000000-0000-7000-8000-000000004d01'),
	  ('00000000-0000-7000-8000-000000004d09', $1, '00000000-0000-7000-8000-000000004d07', 'Q4D', 'Theirs 4D', '2026-01-01', true, NULL)`, apitest.TenantA)
	e.Exec(`INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
	  ($1, '00000000-0000-7000-8000-000000004d08', $2, '2026-11-01', 50, true),
	  ($1, '00000000-0000-7000-8000-000000004d09', $2, '2026-11-01', 50, false),
	  ($1, '00000000-0000-7000-8000-000000004d09', $3, '2026-11-01', 100, true)`, apitest.TenantA, asha, ravi)
	for _, w := range []struct {
		emp, project string
		hours        int
	}{{asha, "00000000-0000-7000-8000-000000004d08", 6}, {asha, "00000000-0000-7000-8000-000000004d09", 2}, {ravi, "00000000-0000-7000-8000-000000004d09", 7}} {
		e.Exec(`WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ($1, $2, '2026-11-09') ON CONFLICT DO NOTHING RETURNING id),
		  wk AS (SELECT id FROM w UNION ALL SELECT id FROM timesheet_weeks WHERE employee_id = $2 AND week_start = '2026-11-09')
		  INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
		  SELECT $1, (SELECT id FROM wk LIMIT 1), $2, '2026-11-11', $3, 'Work', 1, $4`, apitest.TenantA, w.emp, w.project, w.hours)
	}
	for _, emp := range []string{asha, ravi} {
		e.Exec(`WITH r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
		    SELECT $1, 'timesheet.week', id, '00000000-0000-7000-8000-0000000000a1' FROM timesheet_weeks WHERE employee_id = $2 AND week_start = '2026-11-09' RETURNING id, subject_id)
		  UPDATE timesheet_weeks t SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE t.id = r.subject_id`, apitest.TenantA, emp)
		e.Exec(`UPDATE timesheet_weeks SET status = 'approved' WHERE employee_id = $1 AND week_start = '2026-11-09'`, emp)
	}
	e.Exec(`WITH t AS (INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'CL4D', 'Casual leave', true, 12) RETURNING id)
	  INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) SELECT $1, $2, id, '2026-11-18', '2026-11-18', 1, 'approved' FROM t`, apitest.TenantA, asha)

	type person struct {
		Employee                                                struct{ EmployeeCode string }
		ApprovedHours, BillableHours, AvailableHours, LeaveDays float64
		UtilisationPercent                                      *float64
	}
	type report struct {
		People   []person
		Projects []struct {
			Project                      struct{ Code string }
			ApprovedHours, BillableHours float64
			People                       int
		}
		UtilisationPercent *float64
	}
	const q = "?from=2026-11-01&to=2026-11-30"
	r := apitest.JSON[report](t, e.Do(http.MethodGet, "/api/v1/projects/reports/utilisation"+q, pm, nil), 200)
	// Asha: 8 hours over both projects, 6 billable; 40 h a week over 30 days less a leave day of 8 h.
	if len(r.People) != 1 || r.People[0].Employee.EmployeeCode != "ATS-000001" || r.People[0].ApprovedHours != 8 || r.People[0].BillableHours != 6 ||
		r.People[0].AvailableHours != 163.43 || r.People[0].LeaveDays != 1 || r.People[0].UtilisationPercent == nil || *r.People[0].UtilisationPercent != 3.67 {
		t.Fatalf("people: %+v", r.People)
	}
	if got := fmt.Sprintf("%+v", r.Projects); len(r.Projects) != 1 || r.Projects[0].Project.Code != "P4D" || r.Projects[0].ApprovedHours != 6 || r.Projects[0].People != 1 {
		t.Fatalf("projects: %s", got)
	}
	// A holder of the code who manages nothing gets an empty report; no code, 403; a long period, 422.
	if n := apitest.JSON[report](t, e.Do(http.MethodGet, "/api/v1/projects/reports/utilisation"+q, ishan, nil), 200); len(n.People)+len(n.Projects) != 0 || n.UtilisationPercent != nil {
		t.Fatalf("someone managing nothing: %+v", n)
	}
	problem(t, e, "/api/v1/projects/reports/utilisation"+q, other, 403, "")
	problem(t, e, "/api/v1/projects/reports/utilisation?from=2026-01-01&to=2027-06-30", pm, 422, "too_long")
}
