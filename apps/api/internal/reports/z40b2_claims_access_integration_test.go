//go:build integration

package reports_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40b2 (owner decision D-24 (5), (6); KL-96): claims and advances, money data for all-branch
// payroll salary readers only; and the access review of every account's roles. Fictional data only.
func TestClaimsAdvancesAndAccessReview(t *testing.T) {
	e, hr, _, _, other := setup(t)
	const asha, lata = "00000000-0000-7000-8000-0000000000a5", "00000000-0000-7000-8000-000000000e12"
	// A loan request is stamped now, so the period is the 30 days to the company's today.
	var from, to string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT ((now() AT TIME ZONE timezone)::date - 30)::text, ((now() AT TIME ZONE timezone)::date)::text FROM tenants WHERE id = $1`,
		apitest.TenantA).Scan(&from, &to); err != nil {
		t.Fatal(err)
	}
	period := "from=" + from + "&to=" + to

	// Asha's travel claims five days ago: verified, waiting with the approver, waiting with payroll,
	// rejected and withdrawn; one sixty days ago, outside the period.
	e.Exec(`INSERT INTO claim_types (id, tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
	  VALUES ('00000000-0000-7000-8000-0000000041c0', $1, 'TRAVEL40', 'Travel', 'business', NULL, 'none', false, false, 'exempt')`, apitest.TenantA)
	e.Exec(`INSERT INTO reimbursement_claims (tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, status, submitted_by,
	    verified_at, verified_by, rejected_at, rejected_by, reject_reason, withdrawn_at)
	  SELECT $1, $2, '00000000-0000-7000-8000-0000000041c0', $4::date - d, a, 'Client visit', true, s, $3,
	         CASE WHEN s = 'verified' THEN now() END, CASE WHEN s = 'verified' THEN $3::uuid END,
	         CASE WHEN s = 'rejected' THEN now() END, CASE WHEN s = 'rejected' THEN $3::uuid END, CASE WHEN s = 'rejected' THEN 'No bill' END,
	         CASE WHEN s = 'withdrawn' THEN now() END
	    FROM (VALUES (5, 1200, 'verified'), (5, 300, 'submitted'), (5, 450, 'approved'), (5, 900, 'rejected'), (5, 800, 'withdrawn'), (60, 5000, 'verified')) v (d, a, s)`,
		apitest.TenantA, asha, apitest.UserA1, to)
	// A meal claim she withdrew: its type has nothing else, so it shows no row.
	e.Exec(`INSERT INTO claim_types (id, tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
	  VALUES ('00000000-0000-7000-8000-0000000041c1', $1, 'MEAL40', 'Meals', 'business', NULL, 'none', false, false, 'exempt')`, apitest.TenantA)
	e.Exec(`INSERT INTO reimbursement_claims (tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, status, submitted_by, withdrawn_at)
	  VALUES ($1, $2, '00000000-0000-7000-8000-0000000041c1', $4::date - 3, 250, 'Lunch', true, 'withdrawn', $3, now())`, apitest.TenantA, asha, apitest.UserA1, to)
	// An approved advance and a pending loan for Asha; a rejected advance for Lata (Coimbatore),
	// who has left, so she counts only for a reader covering her.
	e.Exec(`INSERT INTO employee_loans (tenant_id, employee_id, number, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose,
	    rule_from, status, requested_by, decided_by, decided_at, start_period, decision_reason) VALUES
	  ($1, $2, 'LN-2026-401', 'advance', 20000, 2, 0, 10000, 20000, 'Medical bills', '2026-01-01', 'approved', $4, $4, now(), date_trunc('month', now())::date, NULL),
	  ($1, $2, 'LN-2026-402', 'loan', 50000, 10, 0, 5000, 50000, 'House repair', '2026-01-01', 'pending', $4, NULL, NULL, NULL, NULL),
	  ($1, $3, 'LN-2026-403', 'advance', 8000, 1, 0, 8000, 8000, 'Travel', '2026-01-01', 'rejected', $4, $4, now(), NULL, 'Over the limit')`,
		apitest.TenantA, asha, lata, apitest.UserA1)

	type money struct {
		Claims []struct {
			ClaimType                                     struct{ Code string }
			WaitingClaims, VerifiedClaims, RejectedClaims int
			WaitingAmount, VerifiedAmount, RejectedAmount string
			People                                        int
		}
		Advances []struct {
			Kind                                   string
			Requested, Pending, Approved, Rejected int
			RequestedAmount, ApprovedAmount        string
		}
	}
	q := "/api/v1/reports/claims-advances?" + period
	problem(t, e, q, hr, 403, "") // HR without the salary code
	branchPay := e.User(apitest.TenantA, "branchpay@tenant-a.example", "Branch payroll")
	e.Grant(branchPay, "employees.directory.view")
	e.GrantIn(branchPay, []string{coimbatore}, "reports.view", "payroll.salary.view")
	problem(t, e, q, e.SignIn("branchpay@tenant-a.example"), 403, "") // money data needs all branches
	pay := e.User(apitest.TenantA, "payroll40@tenant-a.example", "Payroll reader")
	e.Grant(pay, "reports.view", "employees.directory.view", "payroll.salary.view", "reports.export")
	ps := e.SignIn("payroll40@tenant-a.example")
	m := apitest.JSON[money](t, e.Do(http.MethodGet, q, ps, nil), 200)
	got := []string{}
	for _, c := range m.Claims {
		if c.ClaimType.Code == "MEAL40" {
			t.Fatalf("a type with only a withdrawn claim: %+v", c)
		}
		if c.ClaimType.Code == "TRAVEL40" {
			got = append(got, fmt.Sprintf("%d %s/%d %s/%d %s/%d", c.WaitingClaims, c.WaitingAmount, c.VerifiedClaims, c.VerifiedAmount, c.RejectedClaims, c.RejectedAmount, c.People))
		}
	}
	if strings.Join(got, ",") != "2 750.00/1 1200.00/1 900.00/1" {
		t.Fatalf("claims in the period, withdrawn and older aside: %v", got)
	}
	loans := []string{}
	for _, a := range m.Advances {
		loans = append(loans, fmt.Sprintf("%s %d %s p%d a%d %s r%d", a.Kind, a.Requested, a.RequestedAmount, a.Pending, a.Approved, a.ApprovedAmount, a.Rejected))
	}
	if strings.Join(loans, ",") != "advance 2 28000.00 p0 a1 20000.00 r1,loan 1 50000.00 p1 a0 0.00 r0" {
		t.Fatalf("advances and loans: %v", loans)
	}
	// The head office filter leaves out Lata's advance.
	if h := apitest.JSON[money](t, e.Do(http.MethodGet, q+"&branchId="+headOffice, ps, nil), 200); len(h.Advances) != 2 || h.Advances[0].Requested != 1 {
		t.Fatalf("head office: %+v", h.Advances)
	}
	if x := apitest.JSON[struct{ Rows int }](t, e.Do(http.MethodPost, "/api/v1/reports/exports", ps,
		map[string]any{"report": "claims_advances", "from": from, "to": to}), 200); x.Rows < 3 {
		t.Fatalf("export: %+v", x)
	}

	// The access review: every account with its roles and sensitive codes, as of now.
	type review struct {
		AsOf                                string
		Users, WithRoles, DisabledWithRoles int
		Rows                                []struct {
			User          struct{ DisplayName string }
			Email, Status string
			Roles         []struct {
				Role        struct{ Name string }
				AllBranches bool
				Branches    []struct{ Name string }
			}
			Permissions          int
			SensitivePermissions []string
		}
	}
	problem(t, e, "/api/v1/reports/access-review", hr, 403, "") // no access codes
	problem(t, e, "/api/v1/reports/access-review", other, 403, "")
	aud := e.User(apitest.TenantA, "auditor@tenant-a.example", "Access auditor")
	e.Grant(aud, "reports.view", "access.roles.view", "users.view", "reports.export")
	as := e.SignIn("auditor@tenant-a.example")
	// A disabled account that still holds a role is counted to review first.
	gone := e.User(apitest.TenantA, "gone@tenant-a.example", "Gone person")
	e.Grant(gone, "payroll.salary.view")
	e.Exec(`UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = $1`, gone)
	r := apitest.JSON[review](t, e.Do(http.MethodGet, "/api/v1/reports/access-review", as, nil), 200)
	if r.AsOf != to || r.Users < 5 || r.DisabledWithRoles < 1 || r.WithRoles < 4 {
		t.Fatalf("the review: %d users, %d with roles, %d disabled with roles, as of %s", r.Users, r.WithRoles, r.DisabledWithRoles, r.AsOf)
	}
	rows := map[string]int{}
	for i, x := range r.Rows {
		rows[x.Email] = i
	}
	b := r.Rows[rows["branchpay@tenant-a.example"]]
	limited := false
	for _, g := range b.Roles {
		if !g.AllBranches && len(g.Branches) == 1 && g.Branches[0].Name == "Coimbatore" {
			limited = true
		}
	}
	if !limited || !contains(b.SensitivePermissions, "payroll.salary.view") {
		t.Fatalf("the branch payroll reader: %+v", b)
	}
	if g := r.Rows[rows["gone@tenant-a.example"]]; g.Status != "disabled" || len(g.Roles) == 0 {
		t.Fatalf("the disabled account: %+v", g)
	}
	if o := r.Rows[rows["other@tenant-a.example"]]; len(o.Roles) != 0 || o.Permissions != 0 {
		t.Fatalf("an account with no role: %+v", o)
	}
	s := apitest.JSON[struct{ Id string }](t, e.Do(http.MethodPost, "/api/v1/reports/saved", as,
		map[string]any{"reportKey": "access_review", "name": "Quarterly access review", "period": "this_quarter"}), 201)
	run := apitest.JSON[struct{ AccessReview *review }](t, e.Do(http.MethodGet, "/api/v1/reports/saved/"+s.Id+"/run", as, nil), 200)
	if run.AccessReview == nil || run.AccessReview.Users != r.Users {
		t.Fatalf("saved run: %+v", run)
	}
	if x := apitest.JSON[struct{ Rows int }](t, e.Do(http.MethodPost, "/api/v1/reports/exports", as,
		map[string]any{"report": "access_review", "to": to}), 200); x.Rows != r.Users {
		t.Fatalf("access export: %+v", x)
	}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}
