//go:build integration

package payroll_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-193 (review of IMP-191/192): the PF ceiling per member per wage month across the month's runs,
// the off-cycle run's professional tax projection, and the pre-00087 fallbacks. Fictional data.

// kiran joins in January 2025 (fictional).
const kiran = "00000000-0000-7000-8000-00000000c193"

// pfCols are a run line's PF columns.
var pfCols = []string{"pf_wages", "pf_eps_wages", "pf_edli_wages", "pf_employee", "pf_employer_epf", "pf_eps", "pf_edli", "pf_admin"}

// pfOf is one PF column of a person's line in a run, in paise; -1 when there is no line.
func pfOf(e *apitest.Env, run, emp, col string) int {
	return e.Count(`SELECT coalesce((SELECT (`+col+` * 100)::int FROM payroll_run_lines WHERE run_id = $1 AND employee_id = $2), -1)`, run, emp)
}

// monthPF is a PF column summed over a person's lines in the month's approved runs, in paise.
func monthPF(e *apitest.Env, emp, period, col string) int {
	return e.Count(`SELECT coalesce(sum(l.`+col+` * 100), 0)::int FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		WHERE l.employee_id = $1 AND r.period = $2::date AND r.status IN ('approved', 'disbursed')`, emp, period)
}

// M1: a member already at the ceiling in the month's regular run is charged no more PF, EPS or EDLI on
// an off-cycle run's wage-class pay, and is not in its ECR; a member below it is charged the headroom
// only; an off-cycle run approved before the monthly run leaves the monthly run the headroom, and a
// monthly run computed before then is computed again before approval.
func TestPFCeilingPerMemberPerMonth(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000919', 'Kiran', 'Rao', '2025-01-06', 'active')`, kiran, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+kiran+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Annual revision"}), 201, "Kiran's salary")
	for _, x := range []string{asha, kiran} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, x)
	}
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	for id, uan := range map[string]string{asha: "100100100101", kiran: "100100109193"} {
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+id+"/statutory-numbers", bank, map[string]any{"uan": uan, "esiIpNumber": nil}), 200, "UAN")
	}
	open := func(body map[string]any) string {
		t.Helper()
		return apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, body), 201).ID
	}
	compute := func(run string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/compute", pay, nil), 200, "compute")
	}
	approve := func(run string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/approve", chk, nil), 200, "approve")
	}
	basic := func(run, emp, value string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/variable", pay,
			map[string]any{"employeeId": emp, "componentId": ids["BASIC"], "value": value, "note": "Basic arrears"}), 201, "basic arrears")
	}

	// November's monthly run: Asha at the ceiling, Kiran below it.
	nov := open(map[string]any{"period": "2026-11", "payDate": "2026-11-30"})
	compute(nov)
	approve(nov)
	if got := pfOf(e, nov, asha, "pf_wages"); got != 2500000 {
		t.Fatalf("Asha's November PF wages %d, want the ceiling", got)
	}
	kiranNov := pfOf(e, nov, kiran, "pf_wages")
	if kiranNov < 500000 || kiranNov >= 2500000 {
		t.Fatalf("Kiran's November PF wages %d: the fixture should be below the ceiling with ₹5,000 or more", kiranNov)
	}
	head := 2500000 - kiranNov

	// An off-cycle run of November pays both basic arrears.
	oc := open(map[string]any{"period": "2026-11", "payDate": "2026-11-28", "kind": "off_cycle", "label": "Basic arrears"})
	basic(oc, asha, "10000.00")
	basic(oc, kiran, "20000.00")
	compute(oc)
	for _, col := range pfCols {
		if got := pfOf(e, oc, asha, col); got != 0 {
			t.Errorf("Asha, at the ceiling already: %s %d, want 0", col, got)
		}
	}
	if n := e.Count(`SELECT count(*) FROM payroll_run_line_items i JOIN payroll_run_lines l ON l.tenant_id = i.tenant_id AND l.id = i.line_id
		WHERE l.run_id = $1 AND l.employee_id = $2 AND i.code = 'EPF'`, oc, asha); n != 0 {
		t.Errorf("Asha's off-cycle line has an EPF item")
	}
	for _, col := range []string{"pf_wages", "pf_eps_wages", "pf_edli_wages"} {
		if got := pfOf(e, oc, kiran, col); got != head {
			t.Errorf("Kiran, the headroom: %s %d, want %d", col, got, head)
		}
	}
	approve(oc)
	for _, emp := range []string{asha, kiran} {
		for _, col := range []string{"pf_wages", "pf_eps_wages", "pf_edli_wages"} {
			if got := monthPF(e, emp, "2026-11-01", col); got != 2500000 {
				t.Errorf("%s November %s %d over the month's runs, want the ceiling", emp, col, got)
			}
		}
	}
	f := apitest.JSON[statutoryFile](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/ecr", pay, nil), 200)
	if strings.Contains(string(f.Content), "100100100101") {
		t.Errorf("Asha is in the off-cycle run's ECR: %q", f.Content)
	}
	if l := ecrLine(t, f, "100100109193"); l[3] != fmt.Sprint(head/100) || l[4] != l[3] || l[5] != l[3] {
		t.Errorf("Kiran's off-cycle ECR line: %q, want wages %d", l, head/100)
	}

	// A second off-cycle run in November: nothing is left for Kiran.
	oc2 := open(map[string]any{"period": "2026-11", "payDate": "2026-11-29", "kind": "off_cycle", "label": "More arrears"})
	basic(oc2, kiran, "5000.00")
	compute(oc2)
	if got := pfOf(e, oc2, kiran, "pf_wages"); got != 0 {
		t.Errorf("Kiran's second off-cycle PF wages %d, want 0", got)
	}

	// December: the monthly run is computed, then an off-cycle run is approved first. The monthly run
	// is computed again before approval and takes only what the off-cycle run left.
	dec := open(map[string]any{"period": "2026-12", "payDate": "2026-12-31"})
	compute(dec)
	decOc := open(map[string]any{"period": "2026-12", "payDate": "2026-12-10", "kind": "off_cycle", "label": "Basic arrears"})
	basic(decOc, kiran, "20000.00")
	compute(decOc)
	approve(decOc)
	if got := pfOf(e, decOc, kiran, "pf_wages"); got != 2000000 {
		t.Fatalf("Kiran's December off-cycle PF wages %d, want 2000000", got)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+dec+"/approve", chk, nil), 409, "inputs_changed")
	compute(dec)
	approve(dec)
	if got := pfOf(e, dec, kiran, "pf_wages"); got != 500000 {
		t.Errorf("Kiran's December monthly PF wages %d, want the ₹5,000 left", got)
	}
	if got := pfOf(e, dec, kiran, "pf_employee"); got != 60000 {
		t.Errorf("Kiran's December monthly employee PF %d, want ₹600", got)
	}
	if got := monthPF(e, kiran, "2026-12-01", "pf_wages"); got != 2500000 {
		t.Errorf("Kiran's December PF wages over the month's runs %d, want the ceiling", got)
	}
	if got := pfOf(e, dec, asha, "pf_wages"); got != 2500000 {
		t.Errorf("Asha's December PF wages %d, want the ceiling (no off-cycle pay)", got)
	}
}

