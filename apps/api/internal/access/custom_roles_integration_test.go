//go:build integration

package access_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type customRole struct {
	ID              string
	Key             string
	Name            string
	Description     *string
	IsSystem        bool
	Status          string
	RequiresTwoStep bool
	TwoStepSetting  bool
	Version         int64
	Permissions     []struct{ Code string }
}

// TestCustomRoles: D-02b (Z-12, KL-78). An organization administrator creates a role from an
// existing one; a base with a sensitive permission waits for a second administrator; the role is
// renamed, given two-step, and retired once no one holds it. The default roles keep their names,
// and a role with a sensitive permission always requires two-step.
func TestCustomRoles(t *testing.T) {
	e := apitest.New(t)
	asha := admin(e)
	dev := e.User(apitest.TenantA, "dev@tenant-a.example", "Dev D")
	e.GrantRoleKey(dev, "employee")
	e.GrantRoleKey(dev, "org_admin")
	d := e.SignIn("dev@tenant-a.example")
	e.VerifySessions(dev)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	c := e.SignIn("chitra@tenant-a.example")

	pm := roleByKey(t, e, asha, "project_manager")
	hr := roleByKey(t, e, asha, "hr")
	create := func(s apitest.Session, body map[string]any) *http.Response {
		return e.Do(http.MethodPost, "/api/v1/roles", s, body).Result()
	}
	type created struct {
		Role             customRole
		PendingRequestId *string
	}

	// Only an administrator in effect.
	if code := create(c, map[string]any{"name": "Branch HR", "requiresTwoStep": false}).StatusCode; code != 403 {
		t.Fatalf("an employee creating a role: %d", code)
	}
	if code := create(asha, map[string]any{"name": "  ", "requiresTwoStep": false}).StatusCode; code != 422 {
		t.Fatalf("a blank name: %d", code)
	}

	// From a role with no sensitive permission: applies at once.
	got := apitest.JSON[created](t, e.Do(http.MethodPost, "/api/v1/roles", asha,
		map[string]any{"name": "Delivery lead", "description": "Leads client delivery", "baseRoleId": pm.ID, "requiresTwoStep": false}), 201)
	r := got.Role
	if got.PendingRequestId != nil || r.IsSystem || r.Status != "active" || r.Description == nil || *r.Description != "Leads client delivery" || len(r.Permissions) != len(pm.Permissions) {
		t.Fatalf("created from Project manager: %+v", got)
	}
	if code := create(asha, map[string]any{"name": "delivery LEAD", "requiresTwoStep": false}).StatusCode; code != 409 {
		t.Fatalf("a name taken: %d", code)
	}

	// From HR (sensitive): created empty, its permissions waiting for a second administrator.
	sens := apitest.JSON[created](t, e.Do(http.MethodPost, "/api/v1/roles", asha,
		map[string]any{"name": "Branch HR", "baseRoleId": hr.ID, "requiresTwoStep": false}), 201)
	if sens.PendingRequestId == nil || len(sens.Role.Permissions) != 0 {
		t.Fatalf("created from HR: %+v", sens)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-change-requests/"+*sens.PendingRequestId+"/approve", d, map[string]any{"roleVersion": sens.Role.Version}), 204, "the second administrator approves")
	after := roleByKey(t, e, asha, sens.Role.Key)
	if len(after.Permissions) != len(hr.Permissions) {
		t.Fatalf("approved: %d codes, want %d", len(after.Permissions), len(hr.Permissions))
	}
	list0 := apitest.JSON[struct{ Data []customRole }](t, e.Do(http.MethodGet, "/api/v1/roles", asha, nil), 200).Data
	if k := slices.IndexFunc(list0, func(x customRole) bool { return x.ID == sens.Role.ID }); k < 0 || !list0[k].RequiresTwoStep || list0[k].TwoStepSetting {
		t.Fatal("a custom role with a sensitive permission requires two-step, by the rule and not its setting")
	}

	// Details: rename and two-step; two-step stays on with a sensitive permission; defaults keep names.
	up := apitest.JSON[customRole](t, e.Do(http.MethodPut, "/api/v1/roles/"+r.ID, asha,
		map[string]any{"name": "Delivery lead, Chennai", "description": nil, "requiresTwoStep": true}), 200)
	if up.Name != "Delivery lead, Chennai" || up.Description != nil || !up.RequiresTwoStep || !up.TwoStepSetting {
		t.Fatalf("updated: %+v", up)
	}
	if code := e.Do(http.MethodPut, "/api/v1/roles/"+sens.Role.ID, asha, map[string]any{"name": "Branch HR", "description": nil, "requiresTwoStep": false}).Code; code != 409 {
		t.Fatalf("two-step off with a sensitive permission: %d", code)
	}
	emp := roleByKey(t, e, asha, "employee")
	if code := e.Do(http.MethodPut, "/api/v1/roles/"+emp.ID, asha, map[string]any{"name": "Staff", "description": nil, "requiresTwoStep": false}).Code; code != 409 {
		t.Fatalf("renaming a default role: %d", code)
	}
	if code := e.Do(http.MethodPut, "/api/v1/roles/"+r.ID, c, map[string]any{"name": "X", "description": nil, "requiresTwoStep": true}).Code; code != 403 {
		t.Fatalf("an employee changing a role: %d", code)
	}

	// Retire: not while someone holds it; then kept as retired, once.
	e.GrantRoleKey(chitra, r.Key)
	if code := e.Do(http.MethodPost, "/api/v1/roles/"+r.ID+"/retire", asha, nil).Code; code != 409 {
		t.Fatalf("retiring a held role: %d", code)
	}
	e.Exec(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2`, chitra, r.ID)
	if got := apitest.JSON[customRole](t, e.Do(http.MethodPost, "/api/v1/roles/"+r.ID+"/retire", asha, nil), 200); got.Status != "retired" {
		t.Fatalf("retired: %+v", got)
	}
	if code := e.Do(http.MethodPost, "/api/v1/roles/"+r.ID+"/retire", asha, nil).Code; code != 409 {
		t.Fatalf("retiring twice: %d", code)
	}
	if code := e.Do(http.MethodPost, "/api/v1/roles/"+emp.ID+"/retire", asha, nil).Code; code != 409 {
		t.Fatalf("retiring a default role: %d", code)
	}

	// The list: the retired role stays; Finance viewer keeps its approved setting (D-02).
	list := apitest.JSON[struct{ Data []customRole }](t, e.Do(http.MethodGet, "/api/v1/roles", asha, nil), 200).Data
	i := slices.IndexFunc(list, func(x customRole) bool { return x.ID == r.ID })
	f := slices.IndexFunc(list, func(x customRole) bool { return x.Key == "finance_viewer" })
	if i < 0 || list[i].Status != "retired" || f < 0 || list[f].RequiresTwoStep || list[f].TwoStepSetting {
		t.Fatalf("the list: retired %d, finance viewer %+v", i, list[f])
	}
}
