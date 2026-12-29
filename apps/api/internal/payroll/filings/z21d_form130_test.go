package filings

import (
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-21d (KL-156, F4 and F5 of the 2026-12-17 research): the draft names the period of employment in the
// tax year and the employee's address, and Part C follows the form's order (secondary sources): salary,
// its exemptions and deductions, income under the head Salaries, other heads, gross total income, the
// Chapter VIII deductions, total income, tax.
func TestForm130PeriodAddressAndOrder(t *testing.T) {
	in := form130Input()
	in.Regime = statutory.RegimeOld
	in.EmployedFrom = time.Date(2026, 6, 15, 0, 0, 0, 0, time.UTC)
	in.EmployedTo = time.Date(2027, 3, 31, 0, 0, 0, 0, time.UTC)
	in.EmployeeAddress = []string{"12 Lake Road", "Bengaluru 560001"}
	in.HRAExempt, in.HomeLoanInterest, in.OtherIncome, in.Section80C = rs(60000), rs(250000), rs(20000), rs(50000)
	c, err := ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	// 12,00,000 less 50,000 standard, 2,500 PT and 60,000 HRA: 10,87,500 under Salaries; plus 20,000 other,
	// less the home loan within 2,00,000: 9,07,500 gross total; less section 123 (80C) 71,600 (50,000 and
	// PF 21,600): 8,35,900 total income.
	if c.SalaryIncome != rs(1087500) || c.HomeLoanAllowed != rs(200000) || c.GrossTotal != rs(907500) || c.Tax.Taxable != rs(835900) {
		t.Fatalf("subtotals: salaries %s, home loan %s, gross total %s, total %s", c.SalaryIncome, c.HomeLoanAllowed, c.GrossTotal, c.Tax.Taxable)
	}
	s := string(plain(Form130PDF(in, c, time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)).Content))
	for _, want := range []string{"Period of employment", "15 Jun 2026 to 31 Mar 2027", "Address of the employee", "12 Lake Road, Bengaluru 560001"} {
		if !strings.Contains(s, want) {
			t.Fatalf("the draft lacks %q", want)
		}
	}
	order := []string{"Gross salary paid by this employer", "Less: house rent allowance exempt", "Less: standard deduction",
		"Less: professional tax paid", "Income chargeable under the head Salaries", "Add: income from other sources declared",
		"Less: interest on a home loan", "Gross total income", "section 123", "Total income", "Tax on total income"}
	at := -1
	for _, w := range order {
		i := strings.Index(s, w)
		if i < 0 || i < at {
			t.Fatalf("%q is missing or out of order (at %d, after %d)", w, i, at)
		}
		at = i
	}
	// The new regime: no exemptions or Chapter VIII rows.
	in.Regime = statutory.RegimeNew
	if c, err = ComputeForm130(statutory.Defaults(), in); err != nil || c.SalaryIncome != rs(1125000) || c.GrossTotal != rs(1145000) {
		t.Fatalf("new regime %+v %v", c, err)
	}
}
