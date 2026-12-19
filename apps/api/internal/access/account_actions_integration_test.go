//go:build integration

package access_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type actionRequest struct {
	ID             string
	Action         string
	Target         struct{ UserID, DisplayName, Email string }
	RequestedBy    struct{ UserID, DisplayName string }
	Status         string
	DecidedBy      *struct{ UserID, DisplayName string }
	DecisionReason *string
	TargetState    string
	MayDecide      bool
	MayCancel      bool
	ViewerRole     string
}

func actionRequests(t *testing.T, e *apitest.Env, s apitest.Session, status string) []actionRequest {
	t.Helper()
	path := "/api/v1/account-action-requests"
	if status != "" {
		path += "?status=" + status
	}
	return apitest.JSON[struct{ Data []actionRequest }](t, e.Do(http.MethodGet, path, s, nil), 200).Data
}

// TestAccountActionRequests: IMP-217 (KL-75; design 04-04; v16 11.13). Re-enabling a protected
// account becomes a reactivate request; a second, all-branch administrator signed in with two-step
// approves it against the target state shown, or rejects it; the requester may cancel it.
func TestAccountActionRequests(t *testing.T) {
	e := apitest.New(t)
	asha := admin(e)
	dev := e.User(apitest.TenantA, "dev@tenant-a.example", "Dev D")
	e.GrantRoleKey(dev, "employee")
	e.GrantRoleKey(dev, "org_admin")
	d := e.SignIn("dev@tenant-a.example")
	e.VerifySessions(dev)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	e.GrantRoleKey(chitra, "hr") // a sensitive role: Chitra is a protected target
	plain := e.User(apitest.TenantA, "plain@tenant-a.example", "Plain P")
	e.GrantRoleKey(plain, "employee")
	p := e.SignIn("plain@tenant-a.example")

	reenable := func(by apitest.Session) string {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/users/"+chitra+"/disable", by, map[string]any{"reason": "suspected_compromise", "note": "Laptop lost."}), 200, "disable")
		r := apitest.JSON[struct{ RequestID string }](t, e.Do(http.MethodPost, "/api/v1/users/"+chitra+"/enable", by, map[string]any{"reason": "returned"}), 202)
		return r.RequestID
	}
	first := reenable(asha)

	mine := actionRequests(t, e, asha, "")
	if len(mine) != 1 || mine[0].ID != first || mine[0].Action != "reactivate" || mine[0].ViewerRole != "requester" || !mine[0].MayCancel ||
		mine[0].MayDecide || mine[0].Target.Email != "chitra@tenant-a.example" || mine[0].RequestedBy.DisplayName != "Asha A" ||
		mine[0].Status != "pending" || mine[0].TargetState == "" {
		t.Fatalf("requester's view %+v", mine)
	}
	theirs := actionRequests(t, e, d, "pending")
	if len(theirs) != 1 || !theirs[0].MayDecide || theirs[0].MayCancel || theirs[0].ViewerRole != "other" {
		t.Fatalf("second administrator's view %+v", theirs)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/account-action-requests", p, nil), 403, "list without users.manage")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/account-action-requests?status=approved", asha, nil), 422, "unknown status")

	approve := func(s apitest.Session, id, state string) int {
		return e.Do(http.MethodPost, "/api/v1/account-action-requests/"+id+"/approve", s, map[string]any{"targetState": state}).Code
	}
	// The requester may not approve (recorded refusal); a stale or malformed state is refused.
	if c := approve(asha, first, mine[0].TargetState); c != 403 {
		t.Fatalf("requester approving: %d", c)
	}
	if c := approve(d, first, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="); c != 412 {
		t.Fatalf("stale state: %d", c)
	}
	if c := approve(d, first, "not base64!"); c != 422 {
		t.Fatalf("malformed state: %d", c)
	}
	if e.Count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'disabled'`, chitra) != 1 {
		t.Fatal("a refused approval changed the account")
	}
	// Approved: Chitra can sign in again; a second approval is 409.
	if c := approve(d, first, theirs[0].TargetState); c != 204 {
		t.Fatalf("approve: %d", c)
	}
	if e.Count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'active'`, chitra) != 1 {
		t.Fatal("approval did not re-enable the account")
	}
	all := actionRequests(t, e, d, "all")
	if len(all) != 1 || all[0].Status != "approved" || all[0].DecidedBy == nil || all[0].DecidedBy.DisplayName != "Dev D" || all[0].MayDecide {
		t.Fatalf("approved request %+v", all)
	}
	if c := approve(d, first, theirs[0].TargetState); c != 409 {
		t.Fatalf("approved twice: %d", c)
	}

	// v16 11.17: the requester of an approved recovery is restricted towards that person.
	if p := apitest.JSON[problem](t, e.Do(http.MethodPost, "/api/v1/users/"+chitra+"/disable", asha, map[string]any{"reason": "other"}), 403); p.Code != "restricted_actor" {
		t.Fatalf("the requester acting again: %s", p.Code)
	}

	// Dev asks next. Rejected with a reason (Asha may still reject); an empty reason is 422.
	second := reenable(d)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/account-action-requests/"+second+"/reject", asha, map[string]any{"reason": ""}), 422, "empty reason")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/account-action-requests/"+second+"/reject", asha, map[string]any{"reason": "Wait for the new laptop."}), 204, "reject")
	for _, r := range actionRequests(t, e, d, "all") {
		if r.ID == second && (r.Status != "rejected" || r.DecisionReason == nil || *r.DecisionReason != "Wait for the new laptop.") {
			t.Fatalf("rejected request %+v", r)
		}
	}

	// Cancelled by the requester only; anyone else gets 404.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/users/"+chitra+"/enable", d, map[string]any{"reason": "returned"}), 202, "ask again")
	third := actionRequests(t, e, d, "")[0].ID
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/account-action-requests/"+third+"/cancel", asha, nil), 404, "cancel by another administrator")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/account-action-requests/"+third+"/cancel", d, nil), 204, "cancel by the requester")
	if len(actionRequests(t, e, d, "")) != 0 {
		t.Fatal("a cancelled request is still pending")
	}
}
