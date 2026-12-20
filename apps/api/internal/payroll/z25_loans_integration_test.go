//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// LOAN-003 and HR-011 (Z-25a, Z-25b; owner decision D-17, 2026-12-20; KL-105): a personal loan's
// interest is on the reducing balance, with a fixed instalment and a schedule the employee sees; early
// repayment charges interest only up to the repayment date; at exit an open balance is deducted in
// the settlement, the rest recorded as owed and HR alerted. Provisional values; synthetic data.

type loanSchedule struct {
	ID, Instalment, Status string
	Schedule               []struct {
		Month                                             int
		Period                                            *string
		Opening, Interest, Principal, Instalment, Closing string
	}
}

func TestLoanOnTheReducingBalance(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	a := e.SignIn("Asha@tenant-a.example")
	hr := e.SignIn("hr@tenant-a.example")
	e.Exec(`UPDATE loan_settings SET personal_loans_enabled = true, loan_min_service_years = 0 WHERE tenant_id = $1`, apitest.TenantA)

	// ₹50,000 at 6% over 12 months: ₹4,303.32 a month, rounded up to ₹4,304; the first month's
	// interest is 0.5% of ₹50,000.
	l := apitest.JSON[loanSchedule](t, e.Do(http.MethodPost, "/api/v1/me/loans", a,
		map[string]any{"kind": "loan", "principal": "50000.00", "months": 12, "purpose": "Medical expense"}), 201)
	if l.Instalment != "4304.00" || len(l.Schedule) != 12 {
		t.Fatalf("requested: %+v", l)
	}
	r := l.Schedule[0]
	if r.Opening != "50000.00" || r.Interest != "250.00" || r.Principal != "4054.00" || r.Instalment != "4304.00" || r.Closing != "45946.00" || r.Period != nil {
		t.Fatalf("first month before approval: %+v", r)
	}
	if last := l.Schedule[11]; last.Closing != "0.00" {
		t.Fatalf("the schedule closes at zero: %+v", last)
	}

	ok := apitest.JSON[payrollLoan](t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+l.ID+"/approve", k.pay, nil), 200)
	if ok.Loan.Status != "active" {
		t.Fatalf("approved: %+v", ok)
	}
	mine := apitest.JSON[struct{ Loans []loanSchedule }](t, e.Do(http.MethodGet, "/api/v1/me/loans", a, nil), 200).Loans
	if len(mine) != 1 || mine[0].Schedule[0].Period == nil || *mine[0].Schedule[0].Period != "2026-12" || *mine[0].Schedule[11].Period != "2027-11" {
		t.Fatalf("the schedule is dated from the first month recovered: %+v", mine)
	}

	dec := k.open("2026-12", "2026-12-30")
	k.compute(dec)
	if line := k.ashaLine(dec); !hasItem(line, "LOAN", "4304.00") {
		t.Fatalf("December recovers the instalment: %+v", line.Items)
	}
	k.approve(dec)
	apitest.Status(t, e.Do(http.MethodPost, k.path(dec)+"/disburse", k.pay, nil), 200, "paid")

	// Settled early in January: the balance after December, ₹45,946, and January's interest on it,
	// ₹229.73; not the interest of the months after (before D-17 the proportional basis owed less).
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+l.ID+"/settle", hr, map[string]any{"reason": "Asked to repay the balance"}), 200, "settle")
	jan := k.open("2027-01", "2027-01-30")
	k.compute(jan)
	if line := k.ashaLine(jan); !hasItem(line, "LOAN", "46175.73") {
		t.Fatalf("January settles the loan: %+v", line.Items)
	}
}

