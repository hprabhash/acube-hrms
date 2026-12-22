//go:build integration

package reports_test

import (
	"fmt"
	"math"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40b1 (owner decision D-24 (5); KL-96): timesheet utilisation, assets held and returned, and
// help desk volumes and times, each for the people the reader covers. Fictional data only.
func TestOperationalReports(t *testing.T) {
	e, hr, cbe, noDir, other := setup(t)
	const asha, lata = "00000000-0000-7000-8000-0000000000a5", "00000000-0000-7000-8000-000000000e12"
	const feb = "from=2026-02-01&to=2026-02-28"

	// Utilisation: Asha logs 8 hours on a billable assignment and 2 on a project she is not
	// billable on, in an approved week; she takes Monday 16 February off. Lata logs nothing.
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-0000000040a7', $1, 'CL40', 'Client 40')`, apitest.TenantA)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable) VALUES
	  ('00000000-0000-7000-8000-0000000040a8', $1, '00000000-0000-7000-8000-0000000040a7', 'P40', 'Billable 40', '2026-01-01', true),
	  ('00000000-0000-7000-8000-0000000040a9', $1, '00000000-0000-7000-8000-0000000040a7', 'N40', 'Internal 40', '2026-01-01', false)`, apitest.TenantA)
	e.Exec(`INSERT INTO project_assignments (id, tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
	  ('00000000-0000-7000-8000-0000000040b1', $1, '00000000-0000-7000-8000-0000000040a8', $2, '2026-01-01', 50, true),
	  ('00000000-0000-7000-8000-0000000040b2', $1, '00000000-0000-7000-8000-0000000040a9', $2, '2026-01-01', 50, false)`, apitest.TenantA, asha)
	e.Exec(`WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ($1, $2, '2026-02-23') RETURNING id)
	  INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
	  SELECT $1, w.id, $2, '2026-02-27', p::uuid, 'Work', 1, h FROM w, (VALUES ('00000000-0000-7000-8000-0000000040a8', 8), ('00000000-0000-7000-8000-0000000040a9', 2)) v (p, h)`, apitest.TenantA, asha)
	e.Exec(`WITH r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
	    SELECT $1, 'timesheet.week', id, '00000000-0000-7000-8000-0000000000a1' FROM timesheet_weeks WHERE employee_id = $2 AND week_start = '2026-02-23' RETURNING id, subject_id)
	  UPDATE timesheet_weeks t SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE t.id = r.subject_id`, apitest.TenantA, asha)
	e.Exec(`UPDATE timesheet_weeks SET status = 'approved' WHERE employee_id = $1 AND week_start = '2026-02-23'`, asha)
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000040f1', $1, 'Z41', 'Casual leave Z-40b', true, 12)`, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
	  VALUES ($1, $2, '00000000-0000-7000-8000-0000000040f1', '2026-02-16', '2026-02-16', 1, 'approved')`, apitest.TenantA, asha)

	type person struct {
		Employee                                                struct{ EmployeeCode string }
		ApprovedHours, BillableHours, AvailableHours, LeaveDays float64
		UtilisationPercent                                      *float64
	}
	type util struct {
		WeeklyHours, LeaveDayHours                   float64
		ApprovedHours, BillableHours, AvailableHours float64
		People                                       []person
		Projects                                     []struct {
			Project                      struct{ Code string }
			ApprovedHours, BillableHours float64
			People                       int
		}
	}
	// A reader of timesheets and projects without leave.view still gets the leave days.
	uID := e.User(apitest.TenantA, "util@tenant-a.example", "Utilisation reader")
	e.Grant(uID, "reports.view", "employees.directory.view", "timesheets.view", "projects.master.view", "reports.export")
	u := e.SignIn("util@tenant-a.example")
	r := apitest.JSON[util](t, e.Do(http.MethodGet, "/api/v1/reports/utilisation?"+feb, u, nil), 200)
	var days int
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT DATE '2026-02-28' - greatest(DATE '2026-02-01', joining_date) + 1 FROM employees WHERE id = $1`, asha).Scan(&days); err != nil {
		t.Fatal(err)
	}
	want := r.WeeklyHours*float64(days)/7 - r.LeaveDayHours
	got := map[string]person{}
	for _, p := range r.People {
		got[p.Employee.EmployeeCode] = p
	}
	a, ok := got["ATS-000001"]
	if !ok || a.ApprovedHours != 10 || a.BillableHours != 8 || a.LeaveDays != 1 || math.Abs(a.AvailableHours-want) > 0.01 || a.UtilisationPercent == nil ||
		math.Abs(*a.UtilisationPercent-math.Round(8/want*10000)/100) > 0.01 {
		t.Fatalf("Asha, %d days employed, %v available: %+v", days, want, r)
	}
	if l, ok := got["ATS-000102"]; !ok || l.ApprovedHours != 0 || l.UtilisationPercent == nil || *l.UtilisationPercent != 0 {
		t.Fatalf("Lata, employed in February with no hours: %+v", r.People)
	}
	if _, ok := got["ATS-000101"]; ok {
		t.Fatalf("Ravi joined in March: %+v", r.People)
	}
	projects := []string{}
	for _, p := range r.Projects {
		projects = append(projects, fmt.Sprintf("%s %v/%v %d", p.Project.Code, p.ApprovedHours, p.BillableHours, p.People))
	}
	if strings.Join(projects, ",") != "P40 8/8 1,N40 2/0 1" {
		t.Fatalf("by project: %v", projects)
	}
	if r.ApprovedHours != 10 || r.BillableHours != 8 {
		t.Fatalf("totals: %+v", r)
	}
	problem(t, e, "/api/v1/reports/utilisation?"+feb, cbe, 403, "")   // no timesheet codes
	problem(t, e, "/api/v1/reports/utilisation?"+feb, noDir, 403, "") // no directory
	problem(t, e, "/api/v1/reports/utilisation?"+feb, other, 403, "")

	// Assets: Asha holds a laptop handed over on 10 February, due back on the 20th, and a monitor
	// from January returned in March; Lata returned a damaged phone on 15 February.
	e.Exec(`INSERT INTO assets (id, tenant_id, tag, category, name, branch_id) VALUES
	  ('00000000-0000-7000-8000-0000000040c1', $1, 'LAP-Z40', 'laptop', 'Laptop', $2),
	  ('00000000-0000-7000-8000-0000000040c2', $1, 'MON-Z40', 'monitor', 'Monitor', $2),
	  ('00000000-0000-7000-8000-0000000040c3', $1, 'PHN-Z40', 'phone', 'Phone', $3)`, apitest.TenantA, headOffice, coimbatore)
	e.Exec(`INSERT INTO asset_custody (id, tenant_id, asset_id, employee_id, assigned_on, condition_out, due_on) VALUES
	  ('00000000-0000-7000-8000-0000000040d1', $1, '00000000-0000-7000-8000-0000000040c1', $2, '2026-02-10', 'new', '2026-02-20'),
	  ('00000000-0000-7000-8000-0000000040d2', $1, '00000000-0000-7000-8000-0000000040c2', $2, '2026-01-02', 'good', NULL),
	  ('00000000-0000-7000-8000-0000000040d3', $1, '00000000-0000-7000-8000-0000000040c3', $3, '2025-12-01', 'good', NULL)`, apitest.TenantA, asha, lata)
	e.Exec(`UPDATE asset_custody SET returned_on = '2026-03-05', condition_in = 'good' WHERE id = '00000000-0000-7000-8000-0000000040d2'`)
	e.Exec(`UPDATE asset_custody SET returned_on = '2026-02-15', condition_in = 'damaged' WHERE id = '00000000-0000-7000-8000-0000000040d3'`)
	type assets struct {
		Held, Issued, Returned, Overdue int
		Categories                      []struct {
			Category                                               string
			Held, Issued, Returned, ReturnedDamagedOrLost, Overdue int
		}
		Holders []struct {
			Employee      struct{ EmployeeCode string }
			Held, Overdue int
			Tags          []string
		}
	}
	problem(t, e, "/api/v1/reports/assets?"+feb, hr, 403, "") // no assets.view
	aID := e.User(apitest.TenantA, "assets@tenant-a.example", "Asset reader")
	e.Grant(aID, "reports.view", "employees.directory.view", "assets.view")
	ar := apitest.JSON[assets](t, e.Do(http.MethodGet, "/api/v1/reports/assets?"+feb, e.SignIn("assets@tenant-a.example"), nil), 200)
	cats := []string{}
	for _, c := range ar.Categories {
		cats = append(cats, fmt.Sprintf("%s %d/%d/%d/%d/%d", c.Category, c.Held, c.Issued, c.Returned, c.ReturnedDamagedOrLost, c.Overdue))
	}
	if ar.Held != 2 || ar.Issued != 1 || ar.Returned != 1 || ar.Overdue != 1 || strings.Join(cats, ",") != "laptop 1/1/0/0/1,monitor 1/0/0/0/0,phone 0/0/1/1/0" {
		t.Fatalf("assets in February: %+v %v", ar, cats)
	}
	if len(ar.Holders) != 1 || ar.Holders[0].Employee.EmployeeCode != "ATS-000001" || ar.Holders[0].Held != 2 || ar.Holders[0].Overdue != 1 ||
		strings.Join(ar.Holders[0].Tags, ",") != "LAP-Z40,MON-Z40" {
		t.Fatalf("holders: %+v", ar.Holders)
	}
	// A Coimbatore reader sees Lata's return only.
	cID := e.User(apitest.TenantA, "cbe.assets@tenant-a.example", "Coimbatore assets")
	e.Grant(cID, "employees.directory.view")
	e.GrantIn(cID, []string{coimbatore}, "reports.view", "assets.view")
	if c := apitest.JSON[assets](t, e.Do(http.MethodGet, "/api/v1/reports/assets?"+feb, e.SignIn("cbe.assets@tenant-a.example"), nil), 200); c.Held != 0 || c.Returned != 1 || len(c.Holders) != 0 {
		t.Fatalf("Coimbatore assets: %+v", c)
	}

	// Help desk: Asha's IT tickets: one raised on 2 February answered in 2 hours and resolved in
	// 20, one raised on 10 February answered in 4 hours and still open, one raised in January and
	// resolved on 3 February; and an HR ticket the IT handler does not see.
	e.Exec(`INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details, requester_user_id, requester_employee_id, branch_id, assignee_user_id,
	    status, first_response_at, resolved_at, created_at) VALUES
	  ($1, 'it', 'normal', 'Laptop slow', 'Slow', $2, $3, $4, NULL, 'resolved', '2026-02-02 12:00+05:30', '2026-02-03 06:00+05:30', '2026-02-02 10:00+05:30'),
	  ($1, 'it', 'normal', 'No network', 'Down', $2, $3, $4, NULL, 'open', '2026-02-10 13:00+05:30', NULL, '2026-02-10 09:00+05:30'),
	  ($1, 'it', 'normal', 'Old ticket', 'Old', $2, $3, $4, NULL, 'resolved', '2026-01-20 10:00+05:30', '2026-02-03 10:00+05:30', '2026-01-20 09:00+05:30'),
	  ($1, 'hr', 'normal', 'Payslip copy', 'Copy', $2, $3, $4, NULL, 'open', NULL, NULL, '2026-02-11 09:00+05:30')`,
		apitest.TenantA, apitest.UserA1, asha, headOffice)
	type desk struct {
		Raised, Resolved, OpenAtEnd                     int
		MedianFirstResponseHours, MedianResolutionHours *float64
		Categories                                      []struct {
			Category                    string
			Raised, Resolved, OpenAtEnd int
		}
	}
	if d := apitest.JSON[desk](t, e.Do(http.MethodGet, "/api/v1/reports/helpdesk?"+feb, hr, nil), 200); len(d.Categories) != 0 || d.Raised != 0 {
		t.Fatalf("someone who handles no queue: %+v", d)
	}
	hID := e.User(apitest.TenantA, "itdesk@tenant-a.example", "IT desk")
	e.Grant(hID, "reports.view", "employees.directory.view", "helpdesk.it.handle")
	d := apitest.JSON[desk](t, e.Do(http.MethodGet, "/api/v1/reports/helpdesk?"+feb, e.SignIn("itdesk@tenant-a.example"), nil), 200)
	if d.Raised != 2 || d.Resolved != 2 || d.OpenAtEnd != 1 || d.MedianFirstResponseHours == nil || *d.MedianFirstResponseHours != 3 ||
		d.MedianResolutionHours == nil || *d.MedianResolutionHours != 20 || len(d.Categories) != 1 || d.Categories[0].Category != "it" || d.Categories[0].Raised != 2 {
		t.Fatalf("IT in February: %+v", d)
	}

	// Each may be saved and exported (D-24 (7) under D-08).
	for _, c := range []struct {
		key string
		as  apitest.Session
	}{{"utilisation", u}} {
		x := apitest.JSON[struct{ Rows int }](t, e.Do(http.MethodPost, "/api/v1/reports/exports", c.as,
			map[string]any{"report": c.key, "from": "2026-02-01", "to": "2026-02-28"}), 200)
		if x.Rows < 3 {
			t.Fatalf("%s export: %+v", c.key, x)
		}
	}
	s := apitest.JSON[struct{ Id string }](t, e.Do(http.MethodPost, "/api/v1/reports/saved", u,
		map[string]any{"reportKey": "utilisation", "name": "February utilisation", "period": "fixed_dates", "from": "2026-02-01", "to": "2026-02-28"}), 201)
	run := apitest.JSON[struct{ Utilisation *util }](t, e.Do(http.MethodGet, "/api/v1/reports/saved/"+s.Id+"/run", u, nil), 200)
	if run.Utilisation == nil || run.Utilisation.BillableHours != 8 {
		t.Fatalf("saved run: %+v", run)
	}
}
