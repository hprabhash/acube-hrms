//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-27g (owner decision D-14 (6)): the employee sees their own settlement statement on screen, with
// each line's basis, once approved; before that 409 not_approved, and 404 without a settlement. A
// former employee's read-only access reaches it (Z-27f).
func TestAnEmployeeSeesTheirOwnApprovedSettlement(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "sv-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage")
	exHR := e.SignIn("sv-hr@tenant-a.example")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Higher studies', '2026-10-01', '2026-11-20', 60, '2026-11-30', '2026-11-20', 10, 0, true, 'clearing', $4, $4, now(), $4)`,
		ashaExit, apitest.TenantA, asha, hrUser)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)

	// Her former-employee access, accepted.
	e.MailerKey()
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/exits/"+ashaExit+"/former-access", exHR,
		map[string]any{"personalEmail": "asha.personal@tenant-a.example"}), 200, "HR invites her")
	e.SetPassword(ashaUserID, apitest.Password)
	e.Exec(`UPDATE users SET status = 'active' WHERE id = $1`, ashaUserID)
	me := e.SignIn("asha.personal@tenant-a.example")

	const path = "/api/v1/me/exit/settlement"
	apitest.Status(t, e.Do(http.MethodGet, path, me, nil), 404, "no settlement yet")
	apitest.Status(t, e.Do(http.MethodGet, path, exHR, nil), 404, "HR has no exit of their own")

	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "earnedLeaveDays": "10"}), 201)
	problem(t, e.Do(http.MethodGet, path, me, nil), 409, "not_approved")
	problem(t, e.Do(http.MethodGet, path+"/statement", me, nil), 409, "not_approved")

	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "approve the settlement")
	type line struct{ Code, Label, Kind, Value, Basis string }
	got := apitest.JSON[struct {
		RunId, Net string
		Lines      []line
	}](t, e.Do(http.MethodGet, path, me, nil), 200)
	if got.RunId != st.RunId || got.Net == "" || len(got.Lines) == 0 {
		t.Fatalf("her settlement: %+v", got)
	}
	enc := false
	for _, l := range got.Lines {
		if l.Basis == "" {
			t.Fatalf("a line without its basis: %+v", l)
		}
		enc = enc || l.Code == "LEAVE_ENCASHMENT"
	}
	if !enc {
		t.Fatalf("no leave encashment line: %+v", got.Lines)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'settlement.viewed' AND actor_user_id = $1`, ashaUserID); n != 1 {
		t.Fatalf("settlement.viewed by her: %d, want 1", n)
	}
}
