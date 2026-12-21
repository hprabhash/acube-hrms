//go:build integration

package privacy_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-42b (KL-174): the requests list carries the latest 1,000 former employees; HR finds anyone older
// by employee code or name on the server, at most 50, in their own company only, with the same
// all-branch permission. Fictional data only.
func TestFormerEmployeesAreFoundBeyondTheList(t *testing.T) {
	e, one, _, _ := setup(t)
	type people struct {
		Data []struct{ Id, EmployeeCode, Name string }
	}
	byName := apitest.JSON[people](t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=lAt", one, nil), 200)
	if len(byName.Data) != 1 || byName.Data[0].Id != lataEmployee || byName.Data[0].Name != "Lata L" {
		t.Fatalf("by name: %+v", byName)
	}
	if byCode := apitest.JSON[people](t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=000185", one, nil), 200); len(byCode.Data) != 1 {
		t.Fatalf("by code: %+v", byCode)
	}
	if wild := apitest.JSON[people](t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=%25%25", one, nil), 200); len(wild.Data) != 0 {
		t.Fatalf("a wildcard matched: %+v", wild)
	}
	if inPost := apitest.JSON[people](t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=Asha", one, nil), 200); len(inPost.Data) != 0 {
		t.Fatalf("an employee in post: %+v", inPost)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=l", one, nil), 422, "one character")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees", one, nil), 422, "no query")

	b := e.User(apitest.TenantB, "search.b@tenant-b.example", "Bala HR")
	e.Grant(b, "employees.erasure.manage")
	if other := apitest.JSON[people](t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=Lata", e.SignIn("search.b@tenant-b.example"), nil), 200); len(other.Data) != 0 {
		t.Fatalf("company B finds: %+v", other)
	}
	branch := e.User(apitest.TenantA, "search.branch@tenant-a.example", "Bindu Branch")
	e.GrantIn(branch, []string{"00000000-0000-7000-8000-0000000000a2"}, "employees.erasure.manage")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=Lata", e.SignIn("search.branch@tenant-a.example"), nil), 403, "one branch")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/erasure/former-employees?q=Lata", e.SignIn("asha@tenant-a.example"), nil), 403, "an employee")
}
