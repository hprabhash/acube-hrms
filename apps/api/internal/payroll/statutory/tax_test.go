package statutory

import "testing"

func tax(t *testing.T, r Regime, gross Paise, ded Deductions, age int) TaxResult {
	t.Helper()
	res, err := Defaults().AnnualTax(TaxInput{Regime: r, GrossSalary: gross, Deductions: ded, Age: age, TaxYearStart: day("2026-04-01")})
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestNewRegime(t *testing.T) {
	// 15,75,000 less 75,000 standard deduction: 5% of 4L + 10% of 4L + 15% of 3L, plus 4% cess.
	r := tax(t, RegimeNew, Rupees(1575000), Deductions{}, 35)
	eq(t, "taxable", r.Taxable, Rupees(1500000))
	eq(t, "slab tax", r.SlabTax, Rupees(105000))
	eq(t, "cess", r.Cess, Rupees(4200))
	eq(t, "total", r.Total, Rupees(109200))
	// Old-regime deductions are ignored under the new regime.
	r = tax(t, RegimeNew, Rupees(1575000), Deductions{Section80C: Rupees(150000)}, 35)
	eq(t, "taxable ignores 80C", r.Taxable, Rupees(1500000))
}

func TestNewRegimeRebateAndMarginalRelief(t *testing.T) {
	r := tax(t, RegimeNew, Rupees(1275000), Deductions{}, 35)
	eq(t, "taxable", r.Taxable, Rupees(1200000))
	eq(t, "rebate", r.Rebate, Rupees(60000))
	eq(t, "total at 12L", r.Total, 0)
	// 12,10,000: tax 61,500 is relieved down to the 10,000 earned above 12L.
	r = tax(t, RegimeNew, Rupees(1285000), Deductions{}, 35)
	eq(t, "tax after relief", r.SlabTax-r.Rebate, Rupees(10000))
	eq(t, "total", r.Total, Rupees(10400))
}

func TestOldRegime(t *testing.T) {
	r := tax(t, RegimeOld, Rupees(1050000), Deductions{}, 35)
	eq(t, "taxable", r.Taxable, Rupees(1000000))
	eq(t, "total", r.Total, Rupees(117000))
	// Rebate up to 5L.
	r = tax(t, RegimeOld, Rupees(700000), Deductions{Section80C: Rupees(150000)}, 35)
	eq(t, "taxable", r.Taxable, Rupees(500000))
	eq(t, "total", r.Total, 0)
	// Deductions are capped.
	r = tax(t, RegimeOld, Rupees(2050000), Deductions{Section80C: Rupees(400000), HomeLoanInterest: Rupees(300000), HRAExempt: Rupees(100000)}, 35)
	eq(t, "taxable", r.Taxable, Rupees(2050000-50000-150000-200000-100000))
	// Seniors start at 3L.
	r = tax(t, RegimeOld, Rupees(650000), Deductions{}, 65)
	eq(t, "senior slab tax", r.SlabTax, Rupees(20000+10000))
}

func TestSurchargeWithMarginalRelief(t *testing.T) {
	r := tax(t, RegimeNew, Rupees(6075000), Deductions{}, 40)
	eq(t, "slab tax", r.SlabTax, Rupees(1380000))
	eq(t, "surcharge", r.Surcharge, Rupees(138000))
	eq(t, "total", r.Total, Rupees(1578720))
	// Just above 50L the surcharge is limited to the income above the threshold.
	r = tax(t, RegimeNew, Rupees(5085000), Deductions{}, 40)
	eq(t, "slab tax", r.SlabTax, Rupees(1083000))
	eq(t, "surcharge", r.Surcharge, Rupees(7000))
	eq(t, "total", r.Total, Rupees(1133600))
	// The new regime caps the surcharge at 25%.
	r = tax(t, RegimeNew, Rupees(60075000), Deductions{}, 40)
	if r.SurchargeRate != 2500 {
		t.Errorf("surcharge rate %d, want 2500 bp", r.SurchargeRate)
	}
}

func TestMonthlyTDS(t *testing.T) {
	eq(t, "spread", MonthlyTDS(Rupees(109200), Rupees(27300), 9), Rupees(9100))
	eq(t, "over-deducted", MonthlyTDS(Rupees(10000), Rupees(12000), 3), 0)
	eq(t, "last month", MonthlyTDS(Rupees(10000), Rupees(9000), 0), Rupees(1000))
	eq(t, "rounded", MonthlyTDS(Rupees(10000), 0, 3), Rupees(3333))
}

func TestHRAExemptionIsTheLeastOfThree(t *testing.T) {
	// Salary 6,00,000; HRA 2,40,000; rent 2,00,000: rent less 10% is 1,40,000.
	eq(t, "rent-bound", HRAExemption(Rupees(240000), Rupees(200000), Rupees(600000), true), Rupees(140000))
	// Non-metro 40% of salary binds.
	eq(t, "salary-bound", HRAExemption(Rupees(300000), Rupees(400000), Rupees(600000), false), Rupees(240000))
	eq(t, "HRA-bound", HRAExemption(Rupees(100000), Rupees(400000), Rupees(600000), true), Rupees(100000))
	eq(t, "rent below 10%", HRAExemption(Rupees(100000), Rupees(50000), Rupees(600000), true), 0)
}
