//go:build integration

package org_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type countedDept struct {
	ID, Name  string
	Headcount *int
}

// ORG-005, HR-004: the departments list carries each department's headcount: the people
// employed today (joined, not yet left, a joiner once confirmed: the headcount report's rule)
// whose position today is in it. It counts people the caller could list in the directory, so
// it is there only for a caller who may read the directory, and never counts another company's.
func TestDepartmentHeadcount(t *testing.T) {
	e := apitest.New(t)
	const (
		engineering = "00000000-0000-7000-8000-0000000000a3" // the fixture department
		headOffice  = "00000000-0000-7000-8000-0000000000a2"
		desig       = "00000000-0000-7000-8000-0000000000a4"
	)
	var sales, empty string
	for name, into := range map[string]*string{"Sales": &sales, "Empty": &empty} {
		if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO departments (tenant_id, name) VALUES ($1, $2) RETURNING id`, apitest.TenantA, name).Scan(into); err != nil {
			t.Fatal(err)
		}
	}
	n := 0
	// add puts a person in a department from their joining day; the dates are days from today.
	add := func(tenant, prefix, department, branch, designation, status string, joinedIn int, exitIn any) {
		t.Helper()
		n++
		e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date)
			  VALUES ($1, $2 || '-' || lpad(($3::int)::text, 6, '0'), 'Person', 'P', current_date + $4::int, $5, current_date + $6::int) RETURNING id, joining_date)
			INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
			SELECT $1, x.id, x.joining_date, $7, $8, $9 FROM x`, tenant, prefix, 900+n, joinedIn, status, exitIn, branch, department, designation)
	}
	add(apitest.TenantA, "ATS", engineering, headOffice, desig, "active", -400, nil)
	add(apitest.TenantA, "ATS", engineering, headOffice, desig, "probation", -30, nil)
	add(apitest.TenantA, "ATS", engineering, headOffice, desig, "on_notice", -400, 20) // leaving, still employed
	add(apitest.TenantA, "ATS", engineering, headOffice, desig, "exited", -400, -10)   // left
	add(apitest.TenantA, "ATS", engineering, headOffice, desig, "onboarding", 15, nil) // not joined yet
	add(apitest.TenantA, "ATS", engineering, headOffice, desig, "onboarding", -2, nil) // joining not confirmed yet
	add(apitest.TenantA, "ATS", sales, headOffice, desig, "active", -400, nil)
	add(apitest.TenantB, "TBX", "00000000-0000-7000-8000-0000000000b3", "00000000-0000-7000-8000-0000000000b2", "00000000-0000-7000-8000-0000000000b4", "active", -400, nil)
	add(apitest.TenantB, "TBX", "00000000-0000-7000-8000-0000000000b3", "00000000-0000-7000-8000-0000000000b2", "00000000-0000-7000-8000-0000000000b4", "active", -400, nil)

	list := func(s apitest.Session) map[string]countedDept {
		t.Helper()
		m := map[string]countedDept{}
		for _, d := range apitest.JSON[struct{ Data []countedDept }](t, e.Do(http.MethodGet, "/api/v1/departments", s, nil), 200).Data {
			m[d.ID] = d
		}
		return m
	}
	// Structure and the directory: the counts, a department with nobody at zero, and only this
	// company's departments and people.
	both := e.User(apitest.TenantA, "both@tenant-a.example", "Both")
	e.Grant(both, "organization.structure.view", "employees.directory.view")
	s := e.SignIn("both@tenant-a.example")
	got := list(s)
	if len(got) != 3 {
		t.Fatalf("departments: %+v", got)
	}
	for id, want := range map[string]int{engineering: 3, sales: 1, empty: 0} {
		if d := got[id]; d.Headcount == nil || *d.Headcount != want {
			t.Fatalf("%s: headcount %v, want %d", d.Name, d.Headcount, want)
		}
	}
	// Each is no more than the directory lists for the department (which also lists the leaver
	// and the joiner awaiting confirmation; the future joiner's position has not started), and
	// the same where nobody has left or is still to join.
	directory := func(department string) int {
		t.Helper()
		return *apitest.JSON[struct{ Total *int }](t, e.Do(http.MethodGet, "/api/v1/employees?departmentId="+department, s, nil), 200).Total
	}
	if n := directory(sales); n != 1 {
		t.Fatalf("directory lists %d in Sales", n)
	}
	if n := directory(engineering); n != 5 {
		t.Fatalf("directory lists %d in Engineering", n)
	}

	// Structure alone: the same departments, no headcount (the directory is not theirs to read).
	only := e.User(apitest.TenantA, "structure@tenant-a.example", "Structure only")
	e.Grant(only, "organization.structure.view")
	bare := list(e.SignIn("structure@tenant-a.example"))
	if len(bare) != 3 {
		t.Fatalf("departments without the directory: %+v", bare)
	}
	for _, d := range bare {
		if d.Headcount != nil {
			t.Fatalf("%s: headcount %d shown without employees.directory.view", d.Name, *d.Headcount)
		}
	}
	// Company B's reader counts company B's people only.
	b := e.User(apitest.TenantB, "both@tenant-b.example", "Both B")
	e.Grant(b, "organization.structure.view", "employees.directory.view")
	inB := list(e.SignIn("both@tenant-b.example"))
	if d := inB["00000000-0000-7000-8000-0000000000b3"]; len(inB) != 1 || d.Headcount == nil || *d.Headcount != 2 {
		t.Fatalf("company B: %+v", inB)
	}
}
