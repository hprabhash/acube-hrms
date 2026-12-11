//go:build integration

package apitest

import "context"

// DefaultRoles copies the default role set into a fixture company, as company creation does
// (v16 11.10; 00009 platform_create_tenant). The fixtures have no roles of their own.
func (e *Env) DefaultRoles(tenantID string) {
	e.T.Helper()
	e.Exec(`INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step)
	        SELECT $1, d.key, d.name, true, d.requires_two_step FROM app.default_roles d
	        ON CONFLICT (tenant_id, key) DO NOTHING`, tenantID)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
	        SELECT $1, r.id, d.permission_code, d.grant_kind
	          FROM app.default_role_permissions d JOIN roles r ON r.tenant_id = $1 AND r.key = d.role_key
	        ON CONFLICT DO NOTHING`, tenantID)
}

// GrantRoleKey grants a user the company's role with that key: for all branches, or for the
// listed branches. The grant is recorded as given by the user themselves (fixture setup only).
func (e *Env) GrantRoleKey(userID, key string, branchIDs ...string) string {
	e.T.Helper()
	var id string
	if err := e.D.Owner(e.T).QueryRow(context.Background(), `INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
		SELECT u.tenant_id, u.id, r.id, $3, u.id FROM users u JOIN roles r ON r.tenant_id = u.tenant_id AND r.key = $2
		 WHERE u.id = $1 RETURNING id`, userID, key, len(branchIDs) == 0).Scan(&id); err != nil {
		e.T.Fatalf("grant %s to %s: %v", key, userID, err)
	}
	for _, b := range branchIDs {
		e.Exec(`INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) SELECT tenant_id, id, $2 FROM user_roles WHERE id = $1`, id, b)
	}
	return id
}

// VerifySessions marks the user's live sessions two-step verified now, as a completed
// two-step sign-in would. Privileged roles hold no permission before it (v16 11.5).
func (e *Env) VerifySessions(userID string) {
	e.T.Helper()
	e.Exec(`UPDATE sessions SET mfa_verified_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, userID)
}

// GrantIn gives a user a test role with the codes for the listed branches only (contract
// scope branch). Fixture setup only.
func (e *Env) GrantIn(userID string, branchIDs []string, codes ...string) {
	e.T.Helper()
	var roleID, grantID string
	db := e.D.Owner(e.T)
	if err := db.QueryRow(context.Background(), `INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step)
		SELECT tenant_id, 'test_' || translate(substr(md5(random()::text), 1, 12), '0123456789', 'ghijklmnop'), 'Test branch role', false, false
		  FROM users WHERE id = $1 RETURNING id`, userID).Scan(&roleID); err != nil {
		e.T.Fatal(err)
	}
	for _, c := range codes {
		e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) SELECT tenant_id, $1, $2, 'use' FROM roles WHERE id = $1`, roleID, c)
	}
	if err := db.QueryRow(context.Background(), `INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
		SELECT tenant_id, $1, $2, false, $1 FROM users WHERE id = $1 RETURNING id`, userID, roleID).Scan(&grantID); err != nil {
		e.T.Fatal(err)
	}
	for _, b := range branchIDs {
		e.Exec(`INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) SELECT tenant_id, id, $2 FROM user_roles WHERE id = $1`, grantID, b)
	}
}
