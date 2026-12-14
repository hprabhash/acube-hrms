package statutory

import "time"

// Rules holds every version of every statutory rule.
type Rules struct {
	PFRules       []PFRule
	ESIRules      []ESIRule
	PTRules       []PTRule
	LWFRules      []LWFRule
	GratuityRules []GratuityRule
	BonusRules    []BonusRule
	TaxRules      []TaxRule
	NoPANRules    []NoPANRule
}

func d(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return t
}

func v(from, ref string, tag Tag, alt ...string) Version {
	src := Source{Ref: ref, Tag: tag}
	if len(alt) > 0 {
		src.Alternative = alt[0]
	}
	return Version{EffectiveFrom: d(from), Source: src}
}

// Defaults returns the PROVISIONAL default rule sets researched on 2026-12-12
// (.project/implementation/PAYROLL_STATUTORY_SOURCES.md). They are not approved by the
// owner, and no compliance is claimed. A tenant's own versions are stored in the database.
func Defaults() *Rules {
	return &Rules{
		PFRules: []PFRule{
			{
				Version: v("2025-11-21", "Code on Social Security, 2020 in force (PIB factsheet 22 Nov 2025); ceiling 15,000 and rates unchanged (secondary)", TagSecondary),
				Ceiling: Rupees(15000), EmployeeBP: 1200, EmployerBP: 1200, EPSBP: 833, EDLIBP: 50, AdminBP: 50, AdminMinimum: Rupees(500),
			},
			{
				Version: v("2026-09-17", "S.O. 5109(E), 17 Sep 2026: wage ceiling 25,000 (secondary; Gazette text to be verified)", TagSecondary),
				Ceiling: Rupees(25000), EmployeeBP: 1200, EmployerBP: 1200, EPSBP: 833, EDLIBP: 50, AdminBP: 50, AdminMinimum: Rupees(500),
			},
		},
		ESIRules: []ESIRule{{
			Version: v("2025-11-21", "ESI rates from 1 Jul 2019; ceiling 21,000 (25,000 for persons with disability), re-notified under the Code (secondary)", TagSecondary),
			Ceiling: Rupees(21000), DisabledCeiling: Rupees(25000), EmployeeBP: 75, EmployerBP: 325,
		}},
		PTRules: []PTRule{
			{
				Version: v("2023-04-01", "MahaGST rate schedule, Profession Tax Act 1975", TagPrimary),
				Code:    "MH",
				Bands:   []PTBand{{Above: Rupees(7500), Amount: Rupees(175)}, {Above: Rupees(10000), Amount: Rupees(200), February: Rupees(300)}},
				Women:   []PTBand{{Above: Rupees(25000), Amount: Rupees(200), February: Rupees(300)}},
			},
			{
				Version: v("2025-04-01", "Karnataka Act No. 33 of 2025", TagConflict, "threshold given as below 25,000 or up to 24,999; equal for whole rupees"),
				Code:    "KA",
				Bands:   []PTBand{{Above: Rupees(25000) - 1, Amount: Rupees(200), February: Rupees(300)}},
			},
			{
				Version: v("2025-04-01", "Telangana Tax on Professions Act (secondary)", TagSecondary),
				Code:    "TS",
				Bands:   []PTBand{{Above: Rupees(15000), Amount: Rupees(150)}, {Above: Rupees(20000), Amount: Rupees(200)}},
			},
			{
				Version:    v("2024-10-01", "Greater Chennai Corporation circular R.D.(HQ).C.No.PT/SPL/2024, 20 Jan 2025 (secondary)", TagConflict, "top band from 75,000 rather than 75,001"),
				Code:       "TN-CHENNAI",
				HalfYearly: true,
				Bands: []PTBand{
					{Above: Rupees(21000), Amount: Rupees(180)},
					{Above: Rupees(30000), Amount: Rupees(425)},
					{Above: Rupees(45000), Amount: Rupees(930)},
					{Above: Rupees(60000), Amount: Rupees(1025)},
					{Above: Rupees(75000), Amount: Rupees(1250)},
				},
			},
		},
		LWFRules: []LWFRule{
			{Version: v("2025-01-01", "Maharashtra LWF, half-yearly (secondary)", TagSecondary), State: "MH", Months: []time.Month{time.June, time.December}, Employee: Rupees(25), Employer: Rupees(75)},
			{Version: v("2025-01-10", "Karnataka LWF (Amendment) Act 2024, Gazette 10 Jan 2025 (secondary)", TagSecondary), State: "KA", Months: []time.Month{time.December}, Employee: Rupees(50), Employer: Rupees(100)},
			{Version: v("2025-01-01", "Telangana LWF (secondary)", TagSecondary), State: "TS", Months: []time.Month{time.December}, Employee: Rupees(2), Employer: Rupees(5)},
			{Version: v("2022-12-02", "TN LWF (Amendment) Act 2021, G.O.(Ms) No. 161 (secondary)", TagConflict, "labour.tn.gov.in shows employee 10, employer 20 (G.O. Ms. No. 16, 2015)"), State: "TN", Months: []time.Month{time.December}, Employee: Rupees(20), Employer: Rupees(40)},
		},
		GratuityRules: []GratuityRule{{
			Version:     v("2025-11-21", "Code on Social Security s.53 (PIB factsheet); formula as in Payment of Gratuity Act s.4; tax-free 20 lakh (old s.10(10)(iii))", TagKnown),
			DaysPerYear: 15, Divisor: 26, MinYears: 5, FixedTermMinYears: 1, TaxFreeCap: Rupees(2000000),
		}},
		BonusRules: []BonusRule{{
			Version:           v("2025-11-21", "Code on Wages ss.26, 31; S.O. 4710(E) and 4711(E), 25 Aug 2026 (central sphere; secondary)", TagSecondary),
			EligibleWageLimit: Rupees(21000), CalculationFloor: Rupees(7000), MinBP: 833, MaxBP: 2000,
		}},
		TaxRules: []TaxRule{{
			Version: v("2026-04-01", "Income-tax Act 2025 (s.392 TDS, s.202 new regime); Finance Bill 2026 First Schedule (cess, surcharge, old slabs); new-regime slabs, standard deduction and rebate (secondary)", TagSecondary),
			New: RegimeRule{
				StandardDeduction: Rupees(75000),
				Slabs: []Slab{
					{Above: 0, Rate: 0}, {Above: Rupees(400000), Rate: 500}, {Above: Rupees(800000), Rate: 1000},
					{Above: Rupees(1200000), Rate: 1500}, {Above: Rupees(1600000), Rate: 2000},
					{Above: Rupees(2000000), Rate: 2500}, {Above: Rupees(2400000), Rate: 3000},
				},
				RebateLimit: Rupees(1200000), RebateMax: Rupees(60000), RebateMarginal: true,
				SurchargeCap: 2500,
			},
			Old: RegimeRule{
				StandardDeduction: Rupees(50000),
				Slabs:             []Slab{{Above: 0, Rate: 0}, {Above: Rupees(250000), Rate: 500}, {Above: Rupees(500000), Rate: 2000}, {Above: Rupees(1000000), Rate: 3000}},
				SeniorSlabs:       []Slab{{Above: 0, Rate: 0}, {Above: Rupees(300000), Rate: 500}, {Above: Rupees(500000), Rate: 2000}, {Above: Rupees(1000000), Rate: 3000}},
				SuperSeniorSlabs:  []Slab{{Above: 0, Rate: 0}, {Above: Rupees(500000), Rate: 2000}, {Above: Rupees(1000000), Rate: 3000}},
				RebateLimit:       Rupees(500000), RebateMax: Rupees(12500),
				AllowsDeductions: true,
			},
			Surcharge: []SurchargeBand{
				{Above: Rupees(5000000), Rate: 1000}, {Above: Rupees(10000000), Rate: 1500},
				{Above: Rupees(20000000), Rate: 2500}, {Above: Rupees(50000000), Rate: 3700},
			},
			CessBP: 400, Cap80C: Rupees(150000), CapHomeLoan: Rupees(200000),
			Cap80DSelf: Rupees(25000), Cap80DSenior: Rupees(50000),
		}},
		NoPANRules: []NoPANRule{{
			Version: v("2026-04-01", "s.206AA Income-tax Act 1961 as applied to salary by CBDT Circular 08/2013 para 4.8.1 (read in the official text: higher of the rate in force or 20%; nil below the taxable limit; no cess at 20%); successor provision in the Income-tax Act 2025 (s.397, secondary, not read)", TagSecondary),
			Rate:    2000,
		}},
	}
}
