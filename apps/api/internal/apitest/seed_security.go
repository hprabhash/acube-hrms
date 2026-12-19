//go:build integration

package apitest

import (
	"encoding/base32"
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
)

// Fictional authenticator keys (base32) for the security-request journeys and the demo (IMP-200).
// Synthetic data only: add a key to any authenticator app to sign in as that seeded person.
const (
	SecAdmin1TOTP = "MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U"
	SecAdmin2TOTP = "OV3XQ6LBMJRWIZLGM5UGS2TLNRWW433Q"
	// The custom-roles journey's administrator (Z-12, D-02b): creating a role needs an
	// organisation administrator signed in with two-step.
	RolesAdminTOTP = "ONSWG4TFORZW64TPNRSXGYLENVUW4ZDB"
	DemoAdmin2TOTP = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
)

// TenantTOTP gives a tenant user a confirmed authenticator with a fixed base32 key, sealed as the
// app seals one it enrols (identity.TOTPSecretContext). For seeds only.
func (e *Env) TenantTOTP(userID, key string) {
	e.T.Helper()
	raw, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(key)
	if err != nil {
		e.T.Fatal(err)
	}
	ct, err := e.Fields.Seal(identity.TOTPSecretContext(userID), raw)
	if err != nil {
		e.T.Fatal(err)
	}
	e.Exec(`INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at)
	        SELECT id, tenant_id, $2, now() FROM users WHERE id = $1`, userID, ct)
}

// securityAdmins adds two organisation administrators with authenticators to a company
// (secadmin1@ and secadmin2@ of its domain) and Sekar Target (sectarget@): one administrator asks for a sensitive grant, the other approves
// it (IMP-200, the security-requests journey). Accounts of their own keep each identifier under
// the sign-in limit.
func (e *Env) securityAdmins(tenantID, domain string) {
	e.T.Helper()
	for _, a := range []struct{ email, name, key string }{
		{"secadmin1@" + domain, "Sudha Security", SecAdmin1TOTP},
		{"secadmin2@" + domain, "Siva Security", SecAdmin2TOTP},
	} {
		id := e.User(tenantID, a.email, a.name)
		e.GrantRoleKey(id, "employee")
		e.GrantRoleKey(id, "org_admin")
		e.TenantTOTP(id, a.key)
	}
	// The custom-roles journey's own administrator (Z-12), so its codes never meet another
	// journey's.
	roles := e.User(tenantID, "rolesadmin@"+domain, "Rani Roles")
	e.GrantRoleKey(roles, "employee")
	e.GrantRoleKey(roles, "org_admin")
	e.TenantTOTP(roles, RolesAdminTOTP)
	// The person the journey asks HR for, so no other journey's colleague changes.
	e.GrantRoleKey(e.User(tenantID, "sectarget@"+domain, "Sekar Target"), "employee")
}

// seedDemoSecurityRequest gives the demo a second organisation administrator with an authenticator
// (Kavitha Rao, kavitha.rao@acubetech.example, key DemoAdmin2TOTP) and a pending security request:
// the company owner asks for HR for Meena Krishnan, which needs a second approval (IMP-200, KL-75).
// Kavitha approves or rejects it in Users & roles › Security requests; Asha, whose demo role is not
// an administrator's, sees it but may not decide.
func seedDemoSecurityRequest(e *Env) {
	e.T.Helper()
	kavitha := e.User(TenantA, "kavitha.rao@acubetech.example", "Kavitha Rao")
	e.GrantRoleKey(kavitha, "employee")
	e.GrantRoleKey(kavitha, "org_admin")
	e.TenantTOTP(kavitha, DemoAdmin2TOTP)
	var owner, meena, hr string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT
	    (SELECT id FROM users WHERE email = 'owner@tenant-a.example'),
	    (SELECT id FROM users WHERE email = 'meena.krishnan@acubetech.example'),
	    (SELECT id FROM roles WHERE tenant_id = $1 AND key = 'hr')`, TenantA).Scan(&owner, &meena, &hr); err != nil {
		e.T.Fatal(err)
	}
	s := e.SignIn("owner@tenant-a.example")
	e.VerifySessions(owner)
	w := e.Do(http.MethodPost, "/api/v1/users/"+meena+"/roles", s, map[string]any{"roleId": hr, "allBranches": true})
	if w.Code != http.StatusAccepted {
		e.T.Fatalf("seed security request: %d %s", w.Code, w.Body.String())
	}
}
