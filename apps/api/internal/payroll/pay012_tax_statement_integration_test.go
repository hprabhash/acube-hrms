//go:build integration

package payroll_test

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type taxStatement struct {
	TaxYear                                                  int
	Regime                                                   string
	RegimeDeclared                                           bool
	GrossSalary, OtherIncome, HraExempt, ProfessionalTax     string
	StandardDeduction, ChapterVIA, HomeLoanInterest, Taxable string
	SlabTax, Rebate, Surcharge, Cess, NetTax, TaxDeducted    string
	PerMonth, TaxDue                                         string
	MonthsLeft                                               int
	PreviousEmployment                                       struct{ Salary, TaxDeducted string }
	Months                                                   []struct {
		Period, Tds string
		Deducted    bool
	}
}

func rupees(t *testing.T, s string) float64 {
	t.Helper()
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		t.Fatalf("not rupees: %q", s)
	}
	return f
}

// PAY-012 (IMP-385): the tax statement is the estimate's computation under the declared regime,
// step by step, with the TDS deducted so far and the months left. Fictional people.
func TestTaxStatement(t *testing.T) {
	e, pay, chk, _, a, _ := runSetup(t, "1200000.00")
	const url = "/api/v1/me/tax-statement?taxYear=2026"
	problem(t, e.Do(http.MethodGet, url, chk, nil), 409, "no_employee_record")

	// No declaration: the new regime by default.
	s := apitest.JSON[taxStatement](t, e.Do(http.MethodGet, url, a, nil), 200)
	if s.Regime != "new" || s.RegimeDeclared || s.GrossSalary != "1200000.00" || s.StandardDeduction != "75000.00" || s.Taxable != "1125000.00" || s.ChapterVIA != "0.00" {
		t.Fatalf("by default: %+v", s)
	}

	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "saved")
	x := apitest.JSON[taxEstimate](t, e.Do(http.MethodGet, "/api/v1/me/tax-declaration/estimate?taxYear=2026", a, nil), 200)
	s = apitest.JSON[taxStatement](t, e.Do(http.MethodGet, url, a, nil), 200)
	// Old: ₹12,00,000 + ₹10,00,000 earlier − 50,000 − 1,00,000 − 2,40,000 = ₹18,10,000, as the estimate.
	if s.Regime != "old" || !s.RegimeDeclared || s.GrossSalary != "2200000.00" || s.HraExempt != "240000.00" || s.StandardDeduction != "50000.00" ||
		s.ChapterVIA != "100000.00" || s.Taxable != x.Old.Taxable || s.NetTax != x.Old.Tax {
		t.Fatalf("the declared regime, as the estimate: %+v (estimate %+v)", s, x.Old)
	}
	if s.PreviousEmployment.Salary != "1000000.00" || s.PreviousEmployment.TaxDeducted != "100000.00" || s.TaxDeducted != "0.00" {
		t.Fatalf("the previous employer and no payroll yet: %+v", s)
	}
	// The steps: slab tax less rebate, with surcharge and cess, is the net tax (rounded).
	if got := rupees(t, s.SlabTax) - rupees(t, s.Rebate) + rupees(t, s.Surcharge) + rupees(t, s.Cess); got < rupees(t, s.NetTax)-1 || got > rupees(t, s.NetTax)+1 {
		t.Fatalf("steps %.2f, net %s", got, s.NetTax)
	}
	// What is due: net less the previous employer's TDS, spread over the months left.
	if s.TaxDue != strconv.FormatFloat(rupees(t, s.NetTax)-100000, 'f', 2, 64) {
		t.Fatalf("due: %+v", s)
	}
	if len(s.Months) != 12 || s.Months[0].Period != "2026-04" || s.Months[11].Period != "2027-03" {
		t.Fatalf("April to March: %+v", s.Months)
	}
	left := 0
	for _, m := range s.Months {
		if m.Deducted {
			t.Fatalf("no payroll was disbursed: %+v", m)
		}
		if m.Tds != "0.00" {
			left++
		}
	}
	if left != s.MonthsLeft || s.MonthsLeft < 1 {
		t.Fatalf("months left %d, %d projected", s.MonthsLeft, left)
	}
	if p := rupees(t, s.PerMonth) * float64(s.MonthsLeft); p < rupees(t, s.TaxDue)-float64(s.MonthsLeft) || p > rupees(t, s.TaxDue)+float64(s.MonthsLeft) {
		t.Fatalf("per month %s over %d months for %s", s.PerMonth, s.MonthsLeft, s.TaxDue)
	}

	// April's payroll, disbursed: its TDS is deducted, and the tax due is the net tax less it and the
	// previous employer's. (April's Provident Fund now counts towards 80C, so the net tax moves too.)
	givePAN(e, asha, "1234A", "operative")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submitted")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-04", "payDate": "2026-04-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/compute", pay, nil), 200, "April")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/approve", chk, nil), 200, "April approved")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/disburse", pay, nil), 200, "April paid")
	line := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+run.ID+"/lines", pay, nil), 200).Data, "ATS-000001")
	s = apitest.JSON[taxStatement](t, e.Do(http.MethodGet, url, a, nil), 200)
	if rupees(t, line.Tds) <= 0 || s.TaxDeducted != line.Tds || !s.Months[0].Deducted || s.Months[0].Tds != line.Tds || rupees(t, s.TaxDue) != rupees(t, s.NetTax)-100000-rupees(t, line.Tds) {
		t.Fatalf("April deducted %s: %+v", line.Tds, s)
	}
}
