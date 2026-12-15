//go:build integration

package apitest

import (
	"encoding/base32"
	"net/http"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// Fictional platform admins (IMP-129; docs/development/DEMO_DATA.md). Synthetic data only.
const (
	// PlatformDemoAdmin has a confirmed authenticator whose secret is PlatformDemoTOTP (base32):
	// add it to any authenticator app to sign in to the demo's platform zone.
	PlatformDemoAdmin = "ravi@platform.example"
	PlatformDemoTOTP  = "KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU"
	// PlatformNewAdmin has no authenticator yet; PlatformNewAdminCode is its one-time enrolment
	// code (E10), as the operator would hand it over.
	PlatformNewAdmin     = "nila@platform.example"
	PlatformNewAdminCode = "e10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10c"
)

// SeedPlatform adds the platform zone's fictional admins and, with companies set, demo companies
// created through the platform API by the demo admin (so the platform audit log has their
// events): Kestrel Labs (its first admin's invitation pending), Banyan Retail (suspended) and
// Tidewater Logistics. Needs a mailer key (MailerKey), as company creation queues the first
// admin's invitation.
func SeedPlatform(e *Env, companies bool) {
	e.T.Helper()
	ravi := e.NewPlatformAdmin(PlatformDemoAdmin, "Ravi Menon")
	raw, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(PlatformDemoTOTP)
	if err != nil {
		e.T.Fatal(err)
	}
	ct, err := e.Fields.Seal(identity.PlatformTOTPSecretContext(ravi.ID), raw)
	if err != nil {
		e.T.Fatal(err)
	}
	e.Exec(`UPDATE platform_users SET totp_secret_ciphertext = $2, totp_confirmed_at = now(), enrolment_token_hash = NULL WHERE id = $1`, ravi.ID, ct)
	nila := e.NewPlatformAdmin(PlatformNewAdmin, "Nila Iyer")
	e.Exec(`UPDATE platform_users SET enrolment_token_hash = app.token_hash($2) WHERE id = $1`, nila.ID, PlatformNewAdminCode)
	if !companies {
		return
	}

	// The seed's session verifies with the previous step's code, so a person signing in at once
	// with the current code is not refused as a replay.
	s := e.PlatformSignIn(PlatformDemoAdmin)
	w := e.P(http.MethodPost, "/api/v1/platform/auth/two-step", s, map[string]any{"method": "totp", "otp": totp.Code(raw, time.Now().Unix()/totp.Period-1)})
	if w.Code != http.StatusOK {
		e.T.Fatalf("seed platform two-step: %d %s", w.Code, w.Body.String())
	}
	v := PlatformSessionFrom(w, PlatformSession{})
	v.CSRF = e.PlatformCSRF(v)
	ids := map[string]string{}
	for _, c := range []struct{ name, legal, slug, prefix, tz, email, admin string }{
		{"Kestrel Labs", "Kestrel Labs Private Limited", "kestrel-labs", "KST", "Asia/Kolkata", "kavya.rao@kestrel.example", "Kavya Rao"},
		{"Banyan Retail", "Banyan Retail LLP", "banyan-retail", "BNY", "Asia/Kolkata", "arun.pillai@banyan.example", "Arun Pillai"},
		{"Tidewater Logistics", "", "tidewater", "TDW", "Asia/Dubai", "sara.thomas@tidewater.example", "Sara Thomas"},
	} {
		body := map[string]any{"name": c.name, "slug": c.slug, "employeeIdPrefix": c.prefix, "timezone": c.tz,
			"firstAdmin": map[string]any{"email": c.email, "displayName": c.admin}}
		if c.legal != "" {
			body["legalName"] = c.legal
		}
		w := e.P(http.MethodPost, "/api/v1/platform/tenants", v, body)
		got := JSON[struct{ Id string }](e.T, w, http.StatusCreated)
		ids[c.slug] = got.Id
	}
	Status(e.T, e.P(http.MethodPost, "/api/v1/platform/tenants/"+ids["banyan-retail"]+"/suspend", v,
		map[string]any{"reason": "Owner asked to pause the account during their restructuring"}), http.StatusOK, "seed suspension")
	// Tidewater's first admin has accepted (an active company administrator), so nothing is pending.
	e.Exec(`UPDATE users SET status = 'active' WHERE tenant_id = $1 AND lower(email) = 'sara.thomas@tidewater.example'`, ids["tidewater"])
	e.Exec(`UPDATE invitations SET accepted_at = now() WHERE tenant_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL`, ids["tidewater"])
	Status(e.T, e.P(http.MethodPost, "/api/v1/platform/auth/sign-out", v, nil), http.StatusNoContent, "seed sign-out")
	if strings.TrimSpace(ids["kestrel-labs"]) == "" {
		e.T.Fatal("seed companies not created")
	}
}
