package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-193 (M1): the PF ceiling is per member per wage month. A run charges PF only on the headroom
// that other approved runs of the month left under the ceiling (Employee.PFWagesCharged): an off-cycle
// run after the month's regular run, and a regular run after an approved off-cycle run.
func TestOffCycleChargesOnlyTheMonthsPFHeadroom(t *testing.T) {
	// The regular run already charged ₹25,000: the ₹10,000 of basic arrears bear no PF, EPS or EDLI.
	e := bonusOnly(Pay{arrears, st.Rupees(10000)})
	e.PFWagesCharged = st.Rupees(25000)
	l := offCycle(t, e, st.Rupees(300000))
	if l.PF != (st.PFResult{Version: l.PF.Version}) {
		t.Fatalf("at the ceiling already: PF %+v", l.PF)
	}
	eq(t, "no EPF item (item answers -1 when absent)", item(l, "EPF"), Paise(-1))
	eq(t, "net", l.Net, st.Rupees(10000))

	// ₹20,000 charged: PF on the ₹5,000 left.
	e.PFWagesCharged = st.Rupees(20000)
	l = offCycle(t, e, st.Rupees(300000))
	eq(t, "pf wages", l.PF.Wages, st.Rupees(5000))
	eq(t, "eps wages", l.PF.EPSWages, st.Rupees(5000))
	eq(t, "edli wages", l.PF.EDLIWages, st.Rupees(5000))
	eq(t, "employee", l.PF.Employee, st.Rupees(600))
	eq(t, "EPF item", item(l, "EPF"), st.Rupees(600))
	eq(t, "net", l.Net, st.Rupees(9400))
}

func TestRegularRunChargesOnlyTheMonthsPFHeadroom(t *testing.T) {
	// An approved off-cycle run of November charged ₹20,000: the month's ₹25,000 of basic bears PF on
	// ₹5,000 only.
	e := worker()
	e.PFWagesCharged = st.Rupees(20000)
	l := compute(t, base(), e, nov)
	eq(t, "pf wages", l.PF.Wages, st.Rupees(5000))
	eq(t, "employee", l.PF.Employee, st.Rupees(600))
	eq(t, "eps", l.PF.EPS, st.Rupees(417))
	eq(t, "employer epf", l.PF.EmployerEPF, st.Rupees(183))
	eq(t, "edli wages", l.PF.EDLIWages, st.Rupees(5000))
	eq(t, "EPF item", item(l, "EPF"), st.Rupees(600))

	e.PFWagesCharged = st.Rupees(25000)
	l = compute(t, base(), e, nov)
	if l.PF != (st.PFResult{Version: l.PF.Version}) {
		t.Fatalf("at the ceiling already: PF %+v", l.PF)
	}
	eq(t, "no EPF item (item answers -1 when absent)", item(l, "EPF"), Paise(-1))

	// Nothing charged before: as ever.
	eq(t, "none charged", compute(t, base(), worker(), nov).PF.Employee, st.Rupees(3000))
}

// IMP-193 (L2): the EPS age limit in an off-cycle run. EPS stops from the wage month whose first day
// the member has reached the limit on; the employer's whole share then goes to EPF.
func TestOffCycleStopsEPSAtTheAgeLimit(t *testing.T) {
	e := bonusOnly(Pay{arrears, st.Rupees(10000)})
	e.Born = ptr(day("1968-12-01")) // 58 on 1 Dec 2026
	l := offCycle(t, e, st.Rupees(300000))
	eq(t, "november: eps", l.PF.EPS, st.Rupees(833))
	eq(t, "november: eps wages", l.PF.EPSWages, st.Rupees(10000))

	dec := day("2026-12-01")
	l, err := ComputeOffCycle(st.Defaults(), dec, base(), e, st.Rupees(300000), true)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "december: eps", l.PF.EPS, Paise(0))
	eq(t, "december: eps wages", l.PF.EPSWages, Paise(0))
	eq(t, "december: employer epf, the whole 12%", l.PF.EmployerEPF, st.Rupees(1200))
	eq(t, "december: edli wages", l.PF.EDLIWages, st.Rupees(10000))

	s := base()
	s.EPSAgeLimit = 60
	if l, err = ComputeOffCycle(st.Defaults(), dec, s, e, st.Rupees(300000), true); err != nil {
		t.Fatal(err)
	}
	eq(t, "a limit of 60: eps", l.PF.EPS, st.Rupees(833))
}

// IMP-193 (L1): while the month's regular run is not approved, an off-cycle run's projection holds the
// month's regular salary (OffCycleProjection), so its professional tax counts too: the same year's PT
// as once the month is paid. Old regime, Karnataka: the year's PT ₹2,500 either way.
func TestOffCycleCountsTheMonthsPTWhileTheMonthIsUnpaid(t *testing.T) {
	s := Settings{Basis: Calendar, PTCode: "KA", Regime: st.RegimeOld}
	e := bonusOnly(Pay{bonus, st.Rupees(10000)})
	e.Salary = []Pay{{basic, st.Rupees(100000)}}
	e.YTD = YTD{Taxable: st.Rupees(552400), PT: st.Rupees(1400)}

	// November not yet paid: projection ₹5,52,400 + 5 × ₹1,00,000 = ₹10,52,400; PT ₹1,400 + ₹200
	// (November) + ₹900 (December to March) = ₹2,500. Before: ₹9,99,900 taxable, ₹1,12,480 + cess
	// ₹4,499.20 = ₹1,16,979; after: ₹10,09,900, ₹1,15,470 + ₹4,618.80 = ₹1,20,089. TDS ₹3,110 (without
	// November's PT it would be ₹3,120: ₹200 more of the bonus above ₹10,00,000).
	l, err := ComputeOffCycle(st.Defaults(), nov, s, e, OffCycleProjection(nov, e, false), false)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "month unpaid: tds", l.TDS, st.Rupees(3110))

	// November paid: its salary and PT are in the year so far; the same projection and the same TDS.
	p := e
	p.YTD = YTD{Taxable: st.Rupees(652400), PT: st.Rupees(1600)}
	if l, err = ComputeOffCycle(st.Defaults(), nov, s, p, OffCycleProjection(nov, p, true), true); err != nil {
		t.Fatal(err)
	}
	eq(t, "month paid: tds", l.TDS, st.Rupees(3110))
	eq(t, "no PT on the off-cycle line", l.PT, Paise(0))
}
