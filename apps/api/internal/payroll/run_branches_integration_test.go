//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// PAY-005: a run's detail counts the distinct branches of the people on its lines, each placed
// as its line is: by their last position on or before the month's last day. Fictional data.
func TestPayrollRunBranchCount(t *testing.T) {
	e, pay, _, fin, a, _ := runSetup(t, "1200000.00")
	const (
		headOffice = "00000000-0000-7000-8000-0000000000a2"
		dept       = "00000000-0000-7000-8000-0000000000a3"
		desig      = "00000000-0000-7000-8000-0000000000a4"
		pune       = "00000000-0000-7000-8000-000000009b01"
	)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'PUN', 'Pune')`, pune, apitest.TenantA)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)

	type counted struct {
		Counts struct{ Branches *int }
	}
	branches := func(s apitest.Session) int {
		t.Helper()
		c := apitest.JSON[counted](t, e.Do(http.MethodGet, base, s, nil), 200)
		if c.Counts.Branches == nil {
			t.Fatal("no counts.branches")
		}
		// The figure is the number of different branches on the run's own lines.
		lines := apitest.JSON[struct {
			Data []struct{ Branch *string }
		}](t, e.Do(http.MethodGet, base+"/lines", s, nil), 200)
		seen := map[string]bool{}
		for _, l := range lines.Data {
			if l.Branch != nil {
				seen[*l.Branch] = true
			}
		}
		if len(lines.Data) != 2 || len(seen) != *c.Counts.Branches {
			t.Fatalf("%d lines naming %d branches, counted %d", len(lines.Data), len(seen), *c.Counts.Branches)
		}
		return *c.Counts.Branches
	}
	place := func(employee, branch, from string) {
		t.Helper()
		e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
			VALUES ($1, $2, $3, $4, $5, $6)`, apitest.TenantA, employee, from, branch, dept, desig)
	}
	// Nobody has a position: no branch to count.
	if n := branches(pay); n != 0 {
		t.Fatalf("no positions: %d", n)
	}
	// Both at the head office: one branch, for the finance reader too.
	place(asha, headOffice, "2026-01-01")
	place(payEmployee, headOffice, "2026-01-01")
	if n := branches(pay); n != 1 {
		t.Fatalf("both at the head office: %d", n)
	}
	if n := branches(fin); n != 1 {
		t.Fatalf("finance: %d", n)
	}
	// A move after the month does not change the month's run.
	e.Exec(`UPDATE employee_positions SET effective_to = '2026-12-10' WHERE employee_id = $1`, asha)
	place(asha, pune, "2026-12-10")
	if n := branches(pay); n != 1 {
		t.Fatalf("a move in December: %d", n)
	}
	// A move inside the month does: the person counts where the month ends.
	e.Exec(`UPDATE employee_positions SET effective_to = '2026-11-15' WHERE employee_id = $1`, payEmployee)
	place(payEmployee, pune, "2026-11-15")
	if n := branches(pay); n != 2 {
		t.Fatalf("a move in November: %d", n)
	}
	// Another company's people and branches change nothing; without a run permission it is 403.
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, '00000000-0000-7000-8000-0000000000b5', '2026-01-01', '00000000-0000-7000-8000-0000000000b2',
		        '00000000-0000-7000-8000-0000000000b3', '00000000-0000-7000-8000-0000000000b4')`, apitest.TenantB)
	if n := branches(pay); n != 2 {
		t.Fatalf("after another company's position: %d", n)
	}
	apitest.Status(t, e.Do(http.MethodGet, base, a, nil), 403, "an employee")
	b := e.User(apitest.TenantB, "pay@tenant-b.example", "Payroll B")
	e.Grant(b, "payroll.runs.view")
	apitest.Status(t, e.Do(http.MethodGet, base, e.SignIn("pay@tenant-b.example"), nil), 404, "another company's run")
}
