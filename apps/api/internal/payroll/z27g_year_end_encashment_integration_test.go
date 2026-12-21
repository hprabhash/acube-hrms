//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// yearEnd is a line's LEAVE_ENC item, in paise, and its name; ok is false when it has none.
func yearEnd(t *testing.T, l runLine) (v int64, name string, ok bool) {
	t.Helper()
	for _, i := range l.Items {
		if i.Code == "LEAVE_ENC" {
			return money(t, i.Value), i.Name, true
		}
	}
	return 0, "", false
}

// closeYearUnderOSH records a closed leave year with Asha's encashed earned leave (the close itself
// is tested in db test 96 and the leave package).
func closeYearUnderOSH(e *apitest.Env, year int, encashed string) {
	const el = "00000000-0000-7000-8000-00000000c271"
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ($1, $2, 'EL', 'Earned leave', true, 24)
		ON CONFLICT DO NOTHING`, el, apitest.TenantA)
	e.Exec(`WITH c AS (INSERT INTO leave_year_closings (tenant_id, year, leave_law, closed_by)
		SELECT $1, $2, 'osh_code', id FROM users WHERE email = 'pay@tenant-a.example' RETURNING id)
		INSERT INTO leave_year_closing_lines (tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed)
		SELECT $1, c.id, $3, $4, 30 + $5::numeric, 30, 0, 0, $5::numeric FROM c`, apitest.TenantA, year, asha, el, encashed)
}

// KL-122 (Z-27g; owner decision 2026-12-16, F2): the days a year closed under the OSH Code encashed
// are paid by the first monthly run of a later month, at the encashment rate, as taxable one-time
// pay; a run that listed them before another run paid them is not approved until computed again.
func TestYearEndLeaveEncashmentIsPaidOnce(t *testing.T) {
	k := newRunKit(t)
	k.e.Exec(`INSERT INTO leave_policy_settings (tenant_id, encashment_rate) VALUES ($1, 'gross_26')
		ON CONFLICT (tenant_id) DO UPDATE SET encashment_rate = 'gross_26'`, apitest.TenantA)
	closeYearUnderOSH(k.e, 2026, "6.5")

	dec := k.open("2026-12", "2026-12-31")
	k.compute(dec)
	if _, _, ok := yearEnd(t, k.ashaLine(dec)); ok {
		t.Fatal("December pays its own year's encashment")
	}
	var fixed int64
	for _, v := range salaryItems(t, k.ashaLine(dec)) {
		fixed += v
	}
	k.approve(dec)
	want := (fixed*650 + 2600*50) / (2600 * 100) * 100 // fixed gross ÷ 26 × 6.5, to the rupee

	jan := k.open("2027-01", "2027-01-29")
	k.compute(jan)
	feb := k.open("2027-02", "2027-02-26")
	k.compute(feb)
	v, name, ok := yearEnd(t, k.ashaLine(jan))
	if !ok || v != want || name != "Leave encashed at the 2026 year end: Earned leave, 6.5 days" {
		t.Fatalf("January's year-end encashment %d %q (found %v), want %d", v, name, ok, want)
	}
	if v, _, ok := yearEnd(t, k.ashaLine(feb)); !ok || v != want {
		t.Fatalf("February, computed before January was approved, lists it too: %d %v", v, ok)
	}
	k.approve(jan)
	problem(t, k.e.Do(http.MethodPost, k.path(feb)+"/approve", k.chk, nil), 409, "leave_encashed")
	k.compute(feb)
	if _, _, ok := yearEnd(t, k.ashaLine(feb)); ok {
		t.Fatal("February, computed again, pays what January paid")
	}
	k.approve(feb)
	if n := k.e.Count(`SELECT count(*) FROM payroll_run_leave_encashments WHERE run_id = $1`, jan); n != 1 {
		t.Fatalf("January's paid closing lines: %d, want 1", n)
	}
}

// A leaver's unpaid year-end encashment is paid in their settlement instead.
func TestTheSettlementPaysUnpaidYearEndEncashment(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "ye-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Higher studies', '2026-10-01', '2026-11-20', 60, '2026-11-30', '2026-11-20', 10, 0, true, 'clearing', $4, $4, now(), $4)`,
		ashaExit, apitest.TenantA, asha, hrUser)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	closeYearUnderOSH(e, 2025, "3")

	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "earnedLeaveDays": "10"}), 201)
	got := apitest.JSON[struct {
		Lines []struct{ Code, Label, Kind, Value, Basis string }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/settlements/"+st.RunId, pay, nil), 200)
	found := false
	for _, l := range got.Lines {
		if l.Code == "LEAVE_ENC" {
			found = l.Kind == "earning" && l.Label == "Leave encashed at the 2025 year end: Earned leave" &&
				strings.Contains(l.Basis, "× 3 days of leave encashed at the 2025 year end") && l.Value != "0.00"
			if !found {
				t.Fatalf("line: %+v", l)
			}
		}
	}
	if !found {
		t.Fatalf("no year-end encashment line: %+v", got.Lines)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "approve the settlement")
	if n := e.Count(`SELECT count(*) FROM payroll_run_leave_encashments WHERE run_id = $1`, st.RunId); n != 1 {
		t.Fatalf("the settlement's paid closing lines: %d, want 1", n)
	}
}
