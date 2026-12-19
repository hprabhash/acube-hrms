//go:build integration

package access_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-224 (KL-75; design 04-04 "Sign everyone out"): an all-branch user manager ends every live
// session in the company that they may end, their own last; another company keeps its sessions;
// a holder without all-branch users.manage is refused.
func TestSignEveryoneOut(t *testing.T) {
	e := apitest.New(t)
	adm := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	cs := e.SignIn("chitra@tenant-a.example")
	e.User(apitest.TenantB, "other@tenant-b.example", "Other B")
	bs := e.SignIn("other@tenant-b.example")

	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/live-sessions/sign-out-all", cs, nil), 403, "an employee")

	got := apitest.JSON[struct{ SignedOut, Skipped int }](t, e.Do(http.MethodPost, "/api/v1/live-sessions/sign-out-all", adm, nil), 200)
	if got.SignedOut < 1 {
		t.Fatalf("%+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", cs, nil), 401, "Chitra is signed out")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/live-sessions", adm, nil), 401, "the caller is signed out too")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", bs, nil), 200, "another company keeps its session")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'user.all_sessions_revoked'`, apitest.TenantA); n != 1 {
		t.Fatalf("%d user.all_sessions_revoked", n)
	}
}
