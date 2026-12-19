//go:build integration

package serve_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// The demo guide's Users & roles steps work on the demo data (IMP-216 to IMP-220): Asha sees who
// is signed in, sees holder counts, and edits Project manager within what she may assign; a
// sensitive code is beyond her assignment rights and is refused as such.
func TestDemoAccessSteps(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	a := e.SignIn("asha@tenant-a.example")

	live := apitest.JSON[struct{ Total int }](t, e.Do(http.MethodGet, "/api/v1/live-sessions", a, nil), 200)
	if live.Total < 1 {
		t.Fatalf("signed in now: %d", live.Total)
	}
	type role struct {
		ID, Key     string
		Version     int64
		Holders     int
		MayAssign   []string
		Permissions []struct{ Code string }
	}
	var pm role
	for _, r := range apitest.JSON[struct{ Data []role }](t, e.Do(http.MethodGet, "/api/v1/roles", a, nil), 200).Data {
		if r.Key == "employee" {
			want := e.Count(`SELECT count(DISTINCT ur.user_id) FROM user_roles ur JOIN users u ON u.id = ur.user_id
				WHERE ur.role_id = $1 AND u.status <> 'disabled'`, r.ID)
			if r.Holders != want || want == 0 {
				t.Fatalf("employee holders %d, want %d", r.Holders, want)
			}
		}
		if r.Key == "project_manager" {
			pm = r
		}
	}
	set := []map[string]string{}
	for _, p := range pm.Permissions {
		if p.Code != "holidays.view" {
			set = append(set, map[string]string{"code": p.Code, "kind": "use"})
		}
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/roles/"+pm.ID+"/permissions", a, map[string]any{"version": pm.Version, "permissions": set}), 200, "Asha removes holidays.view from Project manager")
	set = append(set, map[string]string{"code": "employees.records.view", "kind": "use"})
	// The demo guide's step: a sensitive code Asha may not assign is refused, not filed as a request.
	if body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/roles/"+pm.ID+"/permissions", a, map[string]any{"version": pm.Version + 1, "permissions": set}), 403, "sensitive code"); !strings.Contains(body, "delegation_missing_may_assign") {
		t.Fatal(body)
	}
}
