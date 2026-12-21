//go:build integration

package reports_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-26e (owner decision D-18 (6)): claims billable to a client project, by client and project, for
// all-branch billing viewers; verified and waiting apart; no invoicing.
func TestBillableExpenses(t *testing.T) {
	e, hr, _, _, _ := setup(t)
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-0000000000a7', $1, 'CL1', 'Client one')`, apitest.TenantA)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable)
	  VALUES ('00000000-0000-7000-8000-0000000000a8', $1, '00000000-0000-7000-8000-0000000000a7', 'P1', 'Project one', '2026-05-01', true)`, apitest.TenantA)
	e.Exec(`INSERT INTO claim_types (id, tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
	  VALUES ('00000000-0000-7000-8000-0000000017c0', $1, 'TRAVEL', 'Travel', 'business', NULL, 'none', false, false, 'exempt')`, apitest.TenantA)
	e.Exec(`INSERT INTO reimbursement_claims (tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, project_id, bill_kept, status,
	    verified_at, verified_by, rejected_at, rejected_by, reject_reason, submitted_by)
	  SELECT $1, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-0000000017c0', d::date, a, 'Client visit', p::uuid, true, s,
	         CASE WHEN s = 'verified' THEN now() END, CASE WHEN s = 'verified' THEN '00000000-0000-7000-8000-0000000000a1'::uuid END,
	         CASE WHEN s = 'rejected' THEN now() END, CASE WHEN s = 'rejected' THEN '00000000-0000-7000-8000-0000000000a1'::uuid END,
	         CASE WHEN s = 'rejected' THEN 'No' END, '00000000-0000-7000-8000-0000000000a1'
	    FROM (VALUES ('2026-11-10', 1200, '00000000-0000-7000-8000-0000000000a8', 'verified'), ('2026-11-12', 300, '00000000-0000-7000-8000-0000000000a8', 'submitted'),
	                 ('2026-11-13', 450, '00000000-0000-7000-8000-0000000000a8', 'approved'), ('2026-11-14', 900, '00000000-0000-7000-8000-0000000000a8', 'rejected'),
	                 ('2026-11-16', 700, NULL, 'verified'), ('2026-12-01', 650, '00000000-0000-7000-8000-0000000000a8', 'verified')) v (d, a, p, s)`, apitest.TenantA)
	q := "/api/v1/reports/billable-expenses?from=2026-11-01&to=2026-11-30"
	type report struct {
		Rows []struct {
			Client, Project   struct{ Code, Name string }
			Verified, Waiting string
			Claims, People    int
		}
	}

	problem(t, e, q, hr, 403, "") // reports and projects, without the billing code
	billID := e.User(apitest.TenantA, "bill@tenant-a.example", "Billing viewer")
	e.Grant(billID, "reports.view", "employees.directory.view", "projects.master.view", "projects.billing.view", "reports.export")
	b := e.SignIn("bill@tenant-a.example")
	r := apitest.JSON[report](t, e.Do(http.MethodGet, q, b, nil), 200)
	if len(r.Rows) != 1 || r.Rows[0].Client.Code != "CL1" || r.Rows[0].Project.Code != "P1" || r.Rows[0].Verified != "1200.00" ||
		r.Rows[0].Waiting != "750.00" || r.Rows[0].Claims != 3 || r.Rows[0].People != 1 {
		t.Fatalf("November: %+v", r)
	}
	if r := apitest.JSON[report](t, e.Do(http.MethodGet, "/api/v1/reports/billable-expenses?from=2026-10-01&to=2026-10-31", b, nil), 200); len(r.Rows) != 0 {
		t.Fatalf("October has none: %+v", r)
	}
	if r := apitest.JSON[report](t, e.Do(http.MethodGet, q+"&branchId="+coimbatore, b, nil), 200); len(r.Rows) != 0 {
		t.Fatalf("Asha is not in Coimbatore: %+v", r)
	}

	// Billing in one branch only is not enough: income and expenses are read company-wide.
	branchID := e.User(apitest.TenantA, "bill-cbe@tenant-a.example", "Branch billing")
	e.Grant(branchID, "reports.view", "employees.directory.view", "projects.master.view")
	e.GrantIn(branchID, []string{coimbatore}, "projects.billing.view")
	problem(t, e, q, e.SignIn("bill-cbe@tenant-a.example"), 403, "")

	// The table exports, and a saved report runs it.
	x := apitest.JSON[struct {
		FileName string
		Rows     int
	}](t, e.Do(http.MethodPost, "/api/v1/reports/exports", b, map[string]any{"report": "billable_expenses", "from": "2026-11-01", "to": "2026-11-30"}), 200)
	if x.FileName != "billable-expenses-2026-11-01-to-2026-11-30.csv" || x.Rows != 1 {
		t.Fatalf("export: %+v", x)
	}
	saved := apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/reports/saved", b, map[string]any{"reportKey": "billable_expenses",
		"name": "Client expenses", "period": "fixed_dates", "from": "2026-11-01", "to": "2026-11-30"}), 201)
	run := apitest.JSON[struct{ BillableExpenses *report }](t, e.Do(http.MethodGet, "/api/v1/reports/saved/"+saved.ID+"/run", b, nil), 200)
	if run.BillableExpenses == nil || len(run.BillableExpenses.Rows) != 1 || run.BillableExpenses.Rows[0].Verified != "1200.00" {
		t.Fatalf("saved run: %+v", run)
	}
}
