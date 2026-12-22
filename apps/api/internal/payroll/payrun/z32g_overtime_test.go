package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-32g3 (owner decision D-22b (5); research ATTENDANCE_SHIFTS_RESEARCH_2026-12-15 section 2.2,
// provisional): approved overtime is paid at twice the ordinary hourly rate, the month's "wages"
// (wage components, with excluded pay above half counted back) / 26 / 8 hours. Overtime allowance is
// outside "wages" (Code on Wages s.2(y), Code on Social Security s.2(88)) but counts in the 50% test,
// so it is excluded-class, taxable one-time pay; its code carries the approved minutes.
func TestOvertimePricedFromWages(t *testing.T) {
	rate := OvertimeRate{Percent: 200, DayDivisor: 26, DailyMinutes: 480}
	p, err := OvertimePay(fifty(), 210, rate)
	if err != nil {
		t.Fatal(err)
	}
	// Wages ₹25,000 (basic; the excluded half is not above half): 25,000 × 3.5 h × 2 / 26 / 8 = ₹841.35.
	eq(t, "amount", p.Amount, st.Paise(84135))
	eq(t, "code", p.Code, "OT_210")
	eq(t, "name", p.Name, "Overtime (3 h 30 m)")
	if p.Kind != Earning || p.Class != ClassExcluded || !p.Taxable || p.ID != "" {
		t.Errorf("component: %+v", p.Component)
	}
	// Excluded pay above half counts back: ₹10,000 basic and ₹40,000 allowances give ₹25,000 wages.
	heavy := []Pay{{basic, st.Rupees(10000)}, {hra, st.Rupees(40000)}}
	h, err := OvertimePay(heavy, 210, rate)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "add-back", h.Amount, st.Paise(84135))
	// The rate is a setting: 150% for an hour.
	o, _ := OvertimePay(fifty(), 60, OvertimeRate{Percent: 150, DayDivisor: 26, DailyMinutes: 480})
	eq(t, "150% an hour", o.Amount, st.Paise(18029)) // 25,000 / 26 / 8 × 1.5 = 180.288
	for _, bad := range []struct {
		m int
		r OvertimeRate
	}{{0, rate}, {60, OvertimeRate{Percent: 200, DayDivisor: 0, DailyMinutes: 480}}, {60, OvertimeRate{Percent: 200, DayDivisor: 26}}} {
		if _, err := OvertimePay(fifty(), bad.m, bad.r); err == nil {
			t.Errorf("%+v accepted", bad)
		}
	}
	if _, err := OvertimePay(nil, 60, rate); err == nil {
		t.Error("no salary accepted")
	}

	// In the month's line: gross and taxable, not PF wages (excluded pay at half, no add-back).
	e := worker()
	e.Variable = append(e.Variable, p)
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), worker(), nov)
	eq(t, "item", item(l, "OT_210"), st.Paise(84135))
	eq(t, "gross", l.Gross, plain.Gross+84135)
	eq(t, "taxable", l.Taxable, plain.Taxable+84135)
	eq(t, "pf", l.PF.Employee, plain.PF.Employee)
}
