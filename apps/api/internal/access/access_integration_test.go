//go:build integration

package access_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type account struct {
	ID             string  `json:"id"`
	Email          string  `json:"email"`
	DisplayName    string  `json:"displayName"`
	Status         string  `json:"status"`
	DisabledAt     *string `json:"disabledAt"`
	TwoStepEnabled bool    `json:"twoStepEnabled"`
	Employee       *struct {
		EmployeeCode string `json:"employeeCode"`
		DisplayName  string `json:"displayName"`
	} `json:"employee"`
}

type grant struct {
	ID   string `json:"id"`
	Role struct {
		ID, Key, Name string
	} `json:"role"`
	AllBranches bool     `json:"allBranches"`
	BranchIDs   []string `json:"branchIds"`
}

type problem struct {
	Code string `json:"code"`
}

const branchA2 = "00000000-0000-7000-8000-0000000000a2"

// admin gives both fixture companies the default roles and makes Asha A an organisation
// administrator (employee and org_admin, all branches) with a two-step-verified session.
func admin(e *apitest.Env) apitest.Session {
	e.DefaultRoles(apitest.TenantA)
	e.DefaultRoles(apitest.TenantB)
	e.GrantRoleKey(apitest.UserA1, "employee")
	e.GrantRoleKey(apitest.UserA1, "org_admin")
	s := e.SignIn("asha@tenant-a.example")
	e.VerifySessions(apitest.UserA1)
	return s
}

