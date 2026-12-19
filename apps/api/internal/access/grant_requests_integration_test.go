//go:build integration

package access_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type grantRequest struct {
	ID             string
	Role           struct{ ID, Name string }
	RoleVersion    int64
	RoleVersionNow int64
	Target         struct{ UserID, DisplayName, Email string }
	RequestedBy    struct{ UserID, DisplayName string }
	AllBranches    bool
	Branches       []struct{ ID, Name string }
	Triggers       []string
	Status         string
	DecidedBy      *struct{ UserID, DisplayName string }
	DecisionReason *string
	MayDecide      bool
	MayCancel      bool
	ViewerRole     string
	// Z-08: the cause of an invalidated request.
	InvalidationCause *string
}

func requests(t *testing.T, e *apitest.Env, s apitest.Session, status string) []grantRequest {
	t.Helper()
	path := "/api/v1/role-grant-requests"
	if status != "" {
		path += "?status=" + status
	}
	return apitest.JSON[struct{ Data []grantRequest }](t, e.Do(http.MethodGet, path, s, nil), 200).Data
}

// TestRoleGrantRequests: IMP-198 (KL-75; design 04-04; v16 11.7). A gated grant becomes a request;
// a second, all-branch administrator signed in with two-step approves or rejects it; the requester
// may cancel it; the person concerned and the requester may not decide.
func TestRoleGrantRequests(t *testing.T) {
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
	ask := func(role string) string {
		t.Helper()
		p := apitest.JSON[struct{ RequestID string }](t, e.Do(http.MethodPost, "/api/v1/users/"+chitra+"/roles", asha,
			map[string]any{"roleId": roleID(e, apitest.TenantA, role), "allBranches": true}), 202)
		return p.RequestID
	}
	hr := ask("hr")

	// The requester sees it, may cancel, may not decide.
	mine := requests(t, e, asha, "")
	if len(mine) != 1 || mine[0].ID != hr || mine[0].ViewerRole != "requester" || !mine[0].MayCancel || mine[0].MayDecide ||
		mine[0].Role.Name != "HR" || mine[0].Target.Email != "chitra@tenant-a.example" || mine[0].RequestedBy.DisplayName != "Asha A" ||
		!mine[0].AllBranches || len(mine[0].Triggers) == 0 || mine[0].RoleVersion != mine[0].RoleVersionNow || mine[0].Status != "pending" {
		t.Fatalf("requester's view %+v", mine)
	}
	// The second administrator may decide.
	theirs := requests(t, e, d, "pending")
	if len(theirs) != 1 || !theirs[0].MayDecide || theirs[0].MayCancel || theirs[0].ViewerRole != "other" {
		t.Fatalf("second administrator's view %+v", theirs)
	}
	// Without access.roles.assign: 403. A wrong status: 422.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/role-grant-requests", c, nil), 403, "list without access.roles.assign")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/role-grant-requests?status=approved", asha, nil), 422, "unknown status")

	approve := func(s apitest.Session, id string, version int64) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/role-grant-requests/"+id+"/approve", s, map[string]any{"roleVersion": version})
	}
	// The requester may not approve: a recorded refusal.
	refusedBefore := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'user.action_refused'`)
	if p := apitest.JSON[problem](t, approve(asha, hr, mine[0].RoleVersion), 403); p.Code != "approver_ineligible" {
		t.Fatalf("requester approving: %s", p.Code)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'user.action_refused'`) != refusedBefore+1 {
		t.Fatal("the refusal was not recorded")
	}
	// A version other than the request's: 412, nothing changes.
	apitest.Status(t, approve(d, hr, mine[0].RoleVersion+1), 412, "stale role version")
	// Approved: Chitra holds HR; the request leaves the pending list; a second approval is 409.
	apitest.Status(t, approve(d, hr, mine[0].RoleVersion), 204, "approve")
	if e.Count(`SELECT count(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1 AND r.key = 'hr'`, chitra) != 1 {
		t.Fatal("approval did not grant the role")
	}
	if len(requests(t, e, d, "")) != 0 {
		t.Fatal("an approved request is still pending")
	}
	all := requests(t, e, d, "all")
	if len(all) != 1 || all[0].Status != "approved" || all[0].DecidedBy == nil || all[0].DecidedBy.DisplayName != "Dev D" || all[0].MayDecide {
		t.Fatalf("approved request %+v", all)
	}
	if p := apitest.JSON[problem](t, approve(d, hr, mine[0].RoleVersion), 409); p.Code != "already_decided" {
		t.Fatalf("approved twice: %s", p.Code)
	}

	// Rejected with a reason; an empty reason is 422.
	pay := ask("payroll")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-grant-requests/"+pay+"/reject", d, map[string]any{"reason": ""}), 422, "empty reason")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-grant-requests/"+pay+"/reject", d, map[string]any{"reason": "Payroll access isn't needed"}), 204, "reject")
	for _, r := range requests(t, e, asha, "all") {
		if r.ID == pay && (r.Status != "rejected" || r.DecisionReason == nil || *r.DecisionReason != "Payroll access isn't needed") {
			t.Fatalf("rejected request %+v", r)
		}
	}

	// Cancelled by the requester only; anyone else gets 404.
	fin := ask("finance_viewer")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-grant-requests/"+fin+"/cancel", d, nil), 404, "cancel by another administrator")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-grant-requests/"+fin+"/cancel", asha, nil), 204, "cancel by the requester")
	if e.Count(`SELECT count(*) FROM role_grant_requests WHERE id = $1 AND status = 'cancelled'`, fin) != 1 {
		t.Fatal("not cancelled")
	}

	// The role changed after the request: the change invalidates it (v16 11.12 E), and approval is 409.
	it := ask("payroll")
	var v int64
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT role_version FROM role_grant_requests WHERE id = $1`, it).Scan(&v); err != nil {
		t.Fatal(err)
	}
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES ($1, $2, 'projects.master.view', 'use')`,
		apitest.TenantA, roleID(e, apitest.TenantA, "payroll"))
	if p := apitest.JSON[problem](t, approve(d, it, v), 409); p.Code != "request_invalidated" {
		t.Fatalf("approval after a role change: %s", p.Code)
	}
	if e.Count(`SELECT count(*) FROM role_grant_requests WHERE id = $1 AND status = 'invalidated' AND invalidation_cause = 'role_changed'`, it) != 1 {
		t.Fatal("not invalidated by the role change")
	}

	// Z-08 (D-07 (8)): the person's sign-in email changed after the request. Approval invalidates
	// it with cause account_changed (409 invalidated), grants nothing, and tells the requester.
	ac := ask("payroll")
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT role_version FROM role_grant_requests WHERE id = $1`, ac).Scan(&v); err != nil {
		t.Fatal(err)
	}
	e.Exec(`UPDATE users SET email = 'chitra.new@tenant-a.example' WHERE id = $1`, chitra)
	told := e.Count(`SELECT count(*) FROM notifications WHERE recipient_user_id = $1 AND notification_type = 'security.approval_decided'`, apitest.UserA1)
	if p := apitest.JSON[problem](t, approve(d, ac, v), 409); p.Code != "invalidated" {
		t.Fatalf("approval after an account change: %s", p.Code)
	}
	if e.Count(`SELECT count(*) FROM role_grant_requests WHERE id = $1 AND status = 'invalidated' AND invalidation_cause = 'account_changed'`, ac) != 1 ||
		e.Count(`SELECT count(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1 AND r.key = 'payroll'`, chitra) != 0 {
		t.Fatal("not invalidated by the account change, or granted")
	}
	if e.Count(`SELECT count(*) FROM notifications WHERE recipient_user_id = $1 AND notification_type = 'security.approval_decided'`, apitest.UserA1) != told+1 {
		t.Fatal("the requester was not told")
	}
	for _, r := range requests(t, e, asha, "all") {
		if r.ID == ac && (r.Status != "invalidated" || r.InvalidationCause == nil || *r.InvalidationCause != "account_changed") {
			t.Fatalf("invalidated request %+v", r)
		}
	}

	// Another company sees none of these and cannot decide them.
	e.GrantRoleKey(apitest.UserB1, "employee")
	e.GrantRoleKey(apitest.UserB1, "org_admin")
	b := e.SignIn("bala@tenant-b.example")
	e.VerifySessions(apitest.UserB1)
	if got := requests(t, e, b, "all"); len(got) != 0 {
		t.Fatalf("tenant B lists tenant A's requests: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/role-grant-requests/"+it+"/reject", b, map[string]any{"reason": "x"}), 404, "foreign request")
}
