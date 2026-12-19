//go:build integration

package access_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type pair struct {
	Code string `json:"code"`
	Kind string `json:"kind"`
}

type roleView struct {
	ID          string
	Key         string
	Version     int64
	Permissions []struct{ Code string }
	MayAssign   []string
	Holders     int64
}

type changeRequest struct {
	ID             string
	Role           struct{ ID, Name string }
	BaseVersion    int64
	VersionNow     int64
	Added          []pair
	Removed        []pair
	Triggers       []string
	Status         string
	DecisionReason *string
	MayDecide      bool
	MayCancel      bool
	ViewerRole     string
	HoldersNow     *int64
}

func roleByKey(t *testing.T, e *apitest.Env, s apitest.Session, key string) roleView {
	t.Helper()
	for _, r := range apitest.JSON[struct{ Data []roleView }](t, e.Do(http.MethodGet, "/api/v1/roles", s, nil), 200).Data {
		if r.Key == key {
			return r
		}
	}
	t.Fatalf("no role %s", key)
	return roleView{}
}

func pairsOf(r roleView) []pair {
	out := []pair{}
	for _, p := range r.Permissions {
		out = append(out, pair{p.Code, "use"})
	}
	for _, c := range r.MayAssign {
		out = append(out, pair{c, "may_assign"})
	}
	return out
}

func useCodes(r roleView) []string {
	out := []string{}
	for _, p := range r.Permissions {
		out = append(out, p.Code)
	}
	return out
}

