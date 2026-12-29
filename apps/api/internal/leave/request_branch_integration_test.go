//go:build integration

package leave_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type branchRow struct {
	ID       string
	Employee struct{ ID, DisplayName string }
	Branch   *struct{ ID, Name string }
}

// LVE: a leave request names the branch of the person's position today, for whoever already
// reads the request: nothing new is listed, a person with no position has no branch, and
// another company's requests and branches never appear.
func TestLeaveRequestBranch(t *testing.T) {
	e, h, m, a, lt := setup(t)
	const (
		pune   = "00000000-0000-7000-8000-000000007b01"
		bina   = "00000000-0000-7000-8000-000000007e01"
		chitra = "00000000-0000-7000-8000-000000007e02"
	)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'PUN', 'Pune')`, pune, apitest.TenantA)
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $3, 'ATS-000701', 'Bina', 'B', '2025-01-01', 'active'), ($2, $3, 'ATS-000702', 'Chitra', 'C', '2025-01-01', 'active')`, bina, chitra, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2025-01-01', $3, $4, $5)`, apitest.TenantA, bina, pune, department, designation)
	// Chitra has no position today. One approved day each.
	for i, emp := range []string{asha, bina, chitra} {
		e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
			VALUES ($1, $2, $3, '2026-11-10'::date + $4::int, '2026-11-10'::date + $4::int, 1, 'approved')`, apitest.TenantA, emp, lt.ID, i)
	}
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-000000007c01', $1, 'CL', 'Casual leave', true, 12)`, apitest.TenantB)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
		VALUES ($1, '00000000-0000-7000-8000-0000000000b5', '00000000-0000-7000-8000-000000007c01', '2026-11-10', '2026-11-10', 1, 'approved')`, apitest.TenantB)

	list := func(s apitest.Session, path string) map[string]string {
		t.Helper()
		m := map[string]string{}
		for _, r := range apitest.JSON[struct{ Data []branchRow }](t, e.Do(http.MethodGet, path, s, nil), 200).Data {
			m[r.Employee.ID] = "none"
			if r.Branch != nil {
				m[r.Employee.ID] = r.Branch.ID + " " + r.Branch.Name
			}
		}
		return m
	}
	hq := headOffice + " Head office A"
	// HR for all branches: the company's three, each with their branch, or none.
	if got := list(h, "/api/v1/leave/requests"); len(got) != 3 || got[asha] != hq || got[bina] != pune+" Pune" || got[chitra] != "none" {
		t.Fatalf("all-branch HR: %v", got)
	}
	// HR for the head office: the head office's request only, so no other branch is named.
	branchHR := e.User(apitest.TenantA, "branch-hr@tenant-a.example", "Branch HR")
	e.GrantIn(branchHR, []string{headOffice}, "leave.view")
	if got := list(e.SignIn("branch-hr@tenant-a.example"), "/api/v1/leave/requests"); len(got) != 1 || got[asha] != hq {
		t.Fatalf("head-office HR: %v", got)
	}
	// The manager's team, and the person themselves: the rows they had, with the branch.
	if got := list(m, "/api/v1/leave/requests?team=true"); len(got) != 1 || got[asha] != hq {
		t.Fatalf("the manager: %v", got)
	}
	if got := list(a, "/api/v1/me/leave/requests"); len(got) != 1 || got[asha] != hq {
		t.Fatalf("Asha: %v", got)
	}
	// The branch is today's: after a move the same request names the new branch.
	e.Exec(`UPDATE employee_positions SET branch_id = $2 WHERE employee_id = $1`, asha, pune)
	if got := list(h, "/api/v1/leave/requests"); got[asha] != pune+" Pune" {
		t.Fatalf("after a move: %v", got)
	}
}
