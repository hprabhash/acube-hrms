//go:build integration

package access_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-77 (UX-B-034; design 04-04 "People with this role"): the holders of a role, by name, each with the
// grant's branches, two-step and latest sign-in; only holders within the caller's users.view scope are
// listed and the rest are counted; another company's holders and roles never appear; it needs
// access.roles.view and users.view.
func TestListRoleHolders(t *testing.T) {
	e := apitest.New(t)
	adm := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	e.SignIn("chitra@tenant-a.example")
	never := e.User(apitest.TenantA, "never@tenant-a.example", "Never N")
	e.GrantRoleKey(never, "employee")
	in := e.User(apitest.TenantA, "in@tenant-a.example", "In branch")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date)
	        VALUES ($1, $2, 'ATS-000077', 'In', 'Branch', '2026-01-01') RETURNING id)
	        INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        SELECT $1, id, '2026-01-01', $3, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4' FROM x`,
		apitest.TenantA, in, branchA2)
	e.GrantRoleKey(in, "employee", branchA2)
	e.SignIn("in@tenant-a.example")
	other := e.User(apitest.TenantB, "other@tenant-b.example", "Other B")
	e.GrantRoleKey(other, "employee")
	e.SignIn("other@tenant-b.example")
	employee := roleID(e, apitest.TenantA, "employee")

	type holder struct {
		UserRoleID string `json:"userRoleId"`
		User       struct {
			ID             string `json:"id"`
			DisplayName    string `json:"displayName"`
			Email          string `json:"email"`
			TwoStepEnabled bool   `json:"twoStepEnabled"`
		} `json:"user"`
		AllBranches  bool     `json:"allBranches"`
		BranchIDs    []string `json:"branchIds"`
		LastSignInAt *string  `json:"lastSignInAt"`
	}
	type page struct {
		Data   []holder `json:"data"`
		Others int      `json:"others"`
	}
	all := e.Count(`SELECT count(*) FROM user_roles WHERE tenant_id = $1 AND role_id = $2`, apitest.TenantA, employee)
	got := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/roles/"+employee+"/holders", adm, nil), 200)
	names := []string{}
	by := map[string]holder{}
	for _, h := range got.Data {
		names = append(names, h.User.DisplayName)
		by[h.User.DisplayName] = h
	}
	if len(got.Data) != all || got.Others != 0 || !slices.IsSorted(names) || slices.Contains(names, "Other B") {
		t.Fatalf("holders %v others %d, want %d of this company by name", names, got.Others, all)
	}
	if c := by["Chitra C"]; c.LastSignInAt == nil || !c.AllBranches || len(c.BranchIDs) != 0 || c.User.Email != "chitra@tenant-a.example" || c.UserRoleID == "" {
		t.Fatalf("Chitra %+v", c)
	}
	if n := by["Never N"]; n.User.ID != never || n.LastSignInAt != nil {
		t.Fatalf("someone who never signed in %+v", n)
	}
	if b := by["In branch"]; b.AllBranches || !slices.Equal(b.BranchIDs, []string{branchA2}) || b.LastSignInAt == nil {
		t.Fatalf("a branch grant %+v", b)
	}

	// A branch-limited user viewer sees only the people of their branch and a count of the rest.
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer V")
	e.Grant(viewer, "access.roles.view")
	e.GrantIn(viewer, []string{branchA2}, "users.view")
	scoped := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/roles/"+employee+"/holders", e.SignIn("viewer@tenant-a.example"), nil), 200)
	if len(scoped.Data) != 1 || scoped.Data[0].User.DisplayName != "In branch" || scoped.Others != all-1 {
		t.Fatalf("branch viewer saw %+v", scoped)
	}

	// Refusals: without users.view; without access.roles.view; another company's role; no such role.
	rolesOnly := e.User(apitest.TenantA, "roles@tenant-a.example", "Roles R")
	e.Grant(rolesOnly, "access.roles.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles/"+employee+"/holders", e.SignIn("roles@tenant-a.example"), nil), 403, "without users.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles/"+employee+"/holders", e.SignIn("chitra@tenant-a.example"), nil), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles/"+roleID(e, apitest.TenantB, "employee")+"/holders", adm, nil), 404, "another company's role")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles/00000000-0000-7000-8000-00000000ffff/holders", adm, nil), 404, "no such role")
}