// TestRolePermissionChanges: IMP-218 (KL-75; RBAC-003; v16 11.12). A change that gives no new
// sensitive right applies at once, bound to the version shown; one that adds use of a sensitive code
// becomes a request that a second administrator approves or rejects, and the requester may cancel.
func TestRolePermissionChanges(t *testing.T) {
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
	put := func(s apitest.Session, r roleView, version int64, set []pair) int {
		return e.Do(http.MethodPut, "/api/v1/roles/"+r.ID+"/permissions", s, map[string]any{"version": version, "permissions": set}).Code
	}
	without := func(set []pair, code string) []pair {
		return slices.DeleteFunc(slices.Clone(set), func(p pair) bool { return p.Code == code })
	}

	// Removing a code applies at once and raises the version.
	got := apitest.JSON[roleView](t, e.Do(http.MethodPut, "/api/v1/roles/"+pm.ID+"/permissions", asha,
		map[string]any{"version": pm.Version, "permissions": without(pairsOf(pm), "holidays.view")}), 200)
	if got.Version != pm.Version+1 || slices.Contains(useCodes(got), "holidays.view") {
		t.Fatalf("after removing: %+v", got)
	}
	// The old version is stale; the same set is no change; an unknown code is invalid.
	if code := put(asha, pm, pm.Version, pairsOf(pm)); code != 412 {
		t.Fatalf("stale version: %d", code)
	}
	if code := put(asha, got, got.Version, pairsOf(got)); code != 409 {
		t.Fatalf("no change: %d", code)
	}
	if code := put(asha, got, got.Version, append(pairsOf(got), pair{"nope.code", "use"})); code != 422 {
		t.Fatalf("unknown code: %d", code)
	}
	// Adding a non-sensitive code back applies at once.
	got = apitest.JSON[roleView](t, e.Do(http.MethodPut, "/api/v1/roles/"+pm.ID+"/permissions", asha,
		map[string]any{"version": got.Version, "permissions": append(pairsOf(got), pair{"holidays.view", "use"})}), 200)
	if !slices.Contains(useCodes(got), "holidays.view") {
		t.Fatalf("after adding back: %+v", got)
	}

	// Use of a sensitive code is a request (Trigger C).
	ask := func(code string) string {
		t.Helper()
		now := roleByKey(t, e, asha, "project_manager")
		p := apitest.JSON[struct{ RequestID string }](t, e.Do(http.MethodPut, "/api/v1/roles/"+pm.ID+"/permissions", asha,
			map[string]any{"version": now.Version, "permissions": append(pairsOf(now), pair{code, "use"})}), 202)
		return p.RequestID
	}
	records := ask("employees.records.view")
	list := func(s apitest.Session, status string) []changeRequest {
		path := "/api/v1/role-change-requests"
		if status != "" {
			path += "?status=" + status
		}
		return apitest.JSON[struct{ Data []changeRequest }](t, e.Do(http.MethodGet, path, s, nil), 200).Data
	}
	mine := list(asha, "")
	if len(mine) != 1 || mine[0].ID != records || mine[0].Role.Name == "" || mine[0].ViewerRole != "requester" || !mine[0].MayCancel || mine[0].MayDecide ||
		len(mine[0].Added) != 1 || mine[0].Added[0] != (pair{"employees.records.view", "use"}) || len(mine[0].Removed) != 0 ||
		!slices.Contains(mine[0].Triggers, "C") || mine[0].BaseVersion != mine[0].VersionNow {
		t.Fatalf("requester's view %+v", mine)
	}
	theirs := list(d, "pending")
	if len(theirs) != 1 || !theirs[0].MayDecide || theirs[0].ViewerRole != "other" {
		t.Fatalf("second administrator's view %+v", theirs)
	}
	// Z-08 (D-07 (3)): the approver sees how many people hold the role now, counted at reading:
	// a holder added while the request waits is counted.
	before := roleByKey(t, e, asha, "project_manager").Holders
	e.GrantRoleKey(chitra, "project_manager")
	if h := list(d, "pending")[0].HoldersNow; h == nil || *h != before+1 || *h != roleByKey(t, e, asha, "project_manager").Holders {
		t.Fatalf("holders now %v, before %d", h, before)
	}
	if slices.Contains(useCodes(roleByKey(t, e, asha, "project_manager")), "employees.records.view") {
		t.Fatal("a pending request changed the role")
	}
	approve := func(s apitest.Session, id string, version int64) int {
		return e.Do(http.MethodPost, "/api/v1/role-change-requests/"+id+"/approve", s, map[string]any{"roleVersion": version}).Code
	}
	if code := approve(asha, records, mine[0].BaseVersion); code != 403 {
		t.Fatalf("requester approving: %d", code)
	}
	if code := approve(d, records, mine[0].BaseVersion+1); code != 412 {
		t.Fatalf("stale approval: %d", code)
	}
	if code := approve(d, records, mine[0].BaseVersion); code != 204 {
		t.Fatalf("approve: %d", code)
	}
	if !slices.Contains(useCodes(roleByKey(t, e, asha, "project_manager")), "employees.records.view") {
		t.Fatal("approval did not change the role")
	}

	// Rejected with a reason.
	salary := ask("payroll.salary.view")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-change-requests/"+salary+"/reject", d, map[string]any{"reason": "Keep salaries with payroll."}), 204, "reject")
	for _, r := range list(asha, "all") {
		if r.ID == salary && (r.Status != "rejected" || r.DecisionReason == nil || *r.DecisionReason != "Keep salaries with payroll.") {
			t.Fatalf("rejected request %+v", r)
		}
	}
	// Cancelled by the requester only.
	exits := ask("exits.manage")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-change-requests/"+exits+"/cancel", d, nil), 404, "cancel by another administrator")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-change-requests/"+exits+"/cancel", asha, nil), 204, "cancel by the requester")

	// A holder may not change their own role (recorded refusal); without access.roles.assign: 403.
	oa := roleByKey(t, e, asha, "org_admin")
	if p := apitest.JSON[problem](t, e.Do(http.MethodPut, "/api/v1/roles/"+oa.ID+"/permissions", asha,
		map[string]any{"version": oa.Version, "permissions": without(pairsOf(oa), "holidays.view")}), 403); p.Code != "delegation_self" {
		t.Fatalf("editing own role: %s", p.Code)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/role-change-requests", c, nil), 403, "list without access.roles.assign")
	if code := put(c, got, got.Version, pairsOf(got)); code != 403 {
		t.Fatalf("change without access.roles.assign: %d", code)
	}
}
