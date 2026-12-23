//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// approvedEncashment records Asha's approved request to encash earned leave of year (the request
// and its decision are tested in the leave package and db test 250; the guard is held off only to
// write the fixture as the owner).
func approvedEncashment(e *apitest.Env, year int, days string) {
	const el = "00000000-0000-7000-8000-00000000c271"
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days, lapse_at_year_end) VALUES ($1, $2, 'EL', 'Earned leave', true, 24, false)
		ON CONFLICT DO NOTHING`, el, apitest.TenantA)
	e.Exec(`ALTER TABLE leave_encashment_requests DISABLE TRIGGER leave_encashment_requests_guard`)
	e.Exec(`WITH u AS (SELECT id FROM users WHERE email = 'pay@tenant-a.example'),
		a AS (INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id)
		      SELECT $1, $2, $3, $4, -$5::numeric, 'Encashed on request', id FROM u RETURNING id)
		INSERT INTO leave_encashment_requests (tenant_id, employee_id, leave_type_id, year, days, status, decided_by_user_id, decided_at, adjustment_id)
		SELECT $1, $2, $3, $4, $5::numeric, 'approved', u.id, now(), a.id FROM u, a`, apitest.TenantA, asha, el, year, days)
	e.Exec(`ALTER TABLE leave_encashment_requests ENABLE TRIGGER leave_encashment_requests_guard`)
}

// Z-92c (owner decision D-43; KL-122; provisional): an approved request to encash leave is paid by
// the first monthly run from December of its year, at the encashment rate, as taxable one-time pay
// like the year-end encashment, once.
func TestLeaveEncashmentRequestIsPaidOnce(t *testing.T) {
	k := newRunKit(t)
	k.e.Exec(`INSERT INTO leave_policy_settings (tenant_id, encashment_rate) VALUES ($1, 'gross_26')
		ON CONFLICT (tenant_id) DO UPDATE SET encashment_rate = 'gross_26'`, apitest.TenantA)
	approvedEncashment(k.e, 2026, "4")

	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	if _, _, ok := yearEnd(t, k.ashaLine(nov)); ok {
		t.Fatal("November pays a December request")
	}
	var fixed int64
	for _, v := range salaryItems(t, k.ashaLine(nov)) {
		fixed += v
	}
	k.approve(nov)
	want := (fixed*400 + 2600*50) / (2600 * 100) * 100 // fixed gross ÷ 26 × 4, to the rupee

	dec := k.open("2026-12", "2026-12-31")
	k.compute(dec)
	v, name, ok := yearEnd(t, k.ashaLine(dec))
	if !ok || v != want || name != "Leave encashed on request in 2026: Earned leave, 4 days" {
		t.Fatalf("December's encashment %d %q (found %v), want %d", v, name, ok, want)
	}
	k.approve(dec)
	if n := k.e.Count(`SELECT count(*) FROM payroll_run_leave_encashments WHERE run_id = $1 AND request_id IS NOT NULL AND closing_line_id IS NULL`, dec); n != 1 {
		t.Fatalf("December's paid requests: %d, want 1", n)
	}
	jan := k.open("2027-01", "2027-01-29")
	k.compute(jan)
	if _, _, ok := yearEnd(t, k.ashaLine(jan)); ok {
		t.Fatal("January pays it again")
	}
}

// A leaver's unpaid approved request is paid in their settlement.
func TestTheSettlementPaysAnApprovedEncashmentRequest(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "enc-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Higher studies', '2026-10-01', '2026-12-20', 60, '2026-11-30', '2026-12-20', 0, 0, true, 'clearing', $4, $4, now(), $4)`,
		ashaExit, apitest.TenantA, asha, hrUser)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	approvedEncashment(e, 2026, "2.5")

	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaExit, "payDate": "2026-12-26", "earnedLeaveDays": "10"}), 201)
	got := apitest.JSON[struct {
		Lines []struct{ Code, Label, Kind, Value, Basis string }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/settlements/"+st.RunId, pay, nil), 200)
	found := false
	for _, l := range got.Lines {
		if l.Code == "LEAVE_ENC" {
			found = l.Kind == "earning" && l.Label == "Leave encashed on request in 2026: Earned leave" &&
				strings.Contains(l.Basis, "× 2.50 days of leave encashed on request in 2026") && l.Value != "0.00"
			if !found {
				t.Fatalf("line: %+v", l)
			}
		}
	}
	if !found {
		t.Fatalf("no encashment line: %+v", got.Lines)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "approve the settlement")
	if n := e.Count(`SELECT count(*) FROM payroll_run_leave_encashments WHERE run_id = $1 AND request_id IS NOT NULL`, st.RunId); n != 1 {
		t.Fatalf("the settlement's paid requests: %d, want 1", n)
	}
}
