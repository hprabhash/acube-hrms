package statutory

import "testing"

// Salary TDS without a valid PAN (IMP-096): CBDT Circular 08/2013 para 4.8.1 on s.206AA.
func TestNoPANTax(t *testing.T) {
	r := Defaults()
	year := day("2026-04-01")
	annual := func(gross Paise) TaxResult {
		t.Helper()
		res, err := r.AnnualTax(TaxInput{Regime: RegimeNew, GrossSalary: gross, Age: 35, TaxYearStart: year})
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	noPAN := func(res TaxResult) Paise {
		t.Helper()
		got, v, err := r.NoPANTax(res, year)
		if err != nil {
			t.Fatal(err)
		}
		if v.Source.Ref == "" || v.Source.Tag == "" {
			t.Fatalf("no source recorded: %+v", v)
		}
		return got
	}

	// Below the taxable limit (the rebate leaves no tax): nothing is deducted.
	eq(t, "below the limit", noPAN(annual(Rupees(1275000))), 0)

	// Taxable 20,00,000: the tax at the rates in force is 2,00,000 + 4% cess = 2,08,000, an
	// average below 20%, so 20% of the total income, without cess: 4,00,000.
	res := annual(Rupees(2075000))
	eq(t, "rates in force", res.Total, Rupees(208000))
	eq(t, "twenty per cent", noPAN(res), Rupees(400000))

	// Taxable 1 crore: the average rate is above 20%, so the tax at the rates in force stands.
	res = annual(Rupees(10075000))
	if res.Total <= Rupees(2000000) {
		t.Fatalf("expected an average above 20%%, got %s", res.Total)
	}
	eq(t, "average above twenty", noPAN(res), res.Total)

	// The rule is versioned: none before its first version.
	if _, _, err := r.NoPANTax(res, day("2020-04-01")); err == nil {
		t.Fatal("a date before any version must be refused")
	}
}
