package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// lakh is a ₹1,00,000 a month salary: Basic ₹50,000, HRA ₹25,000, Special ₹25,000, with seven
// months already paid this tax year (April to October) in full.
func lakh() Employee {
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(50000)}, {hra, st.Rupees(25000)}, {special, st.Rupees(25000)}}
	e.YTD = YTD{Taxable: st.Rupees(700000), Months: 7, HRA: 7 * st.Rupees(25000), Basic: 7 * st.Rupees(50000)}
	return e
}

// IMP-105: the submitted declaration chooses the regime and, under the old regime, its
// deductions: 80C, home-loan interest and the HRA exemption on the year's rent.
func TestDeclarationOldRegimeDeductions(t *testing.T) {
	s := Settings{Basis: Calendar, Regime: st.RegimeNew}
	e := lakh()
	// Without a declaration, the company's new regime: ₹12,00,000 less ₹75,000 is within the rebate.
	eq(t, "tds, new regime", compute(t, s, e, nov).TDS, Paise(0))

	e.Declaration = &Declaration{Regime: st.RegimeOld, Section80C: st.Rupees(150000), HomeLoanInterest: st.Rupees(200000),
		RentMonthly: st.Rupees(20000), Metro: true}
	l := compute(t, s, e, nov)
	// HRA exemption over the year: least of HRA ₹3,00,000; rent ₹2,40,000 less 10% of Basic
	// ₹6,00,000 = ₹1,80,000; 50% of Basic ₹3,00,000: ₹1,80,000. Taxable ₹12,00,000 − 50,000 −
	// 1,50,000 − 2,00,000 − 1,80,000 = ₹6,20,000: ₹12,500 + 20% of ₹1,20,000 = ₹36,500, cess
	// ₹1,460, ₹37,960 over five months = ₹7,592.
	eq(t, "tds, old regime", l.TDS, st.Rupees(7592))
}

// Other income and a previous employer's income are taxed with the salary; the previous
// employer's tax counts as tax already deducted.
func TestDeclarationOtherIncomeAndPreviousEmployer(t *testing.T) {
	s := Settings{Basis: Calendar, Regime: st.RegimeNew}
	e := lakh()
	e.Declaration = &Declaration{Regime: st.RegimeNew, OtherIncome: st.Rupees(50000), PreviousIncome: st.Rupees(50000), PreviousTDS: st.Rupees(6000)}
	l := compute(t, s, e, nov)
	// ₹12,00,000 − 75,000 + 1,00,000 = ₹12,25,000: slab tax ₹63,750, marginal relief to the
	// ₹25,000 above ₹12,00,000, cess ₹1,000: ₹26,000, less ₹6,000 deducted, over five months.
	eq(t, "tds", l.TDS, st.Rupees(4000))
	eq(t, "projected taxable salary is the salary's", l.ProjectedTaxable, st.Rupees(1200000))
}

// Provident Fund counts towards 80C: earlier months', this month's and the rest of the year's,
// with the previous employer's.
func TestDeclarationCountsProvidentFundIn80C(t *testing.T) {
	s := Settings{Basis: Calendar, PF: true, Regime: st.RegimeOld}
	e := lakh()
	e.YTD.EPF = st.Rupees(21000)
	e.Declaration = &Declaration{Regime: st.RegimeOld, Section80C: st.Rupees(80000), PreviousPF: st.Rupees(4000)}
	l := compute(t, s, e, nov)
	eq(t, "pf", l.PF.Employee, st.Rupees(3000))
	// 80C: ₹80,000 + ₹21,000 + ₹3,000 × 5 + ₹4,000 = ₹1,20,000.
	want, err := st.Defaults().AnnualTax(st.TaxInput{Regime: st.RegimeOld, GrossSalary: st.Rupees(1200000), Age: 0,
		Deductions: st.Deductions{Section80C: st.Rupees(120000)}, TaxYearStart: day("2026-04-01")})
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "tds", l.TDS, st.MonthlyTDS(want.Total, 0, 5))
}

// The HRA exemption covers the months the projection holds: with no earlier pay this tax year
// (payroll started in November), five months, not the year.
func TestDeclarationHRAExemptionCoversProjectedMonths(t *testing.T) {
	s := Settings{Basis: Calendar, Regime: st.RegimeNew}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(100000)}, {hra, st.Rupees(50000)}, {special, st.Rupees(50000)}}
	e.Declaration = &Declaration{Regime: st.RegimeOld, RentMonthly: st.Rupees(40000), Metro: true}
	// Five months: HRA ₹2,50,000; rent ₹2,00,000 less 10% of Basic ₹5,00,000 = ₹1,50,000; half of
	// Basic ₹2,50,000: ₹1,50,000 exempt. ₹10,00,000 − 50,000 − 1,50,000 = ₹8,00,000: ₹12,500 + 20%
	// of ₹3,00,000 = ₹72,500, cess ₹2,900, ₹75,400 over five months = ₹15,080.
	eq(t, "tds", compute(t, s, e, nov).TDS, st.Rupees(15080))
}
