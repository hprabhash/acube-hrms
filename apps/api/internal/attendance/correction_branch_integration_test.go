//go:build integration

package attendance_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type correctionBranch struct {
	ID       string
	Employee struct{ ID, DisplayName string }
	Branch   *struct{ ID, Name string }
}

// ATT-005: a correction names the branch of the person's position today, for whoever already
// reads the correction: nothing new is listed, a person with no position has no branch, and
// another company's corrections and branches never appear.
func TestCorrectionBranch(t *testing.T) {
	e, h, m, a := setup(t)
	const (
		pune   = "00000000-0000-7000-8000-000000008b01"
		bina   = "00000000-0000-7000-8000-000000008e01"
		chitra = "00000000-0000-7000-8000-000000008e02"
	)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'PUN', 'Pune')`, pune, apitest.TenantA)
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $3, 'ATS-000801', 'Bina', 'B', '2025-01-01', 'active'), ($2, $3, 'ATS-000802', 'Chitra', 'C', '2025-01-01', 'active')`, bina, chitra, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2025-01-01', $3, $4, $5)`, apitest.TenantA, bina, pune, department, designation)
	// Chitra has no position today. One approved correction each.
	for _, emp := range []string{asha, bina, chitra} {
		e.Exec(`INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status)
			VALUES ($1, $2, '2026-11-06', '09:00', '17:30', 'Forgot', 'approved')`, apitest.TenantA, emp)
	}
	e.Exec(`INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status)
		VALUES ($1, '00000000-0000-7000-8000-0000000000b5', '2026-11-06', '09:00', '17:30', 'Forgot', 'approved')`, apitest.TenantB)

	list := func(s apitest.Session, path string) map[string]string {
		t.Helper()
		m := map[string]string{}
		for _, r := range apitest.JSON[struct{ Data []correctionBranch }](t, e.Do(http.MethodGet, path, s, nil), 200).Data {
			m[r.Employee.ID] = "none"
			if r.Branch != nil {
				m[r.Employee.ID] = r.Branch.ID + " " + r.Branch.Name
			}
		}
		return m
	}
	hq := headOffice + " Head office A"
	// HR for all branches: the company's three, each with their branch, or none.
	if got := list(h, "/api/v1/attendance/corrections"); len(got) != 3 || got[asha] != hq || got[bina] != pune+" Pune" || got[chitra] != "none" {
		t.Fatalf("all-branch HR: %v", got)
	}
	// HR for the head office: the head office's correction only, so no other branch is named.
	branchHR := e.User(apitest.TenantA, "branch-hr@tenant-a.example", "Branch HR")
	e.GrantIn(branchHR, []string{headOffice}, "attendance.view")
	if got := list(e.SignIn("branch-hr@tenant-a.example"), "/api/v1/attendance/corrections"); len(got) != 1 || got[asha] != hq {
		t.Fatalf("head-office HR: %v", got)
	}
	// D-70 (UX-C-031): the first page carries how many rows the same list holds, whatever the
	// page size, counted under the same scope: all-branch HR three (not tenant B's), none pending, head-office HR one, the
	// manager's team one; a later page carries none.
	total := func(s apitest.Session, path string) *int {
		t.Helper()
		return apitest.JSON[struct{ Total *int }](t, e.Do(http.MethodGet, path, s, nil), 200).Total
	}
	if n := total(h, "/api/v1/attendance/corrections?limit=1"); n == nil || *n != 3 {
		t.Fatalf("all-branch HR total: %v", n)
	}
	if n := total(h, "/api/v1/attendance/corrections?status=pending&limit=1"); n == nil || *n != 0 {
		t.Fatalf("all-branch HR pending total: %v", n)
	}
	if n := total(e.SignIn("branch-hr@tenant-a.example"), "/api/v1/attendance/corrections?limit=1"); n == nil || *n != 1 {
		t.Fatalf("head-office HR total: %v", n)
	}
	if n := total(m, "/api/v1/attendance/corrections?team=true&limit=1"); n == nil || *n != 1 {
		t.Fatalf("the manager's total: %v", n)
	}
	first := apitest.JSON[struct {
		Page struct{ NextCursor *string }
	}](t, e.Do(http.MethodGet, "/api/v1/attendance/corrections?limit=1", h, nil), 200)
	if first.Page.NextCursor == nil {
		t.Fatal("no next page")
	}
	if n := total(h, "/api/v1/attendance/corrections?limit=1&cursor="+*first.Page.NextCursor); n != nil {
		t.Fatalf("a later page carries a total: %v", *n)
	}
	// The manager's team, and the person themselves: the rows they had, with the branch.
	if got := list(m, "/api/v1/attendance/corrections?team=true"); len(got) != 1 || got[asha] != hq {
		t.Fatalf("the manager: %v", got)
	}
	if got := list(a, "/api/v1/me/attendance/corrections"); len(got) != 1 || got[asha] != hq {
		t.Fatalf("Asha: %v", got)
	}
	// The branch is today's: after a move the same correction names the new branch.
	e.Exec(`UPDATE employee_positions SET branch_id = $2 WHERE employee_id = $1`, asha, pune)
	if got := list(h, "/api/v1/attendance/corrections"); got[asha] != pune+" Pune" {
		t.Fatalf("after a move: %v", got)
	}
}