func roleID(e *apitest.Env, tenant, key string) string {
	var id string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT id FROM roles WHERE tenant_id = $1 AND key = $2`, tenant, key).Scan(&id); err != nil {
		e.T.Fatal(err)
	}
	return id
}

func TestPermissionsAndRoles(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)

	type perm struct {
		Code      string
		Sensitive bool
		Scopes    []string
	}
	perms := apitest.JSON[struct{ Data []perm }](t, e.Do(http.MethodGet, "/api/v1/permissions", s, nil), 200).Data
	byCode := map[string]perm{}
	for _, p := range perms {
		byCode[p.Code] = p
	}
	// 42 since announcements.manage (IMP-115), not sensitive; 45 since onboarding (IMP-121), whose manage code is;
	// 49 since the help desk (IMP-117), whose HR and Payroll queue codes are; 52 since exits (IMP-124), whose manage code is;
	// 53 since policies (IMP-176), whose manage code is not; 54 since appraisals (IMP-182), whose manage code is;
	// 55 since data erasure (IMP-185), whose manage code is; 56 since account recovery (D-03, Z-05), whose code is;
	// 60 since the D-08 exports: reports.export (Z-09b1) is not; the payroll file and report exports (Z-09b2, Z-09b3b) are;
	// 61 since the payroll adviser's payroll.statutory.confirm (Z-20, D-10), which is; 62 since the legal
	// adviser's privacy.retention.confirm (Z-42, D-19), which is.
	// 63 since 00176 (Z-32d, D-08): attendance.export; 64 since 00186 (Z-34b, D-23 (4)): timesheets.settings.manage; 65 since 00187 (Z-34c, D-23 (5)): timesheets.export.
	// 72 since 00258 (D-75, D-08): the seven list export codes; the three payroll ones are sensitive.
	// 73 since 00263 (D-81): helpdesk.reports.handle, which is not; 74 since 00268 (D-78 (7)): appraisals.export, which is.
	// 75 since 00272 (D-80 (5)): recruitment.manage, which is not.
	if len(perms) != 75 || byCode["recruitment.manage"].Sensitive || byCode["helpdesk.reports.handle"].Sensitive || !byCode["appraisals.export"].Sensitive || byCode["employees.export"].Sensitive || byCode["assets.requests.export"].Sensitive || !byCode["payroll.declarations.export"].Sensitive || !byCode["payroll.loans.export"].Sensitive || !byCode["payroll.reimbursements.export"].Sensitive || !byCode["privacy.retention.confirm"].Sensitive || !byCode["payroll.statutory.confirm"].Sensitive || byCode["reports.export"].Sensitive || !byCode["payroll.bank_advice.export"].Sensitive || !byCode["payroll.filings.export"].Sensitive || !byCode["payroll.reports.export"].Sensitive || !byCode["users.recovery.manage"].Sensitive || !byCode["employees.erasure.manage"].Sensitive || !byCode["appraisals.manage"].Sensitive || byCode["policies.manage"].Sensitive || !byCode["exits.manage"].Sensitive || byCode["exits.clear.it"].Sensitive || byCode["exits.clear.finance"].Sensitive || !byCode["helpdesk.hr.handle"].Sensitive || !byCode["helpdesk.payroll.handle"].Sensitive || byCode["helpdesk.it.handle"].Sensitive || !byCode["onboarding.manage"].Sensitive || byCode["onboarding.it"].Sensitive || !byCode["employees.bank.view"].Sensitive || !byCode["payroll.salary.view"].Sensitive || !byCode["payroll.runs.approve"].Sensitive || byCode["users.view"].Sensitive || byCode["announcements.manage"].Sensitive {
		t.Fatalf("catalogue: %d codes, bank.view sensitive %v, users.view sensitive %v", len(perms),
			byCode["employees.bank.view"].Sensitive, byCode["users.view"].Sensitive)
	}
	if got := byCode["users.view"].Scopes; !slices.Equal(got, []string{"all", "branch"}) {
		t.Fatalf("users.view scopes %v", got)
	}

	type role struct {
		ID, Key, Name string
		IsSystem      bool
		Version       int64
		Holders       int
		MayAssign     []string
		Permissions   []struct {
			Code, Scope string
			BranchIDs   []string `json:"branchIds"`
		}
	}
	roles := apitest.JSON[struct{ Data []role }](t, e.Do(http.MethodGet, "/api/v1/roles", s, nil), 200).Data
	var org, emp role
	for _, r := range roles {
		switch r.Key {
		case "org_admin":
			org = r
		case "employee":
			emp = r
		}
	}
	if len(roles) != 8 || !org.IsSystem || org.Version < 1 || len(org.MayAssign) != 75 || // 75 since recruitment.manage (00272, D-80 (5)); 74 since helpdesk.reports.handle (00263, D-81) and appraisals.export (00268, D-78 (7)); 72 since the seven list exports (00258, D-75); 65 since timesheets.export (Z-34c, D-23 (5)); 64 since timesheets.settings.manage (Z-34b, D-23 (4)); 63 since attendance.export (Z-32d, D-08); 54 since appraisals.manage (IMP-182), 55 since employees.erasure.manage (IMP-185), 56 since users.recovery.manage (Z-05), 60 since the four D-08 export codes (Z-09b1, Z-09b2, Z-09b3b), 61 since payroll.statutory.confirm (Z-20), 62 since privacy.retention.confirm (Z-42)
		len(emp.MayAssign) != 0 {
		t.Fatalf("roles: %d, org_admin %+v", len(roles), org)
	}
	for _, p := range emp.Permissions {
		if p.Scope != "all" || len(p.BranchIDs) != 0 {
			t.Fatalf("role permission scope %+v", p)
		}
	}
	if roleID(e, apitest.TenantB, "org_admin") == org.ID {
		t.Fatal("tenant B's role listed for tenant A")
	}

	// Holders (KL-78): accounts holding the role that are not disabled, this company only.
	holders := func(key string) int {
		for _, r := range apitest.JSON[struct{ Data []role }](t, e.Do(http.MethodGet, "/api/v1/roles", s, nil), 200).Data {
			if r.Key == key {
				return r.Holders
			}
		}
		t.Fatalf("no role %s", key)
		return 0
	}
	want := e.Count(`SELECT count(*) FROM user_roles ur JOIN users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id
		JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id WHERE r.tenant_id = $1 AND r.key = 'employee' AND u.status <> 'disabled'`, apitest.TenantA)
	if got := holders("employee"); got != want || emp.Holders != want {
		t.Fatalf("employee holders %d, want %d", got, want)
	}

	// Without access.roles.view: 403 for both.
	other := e.User(apitest.TenantA, "nobody@tenant-a.example", "Nobody")
	e.GrantRoleKey(other, "employee")
	if got := holders("employee"); got != want+1 {
		t.Fatalf("employee holders after a grant %d, want %d", got, want+1)
	}
	e.Exec(`UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = $1`, other)
	if got := holders("employee"); got != want {
		t.Fatalf("employee holders after disabling %d, want %d", got, want)
	}
	e.Exec(`UPDATE users SET status = 'active', disabled_at = NULL WHERE id = $1`, other)
	n := e.SignIn("nobody@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles", n, nil), 403, "roles without access.roles.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/permissions", n, nil), 403, "permissions without access.roles.view")
}

func TestListUsers(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.Exec(`INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES ($1, $2, '\x00', now())`, chitra, apitest.TenantA)
	e.Exec(`UPDATE users SET status = 'invited' WHERE id = $1`, e.User(apitest.TenantA, "dev@tenant-a.example", "Dev D"))

	page := apitest.JSON[struct {
		Data []account
		Page struct {
			Limit      int
			NextCursor *string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/users", s, nil), 200)
	names := []string{}
	for _, u := range page.Data {
		names = append(names, u.DisplayName)
		if u.Email == "bala@tenant-b.example" {
			t.Fatal("another company's user listed")
		}
		if u.DisplayName == "Chitra C" && !u.TwoStepEnabled {
			t.Fatal("Chitra's two-step not shown")
		}
		if u.DisplayName == "Asha A" && (u.Employee == nil || u.Employee.EmployeeCode != "ATS-000001") {
			t.Fatalf("Asha's employee: %+v", u.Employee)
		}
	}
	if !slices.Equal(names, []string{"Asha A", "Chitra C", "Dev D"}) || page.Page.Limit != 25 || page.Page.NextCursor != nil {
		t.Fatalf("users %v, page %+v", names, page.Page)
	}

	// Filters and pages.
	invited := apitest.JSON[struct{ Data []account }](t, e.Do(http.MethodGet, "/api/v1/users?status=invited", s, nil), 200).Data
	if len(invited) != 1 || invited[0].DisplayName != "Dev D" {
		t.Fatalf("status filter: %+v", invited)
	}
	found := apitest.JSON[struct{ Data []account }](t, e.Do(http.MethodGet, "/api/v1/users?q=CHITRA%40", s, nil), 200).Data
	if len(found) != 1 || found[0].DisplayName != "Chitra C" {
		t.Fatalf("search: %+v", found)
	}
	type paged struct {
		Data []account
		Page struct{ NextCursor *string }
	}
	first := apitest.JSON[paged](t, e.Do(http.MethodGet, "/api/v1/users?limit=2", s, nil), 200)
	if len(first.Data) != 2 || first.Page.NextCursor == nil {
		t.Fatalf("first page: %+v", first)
	}
	second := apitest.JSON[paged](t, e.Do(http.MethodGet, "/api/v1/users?limit=2&cursor="+*first.Page.NextCursor, s, nil), 200)
	if len(second.Data) != 1 || second.Data[0].DisplayName != "Dev D" || second.Page.NextCursor != nil {
		t.Fatalf("second page: %+v", second)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users?cursor=not-a-cursor", s, nil), 422, "a cursor not from us")
}

// A branch-limited viewer sees only the users whose current position is in their branches.
func TestListUsersByBranch(t *testing.T) {
	e := apitest.New(t)
	adm := admin(e)
	in := e.User(apitest.TenantA, "in@tenant-a.example", "In branch")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date)
	        VALUES ($1, $2, 'ATS-000051', 'In', 'Branch', '2026-01-01') RETURNING id)
	        INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        SELECT $1, id, '2026-01-01', $3, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4' FROM x`,
		apitest.TenantA, in, branchA2)
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer V")
	e.Exec(`INSERT INTO roles (tenant_id, key, name) VALUES ($1, 'user_viewer', 'User viewer')`, apitest.TenantA)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) SELECT $1, id, 'users.view', 'use' FROM roles WHERE tenant_id = $1 AND key = 'user_viewer'`, apitest.TenantA)
	e.GrantRoleKey(viewer, "user_viewer", branchA2)
	v := e.SignIn("viewer@tenant-a.example")
	got := apitest.JSON[struct{ Data []account }](t, e.Do(http.MethodGet, "/api/v1/users", v, nil), 200).Data
	if len(got) != 1 || got[0].DisplayName != "In branch" {
		t.Fatalf("branch viewer saw %+v", got)
	}
	n := e.User(apitest.TenantA, "none@tenant-a.example", "None")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users", e.SignIn("none@tenant-a.example"), nil), 403, "users without users.view")
	_ = n

	// KL-76: one account by id, under the same scope; outside it, the same 404 as an unknown id.
	one := apitest.JSON[account](t, e.Do(http.MethodGet, "/api/v1/users/"+in, v, nil), 200)
	if one.DisplayName != "In branch" {
		t.Fatalf("one account %+v", one)
	}
	outside := apitest.JSON[problem](t, e.Do(http.MethodGet, "/api/v1/users/"+viewer, v, nil), 404)
	unknown := apitest.JSON[problem](t, e.Do(http.MethodGet, "/api/v1/users/00000000-0000-7000-8000-00000000dead", v, nil), 404)
	if outside != unknown {
		t.Fatalf("outside and unknown differ: %+v %+v", outside, unknown)
	}
	b := e.User(apitest.TenantB, "other@tenant-b.example", "Other B")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users/"+b, adm, nil), 404, "another company's user")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users/"+in, e.SignIn("none@tenant-a.example"), nil), 403, "without users.view")
}

func TestGrantAndRevokeRoles(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	empGrant := e.GrantRoleKey(chitra, "employee")
	path := "/api/v1/users/" + chitra + "/roles"

	// A plain role is granted at once, for the listed branches.
	g := apitest.JSON[grant](t, e.Do(http.MethodPost, path, s, map[string]any{
		"roleId": roleID(e, apitest.TenantA, "project_manager"), "allBranches": false, "branchIds": []string{branchA2}}), 201)
	if g.Role.Key != "project_manager" || g.AllBranches || !slices.Equal(g.BranchIDs, []string{branchA2}) {
		t.Fatalf("grant %+v", g)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'user.role_granted' AND entity_id = $1`, chitra) != 1 {
		t.Fatal("grant not audited")
	}
	list := apitest.JSON[struct{ Data []grant }](t, e.Do(http.MethodGet, path, s, nil), 200).Data
	if len(list) != 2 {
		t.Fatalf("listed grants %+v", list)
	}

	// Already held: 409 no_change. Branches without allBranches: 422.
	if p := apitest.JSON[problem](t, e.Do(http.MethodPost, path, s, map[string]any{
		"roleId": roleID(e, apitest.TenantA, "project_manager"), "allBranches": true}), 409); p.Code != "no_change" {
		t.Fatalf("again: %s", p.Code)
	}
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"roleId": roleID(e, apitest.TenantA, "it_admin"), "allBranches": false}), 422, "no branches")

	// A role with sensitive codes needs a second approval: 202 with the request.
	pending := apitest.JSON[struct{ RequestID, Status string }](t, e.Do(http.MethodPost, path, s, map[string]any{
		"roleId": roleID(e, apitest.TenantA, "hr"), "allBranches": true}), 202)
	if pending.Status != "pending" || e.Count(`SELECT count(*) FROM role_grant_requests WHERE id = $1`, pending.RequestID) != 1 {
		t.Fatalf("pending %+v", pending)
	}

	// Nobody changes their own roles: a recorded refusal (the audit row commits).
	if p := apitest.JSON[problem](t, e.Do(http.MethodPost, "/api/v1/users/"+apitest.UserA1+"/roles", s, map[string]any{
		"roleId": roleID(e, apitest.TenantA, "it_admin"), "allBranches": true}), 403); p.Code != "delegation_self" {
		t.Fatalf("self grant: %s", p.Code)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'user.action_refused'`) != 1 {
		t.Fatal("refusal not recorded")
	}

	// Another company's role, user or branch is not found.
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"roleId": roleID(e, apitest.TenantB, "it_admin"), "allBranches": true}), 404, "foreign role")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/users/"+apitest.UserB1+"/roles", s, map[string]any{"roleId": roleID(e, apitest.TenantA, "it_admin"), "allBranches": true}), 404, "foreign user")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users/"+apitest.UserB1+"/roles", s, nil), 404, "foreign user's roles")

	// Revoke: the grant goes at once; the employee role stays; a grant under another user is not found.
	apitest.Status(t, e.Do(http.MethodDelete, path+"/"+g.ID, s, nil), 204, "revoke")
	if e.Count(`SELECT count(*) FROM user_roles WHERE id = $1`, g.ID) != 0 {
		t.Fatal("grant still there")
	}
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/users/"+apitest.UserA1+"/roles/"+empGrant, s, nil), 404, "grant under another user")
	apitest.Status(t, e.Do(http.MethodDelete, path+"/"+g.ID, s, nil), 404, "revoked twice")
	// Any grant may go when the database allows it, the Employee role included (no rule keeps it).
	apitest.Status(t, e.Do(http.MethodDelete, path+"/"+empGrant, s, nil), 204, "revoke employee")
	// Revoking your own grant is the database's recorded refusal.
	var own string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT ur.id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1 AND r.key = 'employee'`, apitest.UserA1).Scan(&own); err != nil {
		t.Fatal(err)
	}
	if p := apitest.JSON[problem](t, e.Do(http.MethodDelete, "/api/v1/users/"+apitest.UserA1+"/roles/"+own, s, nil), 403); p.Code != "delegation_self" {
		t.Fatalf("own grant: %s", p.Code)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'user.action_refused'`) != 2 {
		t.Fatal("own revoke refusal not recorded")
	}
}

func TestDisableEnableAndSignOut(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	cs := e.SignIn("chitra@tenant-a.example")
	base := "/api/v1/users/" + chitra

	// Signing out everywhere ends Chitra's session.
	apitest.Status(t, e.Do(http.MethodDelete, base+"/sessions", s, nil), 204, "sign out everywhere")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", cs, nil), 401, "Chitra after sign-out")

	cs = e.SignIn("chitra@tenant-a.example")
	u := apitest.JSON[account](t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{"reason": "left_company"}), 200)
	if u.Status != "disabled" || u.DisabledAt == nil {
		t.Fatalf("disabled %+v", u)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/auth/session", cs, nil), 401, "Chitra after disable")
	if p := apitest.JSON[problem](t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{"reason": "left_company"}), 409); p.Code != "no_change" {
		t.Fatalf("disable again: %s", p.Code)
	}
	apitest.Status(t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{"reason": ""}), 422, "empty reason")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disable", s, map[string]any{"reason": "Left the organisation."}), 422, "a reason outside the list (D-06)")

	u = apitest.JSON[account](t, e.Do(http.MethodPost, base+"/enable", s, map[string]any{"reason": "returned"}), 200)
	if u.Status != "active" || u.DisabledAt != nil {
		t.Fatalf("enabled %+v", u)
	}
	if p := apitest.JSON[problem](t, e.Do(http.MethodPost, base+"/enable", s, map[string]any{"reason": "returned"}), 409); p.Code != "no_change" {
		t.Fatalf("enable again: %s", p.Code)
	}

	// Not yourself; not another company's user; not without users.manage.
	if p := apitest.JSON[problem](t, e.Do(http.MethodPost, "/api/v1/users/"+apitest.UserA1+"/disable", s, map[string]any{"reason": "other"}), 403); p.Code != "delegation_self" {
		t.Fatalf("self disable: %s", p.Code)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/users/"+apitest.UserB1+"/disable", s, map[string]any{"reason": "other"}), 404, "foreign disable")
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/users/"+apitest.UserB1+"/sessions", s, nil), 404, "foreign sign-out")
	cs = e.SignIn("chitra@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/users/"+apitest.UserA1+"/disable", cs, map[string]any{"reason": "other"}), 403, "disable without users.manage")
}

// An administrator without a verified session holds no permission (v16 11.5).
func TestPrivilegedNeedsTwoStep(t *testing.T) {
	e := apitest.New(t)
	e.DefaultRoles(apitest.TenantA)
	e.GrantRoleKey(apitest.UserA1, "org_admin")
	s := e.SignIn("asha@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users", s, nil), 403, "unverified administrator")
}

// IMP-216 (KL-75; design 04-04 "Signed in now"): live sessions within users.view scope, newest
// activity first, without revoked or expired ones, another company's or out-of-branch people.
func TestListLiveSessions(t *testing.T) {
	e := apitest.New(t)
	adm := admin(e)
	chitra := e.User(apitest.TenantA, "chitra@tenant-a.example", "Chitra C")
	e.GrantRoleKey(chitra, "employee")
	e.SignIn("chitra@tenant-a.example")
	gone := e.User(apitest.TenantA, "gone@tenant-a.example", "Gone G")
	e.GrantRoleKey(gone, "employee")
	e.SignIn("gone@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/users/"+gone+"/sessions", adm, nil), 204, "sign Gone out")
	// An idle-expired session is not live.
	e.Exec(`INSERT INTO sessions (tenant_id, user_id, token_hash, last_seen_at, idle_expires_at, absolute_expires_at)
	        VALUES ($1, $2, sha256(convert_to('expired-token', 'UTF8')), now() - interval '2 hours', now() - interval '1 hour', now() + interval '1 day')`, apitest.TenantA, chitra)
	e.Exec(`UPDATE sessions SET ip = '203.0.113.24', user_agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0', last_seen_at = now() + interval '1 minute'
	        WHERE user_id = $1 AND revoked_at IS NULL AND idle_expires_at > now()`, chitra)
	e.User(apitest.TenantB, "other@tenant-b.example", "Other B")
	e.SignIn("other@tenant-b.example")

	type live struct {
		ID   string `json:"id"`
		User struct {
			UserID, DisplayName, Email string
		} `json:"user"`
		IP        *string `json:"ip"`
		UserAgent *string `json:"userAgent"`
		Current   bool    `json:"current"`
	}
	type page struct {
		Data  []live `json:"data"`
		Total int    `json:"total"`
	}
	got := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/live-sessions", adm, nil), 200)
	names := []string{}
	for _, x := range got.Data {
		names = append(names, x.User.DisplayName)
	}
	if !slices.Equal(names, []string{"Chitra C", "Asha A"}) || got.Total != 2 {
		t.Fatalf("live sessions %v total %d", names, got.Total)
	}
	if c := got.Data[0]; c.Current || c.IP == nil || *c.IP != "203.0.113.24" || c.UserAgent == nil || c.User.Email != "chitra@tenant-a.example" {
		t.Fatalf("Chitra's session %+v", c)
	}
	if !got.Data[1].Current {
		t.Fatalf("the caller's own session is not marked current: %+v", got.Data[1])
	}

	// Branch scope: a branch-limited viewer sees only people of their branch.
	in := e.User(apitest.TenantA, "in@tenant-a.example", "In branch")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date)
	        VALUES ($1, $2, 'ATS-000051', 'In', 'Branch', '2026-01-01') RETURNING id)
	        INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        SELECT $1, id, '2026-01-01', $3, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4' FROM x`,
		apitest.TenantA, in, branchA2)
	e.GrantRoleKey(in, "employee")
	e.SignIn("in@tenant-a.example")
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer V")
	e.Exec(`INSERT INTO roles (tenant_id, key, name) VALUES ($1, 'user_viewer', 'User viewer')`, apitest.TenantA)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) SELECT $1, id, 'users.view', 'use' FROM roles WHERE tenant_id = $1 AND key = 'user_viewer'`, apitest.TenantA)
	e.GrantRoleKey(viewer, "user_viewer", branchA2)
	scoped := apitest.JSON[page](t, e.Do(http.MethodGet, "/api/v1/live-sessions", e.SignIn("viewer@tenant-a.example"), nil), 200)
	if len(scoped.Data) != 1 || scoped.Data[0].User.DisplayName != "In branch" || scoped.Total != 1 {
		t.Fatalf("branch viewer saw %+v", scoped)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/live-sessions", e.SignIn("chitra@tenant-a.example"), nil), 403, "without users.view")
}
