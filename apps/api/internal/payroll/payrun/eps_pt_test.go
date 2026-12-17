package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-191 (E1): EPS stops once the person has reached the EPS age limit (58 by default) on the
// month's first day; the employer's whole 12% then goes to EPF. The limit is the company's setting.
func TestEPSStopsAtTheAgeLimit(t *testing.T) {
	e := worker()
	e.Born = ptr(day("1968-12-01")) // 58 on 1 Dec 2026
	l := compute(t, base(), e, nov)
	eq(t, "november: eps", l.PF.EPS, st.Rupees(2083))
	eq(t, "november: eps wages", l.PF.EPSWages, st.Rupees(25000))
	eq(t, "november: employer epf", l.PF.EmployerEPF, st.Rupees(917))

	l = compute(t, base(), e, day("2026-12-01"))
	eq(t, "december: eps", l.PF.EPS, Paise(0))
	eq(t, "december: eps wages", l.PF.EPSWages, Paise(0))
	eq(t, "december: employer epf, the whole 12%", l.PF.EmployerEPF, st.Rupees(3000))
	eq(t, "december: employee", l.PF.Employee, st.Rupees(3000))
	eq(t, "december: edli wages", l.PF.EDLIWages, st.Rupees(25000))
	eq(t, "december: net unchanged", l.Net, st.Rupees(46800))

	s := base()
	s.EPSAgeLimit = 60
	l = compute(t, s, e, day("2026-12-01"))
	eq(t, "a limit of 60: eps", l.PF.EPS, st.Rupees(2083))
}

// E1: a person HR recorded as outside EPS (for example a member who first joined EPF on or after
// 1 Sep 2014 above the wage ceiling) is never charged EPS, in a monthly or an off-cycle run.
func TestEPSNotMember(t *testing.T) {
	e := worker()
	e.EPSNotMember = true
	l := compute(t, base(), e, nov)
	eq(t, "eps", l.PF.EPS, Paise(0))
	eq(t, "eps wages", l.PF.EPSWages, Paise(0))
	eq(t, "employer epf", l.PF.EmployerEPF, st.Rupees(3000))

	b := bonusOnly(Pay{arrears, st.Rupees(10000)})
	b.EPSNotMember = true
	o, err := ComputeOffCycle(st.Defaults(), nov, base(), b, 0, true)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "off-cycle eps", o.PF.EPS, Paise(0))
	eq(t, "off-cycle employer epf", o.PF.EmployerEPF, st.Rupees(1200))
}

// F1: under the old regime the TDS projection deducts the year's professional tax from salary:
// what approved runs deducted, this month's and the months to March (February ₹300 in Karnataka).
func TestOldRegimeTDSDeductsProfessionalTax(t *testing.T) {
	s := Settings{Basis: Calendar, PTCode: "KA", Regime: st.RegimeOld}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(60000)}}
	e.YTD = YTD{Taxable: st.Rupees(420000), PT: st.Rupees(1400)}
	l := compute(t, s, e, nov)
	eq(t, "pt", l.PT, st.Rupees(200))
	// PT for the year: ₹1,400 + ₹200 + ₹200 + ₹200 + ₹300 + ₹200 = ₹2,500. ₹7,20,000 − ₹50,000 −
	// ₹2,500 = ₹6,67,500: ₹12,500 + 20% of ₹1,67,500 = ₹46,000, cess ₹1,840: ₹47,840 over five months.
	eq(t, "tds", l.TDS, st.Rupees(9568))

	// The new regime does not deduct it: ₹6,45,000 is within the rebate.
	s.Regime = st.RegimeNew
	eq(t, "tds, new regime", compute(t, s, e, nov).TDS, Paise(0))
}

// F1, half-yearly schemes: the projection charges March on the half-year's income (October's and
// November's gross and the regular salary to March).
func TestOldRegimeTDSProjectsHalfYearlyProfessionalTax(t *testing.T) {
	s := Settings{Basis: Calendar, PTCode: "TN-CHENNAI", Regime: st.RegimeOld}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(60000)}}
	e.YTD = YTD{Taxable: st.Rupees(420000), PT: st.Rupees(1250), HalfGross: st.Rupees(60000)}
	l := compute(t, s, e, nov)
	eq(t, "november: none due", l.PT, Paise(0))
	// ₹1,250 (September) + ₹1,250 (March, on ₹3,60,000): ₹2,500, as in Karnataka above.
	eq(t, "tds", l.TDS, st.Rupees(9568))
}

// F1, off-cycle: the tax at the margin is worked out with the same professional tax on both sides.
func TestOldRegimeOffCycleCountsProfessionalTax(t *testing.T) {
	s := Settings{Basis: Calendar, PTCode: "KA", Regime: st.RegimeOld}
	e := bonusOnly(Pay{bonus, st.Rupees(10000)})
	e.Salary = []Pay{{basic, st.Rupees(60000)}}
	e.YTD = YTD{Taxable: st.Rupees(420000), PT: st.Rupees(1400)}
	proj := OffCycleProjection(nov, e, false)
	l, err := ComputeOffCycle(st.Defaults(), nov, s, e, proj, false)
	if err != nil {
		t.Fatal(err)
	}
	// Projection ₹7,20,000; PT ₹1,400 + ₹200 for November (not yet paid, IMP-193) + ₹900 after =
	// ₹2,500. Before: ₹6,67,500 taxable, ₹46,000; after: ₹6,77,500, ₹48,000: ₹2,000, cess ₹80: ₹2,080.
	eq(t, "tds", l.TDS, st.Rupees(2080))
}
