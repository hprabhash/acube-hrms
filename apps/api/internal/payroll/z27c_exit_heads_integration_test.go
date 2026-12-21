//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-27c (owner decisions D-14 and D-10): payroll records a termination as a retrenchment, and the
// settlement pays retrenchment compensation (IR Code s.70(b)) with a note of the re-skilling fund
// (s.83); recorded as a dismissal for misconduct instead, it pays none; never both, and never on
// another separation. In Telangana the settlement works out the service compensation (S&E Act s.47).
// Fictional data.
func TestTheSettlementsStatutoryHeads(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "z27c-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	// Asha joined on 2 Jan 2023: 3 years 10 months at the LWD, four years counted for retrenchment.
	e.Exec(`UPDATE employees SET joining_date = '2023-01-02' WHERE id = $1`, asha)
	const exitID = "00000000-0000-7000-8000-0000000d27c1"
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'termination', 'Unit closed', '2026-11-20', '2026-11-20', 0, '2026-11-20', '2026-11-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`,
		exitID, apitest.TenantA, asha, hrUser)

	type heads struct {
		RunId                    string
		Retrenchment, Misconduct bool
		Lines                    []settlementLine
	}
	st := apitest.JSON[heads](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": exitID, "payDate": "2026-11-23", "earnedLeaveDays": "0", "retrenchment": true}), 201)
	l := lineOf(st.Lines, "RETRENCHMENT")
	if !st.Retrenchment || l == nil || l.Kind != "earning" || !strings.Contains(l.Basis, "s.70(b)") || !strings.Contains(l.Basis, "× 4 years counted (3y 10m") {
		t.Fatalf("a retrenchment: %+v", st)
	}
	if f := lineOf(st.Lines, "RESKILLING_FUND"); f == nil || f.Kind != "info" || !strings.Contains(f.Basis, "s.83") {
		t.Errorf("the re-skilling fund note: %+v", f)
	}

	compute := func(body map[string]any) heads {
		t.Helper()
		return apitest.JSON[heads](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/compute", pay, body), 200)
	}
	again := compute(map[string]any{"misconduct": true})
	if again.Retrenchment || !again.Misconduct || lineOf(again.Lines, "RETRENCHMENT") != nil {
		t.Fatalf("a dismissal for misconduct: %+v", again)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/compute", pay, map[string]any{"misconduct": true, "retrenchment": true}), 422, "both")
	// A recomputation without entries keeps them; any entry given replaces them all.
	if kept := compute(map[string]any{}); !kept.Misconduct {
		t.Fatalf("the entries are not kept: %+v", kept)
	}
	if plain := compute(map[string]any{"misconduct": false}); plain.Retrenchment || plain.Misconduct || lineOf(plain.Lines, "RETRENCHMENT") != nil {
		t.Fatalf("a plain termination: %+v", plain)
	}

	// Telangana: the service compensation, or the note that gratuity is paid instead (s.47(5)).
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "TS", "lwfState": nil, "defaultRegime": "new"}), 200, "Telangana")
	ts := compute(map[string]any{})
	sc, note := lineOf(ts.Lines, "SERVICE_COMPENSATION"), lineOf(ts.Lines, "SERVICE_COMPENSATION_NOT_DUE")
	if (sc == nil) == (note == nil) {
		t.Fatalf("Telangana: %+v", ts.Lines)
	}
	if sc != nil && !strings.Contains(sc.Basis, "s.47") {
		t.Errorf("basis %q", sc.Basis)
	}
}
