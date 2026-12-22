//go:build integration

package reports_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-36 (owner decision D-26 (5) to (8)): the overall income view by client, project and month, per
// currency, pending apart, with billable claims beside; for all-branch billing viewers. It exports
// through the reports export and is never a saved report (its run would carry rate data).
func TestProjectIncomeReport(t *testing.T) {
	e, hr, _, _, _ := setup(t)
	const asha = "00000000-0000-7000-8000-0000000000a5"
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-0000000036a7', $1, 'CL36', 'Client 36')`, apitest.TenantA)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable) VALUES
	  ('00000000-0000-7000-8000-0000000036a8', $1, '00000000-0000-7000-8000-0000000036a7', 'P36', 'Project 36', '2026-01-01', true),
	  ('00000000-0000-7000-8000-0000000036a9', $1, '00000000-0000-7000-8000-0000000036a7', 'U36', 'Dollar 36', '2026-01-01', true)`, apitest.TenantA)
	e.Exec(`INSERT INTO project_assignments (id, tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
	  ('00000000-0000-7000-8000-0000000036b1', $1, '00000000-0000-7000-8000-0000000036a8', $2, '2026-01-01', 50, true),
	  ('00000000-0000-7000-8000-0000000036b2', $1, '00000000-0000-7000-8000-0000000036a9', $2, '2026-01-01', 50, true)`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency) VALUES
	  ($1, '00000000-0000-7000-8000-0000000036b1', '2026-01-01', 1000, 'INR'), ($1, '00000000-0000-7000-8000-0000000036b2', '2026-01-01', 40, 'USD')`, apitest.TenantA)
	e.Exec(`WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ($1, $2, '2026-02-23') RETURNING id),
	  x AS (INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
	        SELECT $1, w.id, $2, '2026-02-27', p::uuid, 'Work', 1, h FROM w, (VALUES ('00000000-0000-7000-8000-0000000036a8', 8), ('00000000-0000-7000-8000-0000000036a9', 2)) v (p, h) RETURNING 1)
	  SELECT count(*) FROM x`, apitest.TenantA, asha)
	e.Exec(`WITH r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
	    SELECT $1, 'timesheet.week', id, '00000000-0000-7000-8000-0000000000a1' FROM timesheet_weeks WHERE employee_id = $2 AND week_start = '2026-02-23' RETURNING id, subject_id)
	  UPDATE timesheet_weeks t SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE t.id = r.subject_id`, apitest.TenantA, asha)
	e.Exec(`UPDATE timesheet_weeks SET status = 'approved' WHERE employee_id = $1 AND week_start = '2026-02-23'`, asha)

	type report struct {
		Rows []struct {
			Month, Currency, ApprovedAmount string
			ApprovedHours                   float64
			Client, Project                 struct{ Code string }
		}
		Expenses []struct{ Verified string }
	}
	q := "/api/v1/billing/income?from=2026-02-01&to=2026-02-28"
	problem(t, e, q, hr, 403, "") // reports without the billing code
	billID := e.User(apitest.TenantA, "bill36@tenant-a.example", "Billing viewer")
	e.Grant(billID, "reports.view", "employees.directory.view", "projects.master.view", "projects.billing.view", "reports.export")
	b := e.SignIn("bill36@tenant-a.example")
	r := apitest.JSON[report](t, e.Do(http.MethodGet, q, b, nil), 200)
	got := map[string]string{}
	for _, x := range r.Rows {
		if x.Client.Code == "CL36" {
			got[x.Project.Code+" "+x.Month+" "+x.Currency] = x.ApprovedAmount
		}
	}
	if len(got) != 2 || got["P36 2026-02 INR"] != "8000.00" || got["U36 2026-02 USD"] != "80.00" {
		t.Fatalf("each project's income in its own currency: %+v", r.Rows)
	}
	if len(r.Expenses) != 0 {
		t.Fatalf("no billable claims: %+v", r.Expenses)
	}
	problem(t, e, "/api/v1/billing/income?from=2026-01-01&to=2027-02-28", b, 422, "too_long")
	// Billing without the project list is not enough.
	onlyBill := e.User(apitest.TenantA, "bill36b@tenant-a.example", "Billing only")
	e.Grant(onlyBill, "projects.billing.view")
	problem(t, e, q, e.SignIn("bill36b@tenant-a.example"), 403, "")

	// The table exports (people in Coimbatore only: none), and it is never a saved report.
	x := apitest.JSON[struct {
		FileName string
		Rows     int
	}](t, e.Do(http.MethodPost, "/api/v1/reports/exports", b, map[string]any{"report": "project_income", "from": "2026-02-01", "to": "2026-02-28"}), 200)
	if x.FileName != "project-income-2026-02-01-to-2026-02-28.csv" || x.Rows != len(r.Rows) {
		t.Fatalf("export: %+v", x)
	}
	x = apitest.JSON[struct {
		FileName string
		Rows     int
	}](t, e.Do(http.MethodPost, "/api/v1/reports/exports", b, map[string]any{"report": "project_income", "from": "2026-02-01", "to": "2026-02-28", "branchId": coimbatore}), 200)
	if x.Rows != 0 {
		t.Fatalf("Asha is not in Coimbatore: %+v", x)
	}
	if body := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/reports/saved", b, map[string]any{"reportKey": "project_income",
		"name": "Income", "period": "fixed_dates", "from": "2026-02-01", "to": "2026-02-28"}), 422, "not saved"); !strings.Contains(body, "not_saveable") {
		t.Fatal(body)
	}
}