// M1, the settlement: an approved off-cycle run of the final month charged PF on the ceiling already, so
// the settlement charges none on the final month's salary.
func TestSettlementPFAfterAnOffCycleRun(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "st-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Higher studies', '2026-09-21', '2026-11-20', 60, '2026-11-20', '2026-11-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`,
		ashaExit, apitest.TenantA, asha, hrUser)

	oc := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay,
		map[string]any{"period": "2026-11", "payDate": "2026-11-15", "kind": "off_cycle", "label": "Basic arrears"}), 201).ID
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/variable", pay,
		map[string]any{"employeeId": asha, "componentId": ids["BASIC"], "value": "30000.00", "note": "Basic arrears"}), 201, "basic arrears")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/compute", pay, nil), 200, "compute")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/approve", chk, nil), 200, "approve")
	if got := pfOf(e, oc, asha, "pf_wages"); got != 2500000 {
		t.Fatalf("the off-cycle run's PF wages %d, want the ceiling", got)
	}

	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "earnedLeaveDays": "0"}), 201)
	if lineOf(st.Lines, "BASIC") == nil {
		t.Fatalf("the settlement pays November's salary: %+v", st.Lines)
	}
	if l := lineOf(st.Lines, "EPF"); l != nil {
		t.Errorf("an EPF line on a month already at the ceiling: %+v", l)
	}
	for _, col := range pfCols {
		if got := pfOf(e, st.RunId, asha, col); got != 0 {
			t.Errorf("the settlement's line: %s %d, want 0", col, got)
		}
	}
}

