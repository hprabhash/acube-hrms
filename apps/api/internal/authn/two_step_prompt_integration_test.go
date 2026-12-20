//go:build integration

package authn_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-13 (KL-68, 16-03-c1): the session says whether the user's roles require two-step, so the
// app can take a privileged user without it straight into enrolment. A role set to require it
// makes the answer true at once, with two-step still off; the rule itself is unchanged.
func TestTheSessionSaysWhenTwoStepIsRequired(t *testing.T) {
	e := apitest.New(t)
	u := e.User(apitest.TenantA, "nila.z13@tenant-a.example", "Nila Z13")
	e.Grant(u, "holidays.view")
	type view struct{ TwoStepRequired, TwoStepEnabled bool }
	s := e.SignIn("nila.z13@tenant-a.example")
	if got := apitest.JSON[view](t, e.Do(http.MethodGet, "/api/v1/auth/session", s, nil), 200); got.TwoStepRequired || got.TwoStepEnabled {
		t.Fatalf("an ordinary role: %+v", got)
	}
	e.Exec(`UPDATE roles SET requires_two_step = true WHERE id IN (SELECT role_id FROM user_roles WHERE user_id = $1)`, u)
	s = e.SignIn("nila.z13@tenant-a.example")
	if got := apitest.JSON[view](t, e.Do(http.MethodGet, "/api/v1/auth/session", s, nil), 200); !got.TwoStepRequired || got.TwoStepEnabled {
		t.Fatalf("a role that requires two-step, not set up: %+v", got)
	}
}

// KL-68 (16-03-c1 states 2 and 3): an invitee whose role requires two-step is signed in by
// accepting, and the session says to set it up, so the app takes them straight there.
func TestAPrivilegedInviteeIsToldToSetUpTwoStep(t *testing.T) {
	e := apitest.New(t)
	// The inviter grants the role, so must be able to assign it at acceptance (D-4).
	e.DefaultRoles(apitest.TenantA)
	e.GrantRoleKey(apitest.UserA1, "employee")
	e.GrantRoleKey(apitest.UserA1, "org_admin")
	tok, err := apitest.InsertInvitation(e, "lead.z13@tenant-a.example", "Lead Z13")
	if err != nil {
		t.Fatal(err)
	}
	e.Exec(`WITH r AS (INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step)
	          VALUES ($1, 'office_lead', 'Office lead', false, true) RETURNING id),
	        p AS (INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) SELECT $1, id, 'holidays.view', 'use' FROM r)
	        INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
	        SELECT $1, u.id, r.id, true, $2 FROM r, users u WHERE u.tenant_id = $1 AND u.email = 'lead.z13@tenant-a.example'`, apitest.TenantA, apitest.UserA1)
	if n := e.Count(`SELECT count(*) FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE u.email = 'lead.z13@tenant-a.example'`); n != 1 {
		t.Fatalf("the invitee holds %d grants, want 1", n)
	}
	w := e.Do(http.MethodPost, "/api/v1/auth/invitations/accept", apitest.Session{}, map[string]any{"token": tok, "newPassword": "Lead-First-Password-5"})
	got := apitest.JSON[struct {
		Outcome string
		Session struct{ TwoStepRequired, TwoStepEnabled bool }
	}](t, w, 200)
	if got.Outcome != "signed_in" || !got.Session.TwoStepRequired || got.Session.TwoStepEnabled {
		t.Fatalf("accepted: %+v", got)
	}
}
