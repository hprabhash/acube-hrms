//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-25d (owner decisions D-17 (7) and D-10; KL-105): a loan for the medical treatment of a specified
// disease has no perquisite but on the part insurance reimbursed; payroll records it with a reason.
// A settlement values the part month to the last working day. Provisional rule; synthetic data.

func benchmark(t *testing.T, e *apitest.Env, pay apitest.Session) {
	t.Helper()
	apitest.Status(t, e.Do(http.MethodPost, versionPath("loan_perquisite", "versions"), pay, map[string]any{
		"effectiveFrom": "2026-11-01", "reason": "SBI's rate entered (test)",
		"rule":   map[string]any{"threshold": "200000.00", "benchmarkPercent": "11.00", "medicalExempt": true},
		"source": map[string]any{"ref": "Example rate (test)", "tag": "P", "alternative": nil}}), 201, "benchmark entered")
}

func TestMedicalLoanPerquisite(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	hrUser := e.User(apitest.TenantA, "z25d-hr@tenant-a.example", "Hema HR")
	a := e.SignIn("Asha@tenant-a.example")
	var loan string
	if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO employee_loans (tenant_id, employee_id, number, kind, principal, months, annual_rate_bp,
		instalment, total_repayable, purpose, rule_from, status, requested_by, decided_by, decided_at, start_period)
		VALUES ($1, $2, 'LN-2026-091', 'loan', 300000, 24, 0, 12500, 300000, 'Treatment', '2026-04-01', 'approved', $3, $3, now(), '2026-12-01')
		RETURNING id::text`, apitest.TenantA, asha, hrUser).Scan(&loan); err != nil {
		t.Fatal(err)
	}
	benchmark(t, e, k.pay)
	terms := func(s apitest.Session, medical bool, insured string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/payroll/loans/"+loan+"/perquisite-terms", s,
			map[string]any{"medical": medical, "insuranceReimbursed": insured, "reason": "Specified disease, letter seen"})
	}
	problem(t, terms(k.pay, false, "100.00"), 422, "validation_failed")
	problem(t, terms(k.pay, true, "300000.01"), 422, "validation_failed")
	apitest.Status(t, terms(a, true, "0.00"), 403, "not the borrower")
	set := apitest.JSON[struct {
		Loan struct {
			PerquisiteTerms *struct {
				Medical                     bool
				InsuranceReimbursed, Reason string
			}
		}
	}](t, terms(k.pay, true, "0.00"), 200)
	if set.Loan.PerquisiteTerms == nil || !set.Loan.PerquisiteTerms.Medical {
		t.Fatalf("terms: %+v", set)
	}

	type detail struct{ LoanPerquisite string }
	dec := k.open("2026-12", "2026-12-30")
	line := func() detail {
		k.compute(dec)
		return apitest.JSON[detail](t, e.Do(http.MethodGet, k.path(dec)+"/lines/"+k.ashaLine(dec).ID, k.fin, nil), 200)
	}
	if d := line(); d.LoanPerquisite != "0.00" {
		t.Fatalf("a medical loan, nothing insured: %+v", d)
	}
	// ₹1,20,000 reimbursed: 11% of it for a month, ₹1,100.
	apitest.Status(t, terms(k.pay, true, "120000.00"), 200, "insured part")
	if d := line(); d.LoanPerquisite != "1100.00" {
		t.Fatalf("the insured part: %+v", d)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'loan.perquisite_terms_set'`); n != 2 {
		t.Fatalf("audited %d times, want 2", n)
	}
}

func TestSettlementPartMonthPerquisite(t *testing.T) {
	e, pay, _, _, _, ids := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	hrUser := e.User(apitest.TenantA, "z25d-hr2@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active')`,
		leela, apitest.TenantA)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Leela Menon', '\x00', '9876', 'HDFC0001234', true)`, apitest.TenantA, leela)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Annual revision"}), 201, "Leela's salary")
	// ₹3,00,000 interest-free from November, nothing recovered yet.
	e.Exec(`INSERT INTO employee_loans (tenant_id, employee_id, number, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose,
		rule_from, status, requested_by, decided_by, decided_at, start_period)
		VALUES ($1, $2, 'LN-2026-092', 'loan', 300000, 24, 0, 12500, 300000, 'House repair', '2026-04-01', 'approved', $3, $3, now(), '2026-11-01')`,
		apitest.TenantA, leela, hrUser)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Relocation', '2026-09-21', '2026-11-20', 60, '2026-11-20', '2026-11-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`,
		leelaExit, apitest.TenantA, leela, hrUser)
	benchmark(t, e, pay)
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": leelaExit, "payDate": "2026-12-16", "earnedLeaveDays": "1"}), 201)
	// ₹3,00,000 at 11% for a month is ₹2,750; to the 20th of 30 days, ₹1,833.33, in taxable pay.
	var perq string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT loan_perquisite::text FROM payroll_run_lines WHERE run_id = $1`, st.RunId).Scan(&perq); err != nil {
		t.Fatal(err)
	}
	if perq != "1833.33" {
		t.Fatalf("the part month's perquisite: %s", perq)
	}
}
