//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// ashaUserID is Asha A's account in the fixtures.
const ashaUserID = "00000000-0000-7000-8000-0000000000a1"

// Z-27f (owner decision D-14 (3); KL-111, AUTH-013): after Asha's last working day her sign-in has
// ended. HR invites her at her personal email; once she has set a password she reads her own
// payslips, exit, letters and settlement statement, and nothing else, until HR ends the access.
// Fictional people.
func TestAFormerEmployeeReadsOnlyTheirOwnRecords(t *testing.T) {
	e, pay, chk, fin, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "fa-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage")
	exHR := e.SignIn("fa-hr@tenant-a.example")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $2, 'ATS-000089', 'Meera', 'Nair', '2025-02-03', 'active')`, meera, apitest.TenantA)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $3, $4, 'resignation', 'Higher studies', '2026-10-01', '2026-11-20', 60, '2026-11-30', '2026-11-20', 10, 0, true, 'clearing', $5, $5, now(), $5),
		($2, $3, $6, 'resignation', 'Family', '2026-12-01', '2027-01-30', 60, '2027-01-30', '2027-01-30', 0, 0, false, 'confirmed', $5, $5, now(), $5)`,
		ashaExit, meeraExit, apitest.TenantA, asha, hrUser, meera)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)

	// Asha's settlement is opened and approved; her sign-in has ended.
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "earnedLeaveDays": "10"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "approve the settlement")
	if w := e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": "asha@tenant-a.example", "password": apitest.Password}); w.Code == 200 {
		t.Fatal("Asha signs in after her last working day")
	}

	// Who may invite her, and when.
	base := "/api/v1/hr/exits/" + ashaExit + "/former-access"
	invite := map[string]any{"personalEmail": "asha.personal@tenant-a.example"}
	apitest.Status(t, e.Do(http.MethodPost, base, fin, invite), 403, "finance gives no access")
	problem(t, e.Do(http.MethodPost, "/api/v1/hr/exits/"+meeraExit+"/former-access", exHR, map[string]any{"personalEmail": "meera.personal@tenant-a.example"}), 409, "not_due")
	problem(t, e.Do(http.MethodPost, base, exHR, invite), 409, "mailer_unavailable")
	e.MailerKey()
	problem(t, e.Do(http.MethodPost, base, exHR, map[string]any{"personalEmail": "fa-hr@tenant-a.example"}), 409, "email_taken")
	problem(t, e.Do(http.MethodDelete, base, exHR, nil), 409, "not_open")

	type access struct {
		Email, GrantedAt, ExpiresAt, LastDay string
		EndedAt                              *string
		Accepted, Open                       bool
	}
	a := apitest.JSON[access](t, e.Do(http.MethodPost, base, exHR, invite), 200)
	if a.Email != "asha.personal@tenant-a.example" || !a.Open || a.Accepted || a.EndedAt != nil || !strings.HasPrefix(a.ExpiresAt, "2027-11-20T18:30:00") || a.LastDay != "2027-11-20" {
		t.Fatalf("access: %+v", a)
	}

	// She accepts (the invitation's token goes by email; the test sets the password as acceptance would).
	e.SetPassword(ashaUserID, apitest.Password)
	e.Exec(`UPDATE users SET status = 'active' WHERE id = $1`, ashaUserID)
	e.Exec(`UPDATE invitations SET accepted_at = now() WHERE user_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL`, ashaUserID)
	me := e.SignIn("asha.personal@tenant-a.example")

	type session struct {
		FormerAccessUntil *string
		Permissions       []struct{ Code string }
	}
	s := apitest.JSON[session](t, e.Do(http.MethodGet, "/api/v1/auth/session", me, nil), 200)
	if s.FormerAccessUntil == nil || !strings.HasPrefix(*s.FormerAccessUntil, "2027-11-20T18:30:00") || len(s.Permissions) != 0 {
		t.Fatalf("session: %+v", s)
	}
	// Her own records, read-only.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips", me, nil), 200, "her payslips")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/exit", me, nil), 200, "her exit")
	if d := apitest.JSON[struct{ Editable bool }](t, e.Do(http.MethodGet, "/api/v1/me/tax-declaration", me, nil), 200); d.Editable {
		t.Fatal("a former employee's declaration is editable")
	}
	for _, path := range []string{"/api/v1/me/exit/settlement/statement", "/api/v1/me/exit/letters/relieving_letter", "/api/v1/me/exit/letters/service_certificate"} {
		w := e.Do(http.MethodGet, path, me, nil)
		if w.Code != 200 || w.Header().Get("Content-Type") != "application/pdf" || !strings.HasPrefix(w.Body.String(), "%PDF-") {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
		}
	}
	// Nothing else.
	for _, c := range []struct{ method, path string }{
		{http.MethodGet, "/api/v1/me/profile"}, {http.MethodGet, "/api/v1/employees"}, {http.MethodGet, "/api/v1/me/notifications"},
		{http.MethodGet, "/api/v1/me/leave/balances"}, {http.MethodPost, "/api/v1/me/exit/withdraw"},
	} {
		apitest.Status(t, e.Do(c.method, c.path, me, nil), 403, "former: "+c.method+" "+c.path)
	}

	// HR sees it accepted, and ends it: her session ends.
	type exit struct{ FormerAccess *access }
	if x := apitest.JSON[exit](t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+ashaExit, exHR, nil), 200); x.FormerAccess == nil || !x.FormerAccess.Accepted || !x.FormerAccess.Open {
		t.Fatalf("HR's view: %+v", x.FormerAccess)
	}
	if a = apitest.JSON[access](t, e.Do(http.MethodDelete, base, exHR, nil), 200); a.Open || a.EndedAt == nil {
		t.Fatalf("ended: %+v", a)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips", me, nil), 401, "her session ended")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('exit.former_access_granted', 'exit.former_access_ended') AND entity_id = $1`, ashaExit); n != 2 {
		t.Fatalf("audited: %d", n)
	}
}

// Z-27f: the months of access are an exit setting, 12 by default, from 1 to 24.
func TestTheFormerAccessMonthsAreASetting(t *testing.T) {
	e := apitest.New(t)
	hrUser := e.User(apitest.TenantA, "fm-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage")
	hr := e.SignIn("fm-hr@tenant-a.example")
	type settings struct {
		FormerAccessMonths int
		Version            string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/hr/exits/settings", hr, nil), 200)
	if s.FormerAccessMonths != 12 {
		t.Fatalf("default: %+v", s)
	}
	body := map[string]any{"noticeDaysProbation": 30, "noticeDaysConfirmed": 60, "noticeRecoveryTypes": []string{"resignation"}, "formerAccessMonths": 25}
	problem(t, e.Do(http.MethodPut, "/api/v1/hr/exits/settings", hr, body, "If-Match", s.Version), 422, "out_of_range")
	body["formerAccessMonths"] = 6
	if s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/hr/exits/settings", hr, body, "If-Match", s.Version), 200); s.FormerAccessMonths != 6 {
		t.Fatalf("saved: %+v", s)
	}
	delete(body, "formerAccessMonths")
	if s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/hr/exits/settings", hr, body, "If-Match", s.Version), 200); s.FormerAccessMonths != 6 {
		t.Fatalf("kept: %+v", s)
	}
}