func TestLeaversLoanSettledToTheLastWorkingDay(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	hrUser := e.User(apitest.TenantA, "z25-hr@tenant-a.example", "Hema HR")
	exits := e.User(apitest.TenantA, "exits@tenant-a.example", "Ezhil Exits")
	e.Grant(exits, "exits.manage")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active')`,
		leela, apitest.TenantA)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Leela Menon', '\x00', '9876', 'HDFC0001234', true)`, apitest.TenantA, leela)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Annual revision"}), 201, "Leela's salary")
	// A ₹50,000 loan at 6% over 12 months from November 2026 (₹4,304 a month, ₹51,640 in all), nothing
	// recovered yet.
	e.Exec(`INSERT INTO employee_loans (tenant_id, employee_id, number, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose,
		rule_from, status, requested_by, decided_by, decided_at, start_period)
		VALUES ($1, $2, 'LN-2026-088', 'loan', 50000, 12, 600, 4304, 51640, 'Medical expense', '2026-04-01', 'approved', $3, $3, now(), '2026-11-01')`,
		apitest.TenantA, leela, hrUser)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Relocation', '2026-09-21', '2026-11-20', 60, '2026-11-20', '2026-11-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`,
		leelaExit, apitest.TenantA, leela, hrUser)
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": leelaExit, "payDate": "2026-12-16", "earnedLeaveDays": "1"}), 201)

	// The LWD is the 20th of a 30-day month: two thirds of the month's interest, ₹166.67, on ₹50,000.
	var recovered, owed int64
	if l := lineOf(st.Lines, "LOAN"); l != nil {
		recovered = paiseOf(t, l.Value)
	}
	if l := lineOf(st.Lines, "RECEIVABLE_LOAN"); l != nil {
		owed = paiseOf(t, l.Value)
	}
	if recovered+owed != 5016667 || owed == 0 {
		t.Fatalf("the loan to the LWD: recovered %d, owed %d: %+v", recovered, owed, st.Lines)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "approve")
	// Those who manage exits are alerted to recover the rest; the title carries no amount.
	e.WantNotified("settlement.loan_owed", "exits@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'settlement.loan_owed' AND title ~ '[0-9]'`) != 0 {
		t.Fatal("no amount in the title")
	}
}

// Z-25c (owner decision D-17 (7), D-10; KL-105): the perquisite of a cheap loan is taxed in the run,
// not paid, and is valued only once payroll or the adviser enters the benchmark rate.
func TestLoanPerquisiteInTheRun(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	hrUser := e.User(apitest.TenantA, "z25c-hr@tenant-a.example", "Hema HR")
	// ₹3,00,000 interest-free over 24 months from December 2026.
	e.Exec(`INSERT INTO employee_loans (tenant_id, employee_id, number, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose,
		rule_from, status, requested_by, decided_by, decided_at, start_period)
		VALUES ($1, $2, 'LN-2026-090', 'loan', 300000, 24, 0, 12500, 300000, 'House repair', '2026-04-01', 'approved', $3, $3, now(), '2026-12-01')`,
		apitest.TenantA, asha, hrUser)
	type detail struct{ Taxable, LoanPerquisite string }
	dec := k.open("2026-12", "2026-12-30")
	line := func() detail {
		return apitest.JSON[detail](t, e.Do(http.MethodGet, k.path(dec)+"/lines/"+k.ashaLine(dec).ID, k.fin, nil), 200)
	}
	k.compute(dec)
	before := line()
	if before.LoanPerquisite != "0.00" {
		t.Fatalf("no benchmark rate entered, no perquisite: %+v", before)
	}

	apitest.Status(t, e.Do(http.MethodPost, versionPath("loan_perquisite", "versions"), k.pay, map[string]any{
		"effectiveFrom": "2026-12-01", "reason": "SBI's rate entered (test)",
		// Z-25d made medicalExempt a required part of the rule.
		"rule":   map[string]any{"threshold": "200000.00", "benchmarkPercent": "11.00", "medicalExempt": true},
		"source": map[string]any{"ref": "Example rate (test)", "tag": "P", "alternative": nil}}), 201, "benchmark entered")
	k.compute(dec)
	after := line()
	// ₹3,00,000 at 11% for a month: ₹2,750, in taxable pay.
	if after.LoanPerquisite != "2750.00" || paiseOf(t, after.Taxable)-paiseOf(t, before.Taxable) != 275000 {
		t.Fatalf("perquisite: before %+v, after %+v", before, after)
	}
	if l := k.ashaLine(dec); hasItem(l, "PERQ", "2750.00") || len(l.Items) == 0 {
		t.Fatalf("the perquisite is not a pay item: %+v", l.Items)
	}
}