// L1: an off-cycle run reads the employee's gender, so a state's women's table applies to the
// professional tax its TDS projection deducts, and counts the month's PT while the month's regular run
// is not approved. Maharashtra, old regime, ₹20,000 a month: a woman pays no PT, others ₹200 (February
// ₹300). Projection November to March: ₹1,00,000; a ₹4,51,000 award. A woman: ₹5,01,000 taxable, above
// the ₹5,00,000 rebate limit: ₹12,700 + cess ₹508 = ₹13,208. Anyone else: ₹1,100 of PT (November's ₹200
// included), ₹4,99,900 taxable, within the rebate: nothing.
func TestOffCycleProfessionalTaxProjection(t *testing.T) {
	e, pay, _, _, _, ids := runSetup(t, "240000.00")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "MH", "lwfState": nil, "defaultRegime": "old"}), 200, "Maharashtra, old regime")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	givePAN(e, asha, "3412K", "operative")
	oc := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay,
		map[string]any{"period": "2026-11", "payDate": "2026-11-15", "kind": "off_cycle", "label": "Award"}), 201).ID
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/variable", pay,
		map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "451000.00", "note": "Award"}), 201, "award")
	tds := func(what string) string {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/compute", pay, nil), 200, what)
		return findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+oc+"/lines", pay, nil), 200).Data, "ATS-000001").Tds
	}
	e.Exec(`UPDATE employees SET gender = 'female' WHERE id = $1`, asha)
	if got := tds("a woman"); got != "13208.00" {
		t.Errorf("a woman: TDS %s, want 13208.00", got)
	}
	e.Exec(`UPDATE employees SET gender = 'other' WHERE id = $1`, asha)
	if got := tds("other"); got != "0.00" {
		t.Errorf("other: TDS %s, want 0.00", got)
	}
}

// The review of IMP-193 (M1): in a half-yearly state an off-cycle run reads the half-year's gross, so
// the month's professional tax it projects is on the half-year's income. Chennai, old regime, ₹20,000 a
// month; October to February approved, March's monthly run not. The half-year's income ₹1,20,000 pays
// ₹1,250 in March (₹20,000 alone pays nothing). Taxable for the year ₹1,20,000 + a ₹4,31,000 award
// - ₹50,000 standard deduction - ₹1,250 PT = ₹4,99,750, within the rebate: no TDS. Without the
// half-year's gross it would be ₹5,01,000: ₹12,700 + cess ₹508 = ₹13,208.
func TestOffCycleHalfYearlyProfessionalTax(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "240000.00")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 28, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "TN-CHENNAI", "lwfState": nil, "defaultRegime": "old"}), 200, "Chennai, old regime")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	givePAN(e, asha, "3412K", "operative")
	for _, m := range []string{"2026-10", "2026-11", "2026-12", "2027-01", "2027-02"} {
		run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": m, "payDate": m + "-28"}), 201).ID
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/compute", pay, nil), 200, "compute "+m)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/approve", chk, nil), 200, "approve "+m)
	}
	if got := e.Count(`SELECT (sum(l.gross - l.reimbursed) * 100)::int FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		WHERE l.employee_id = $1 AND r.status = 'approved'`, asha); got != 10000000 {
		t.Fatalf("the half-year's gross so far %d, want ₹1,00,000", got)
	}
	oc := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay,
		map[string]any{"period": "2027-03", "payDate": "2027-03-15", "kind": "off_cycle", "label": "Award"}), 201).ID
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/variable", pay,
		map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "431000.00", "note": "Award"}), 201, "award")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oc+"/compute", pay, nil), 200, "compute the award")
	if got := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+oc+"/lines", pay, nil), 200).Data, "ATS-000001").Tds; got != "0.00" {
		t.Errorf("TDS %s, want 0.00 (March's PT on the half-year's ₹1,20,000)", got)
	}
}

