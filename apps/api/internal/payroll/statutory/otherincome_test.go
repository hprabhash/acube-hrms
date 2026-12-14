package statutory

import "testing"

// IMP-105: income declared outside salary is taxed with it under both regimes, after the
// salary's standard deduction (which applies to salary only).
func TestOtherIncomeIsTaxedWithSalary(t *testing.T) {
	r := Defaults()
	year := day("2026-04-01")
	for _, regime := range []Regime{RegimeNew, RegimeOld} {
		base, err := r.AnnualTax(TaxInput{Regime: regime, GrossSalary: Rupees(1500000), Age: 35, TaxYearStart: year})
		if err != nil {
			t.Fatal(err)
		}
		with, err := r.AnnualTax(TaxInput{Regime: regime, GrossSalary: Rupees(1500000), OtherIncome: Rupees(100000), Age: 35, TaxYearStart: year})
		if err != nil {
			t.Fatal(err)
		}
		if with.Taxable != base.Taxable+Rupees(100000) {
			t.Errorf("%s: taxable %v, want %v", regime, with.Taxable, base.Taxable+Rupees(100000))
		}
		if with.Total <= base.Total {
			t.Errorf("%s: tax %v not above %v", regime, with.Total, base.Total)
		}
		// Other income alone does not use the salary's standard deduction.
		only, err := r.AnnualTax(TaxInput{Regime: regime, OtherIncome: Rupees(100000), Age: 35, TaxYearStart: year})
		if err != nil {
			t.Fatal(err)
		}
		if only.Taxable != Rupees(100000) {
			t.Errorf("%s: other income alone taxable %v", regime, only.Taxable)
		}
	}
}