// L2: a member who first joined EPF exactly on the cutoff (1 September 2014) may be recorded as joined
// above the ceiling; and lines approved before migration 00087 (no EPS or EDLI wages kept) are read with
// their fallback by the ECR (loadApprovedRun) and by a settlement netting the month they paid (paidMonth).
func TestEPSCutoffDayAndLinesApprovedBefore00087(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	hrUser := e.User(apitest.TenantA, "st-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active')`,
		leela, apitest.TenantA)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Leela Menon', '\x00', '9876', 'HDFC0001234', true), ($1, $3, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, leela, asha)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "600000.00", "structureId": runStructure(t, e, pay), "reason": "Annual revision"}), 201, "Leela's salary")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Relocation', '2026-08-21', '2026-10-20', 60, '2026-10-20', '2026-10-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`,
		leelaExit, apitest.TenantA, leela, hrUser)

	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	put := func(id string, body map[string]any) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+id+"/statutory-numbers", bank, body), 200, "statutory numbers")
	}
	// The cutoff day itself is on or after the cutoff.
	put(asha, map[string]any{"uan": "100100100101", "esiIpNumber": nil, "epsMember": false, "epsExclusion": "joined_above_ceiling", "epfFirstJoinedOn": "2014-09-01"})
	put(payEmployee, map[string]any{"uan": "100100100177", "esiIpNumber": nil})

	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-30"}), 201).ID
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct+"/compute", pay, nil), 200, "compute October")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct+"/approve", chk, nil), 200, "approve October")

	// As a line approved before 00087: no EPS or EDLI wages (only a direct write could do this now).
	for _, s := range []string{
		"ALTER TABLE payroll_run_lines DISABLE TRIGGER payroll_run_lines_guard",
		"UPDATE payroll_run_lines SET pf_eps_wages = NULL, pf_edli_wages = NULL WHERE run_id = '" + oct + "'",
		"ALTER TABLE payroll_run_lines ENABLE TRIGGER payroll_run_lines_guard",
	} {
		e.Exec(s)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_run_lines WHERE run_id = $1 AND pf_eps_wages IS NULL AND pf_edli_wages IS NULL`, oct); n < 3 {
		t.Fatalf("lines without EPS and EDLI wages: %d", n)
	}

	// The ECR falls back to what it printed then: EPS wages the PF wages where EPS was charged, else 0;
	// EDLI wages the PF wages. Fields: 3 EPF wages, 4 EPS wages, 5 EDLI wages, 7 EPS.
	f := apitest.JSON[statutoryFile](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct+"/ecr", pay, nil), 200)
	if l := ecrLine(t, f, "100100100177"); l[7] == "0" || l[4] != l[3] || l[5] != l[3] {
		t.Errorf("Pavithra, in EPS: %q", l)
	}
	if l := ecrLine(t, f, "100100100101"); l[7] != "0" || l[4] != "0" || l[5] != l[3] {
		t.Errorf("Asha, outside EPS: %q", l)
	}

	// The settlement nets the month the October run paid, read with the same fallback.
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": leelaExit, "payDate": "2026-12-16", "earnedLeaveDays": "5"}), 201)
	if st.MonthPaidByRun == nil || *st.MonthPaidByRun != oct || lineOf(st.Lines, "EPF") != nil || lineOf(st.Lines, "FINAL_MONTH_PAID") == nil {
		t.Fatalf("Leela's settlement: %+v", st)
	}
	for _, col := range []string{"pf_wages", "pf_eps_wages", "pf_edli_wages", "pf_eps"} {
		if got := pfOf(e, st.RunId, leela, col); got != 0 {
			t.Errorf("Leela's settlement line: %s %d, want 0", col, got)
		}
	}
}
