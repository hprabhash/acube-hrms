package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// UX-D-021 (D-78 (4)): voluntary PF is the approved percentage of the month's PF wages before the
// ceiling (basic plus DA), to the rupee, deducted after EPF and before TDS, and counted with EPF in
// 80C under the old regime. Without EPF there is no VPF.
func TestVoluntaryPF(t *testing.T) {
	eq(t, "10% of ₹40,000", VPFOf(st.Rupees(40000), 10), st.Rupees(4000))
	eq(t, "half up to the rupee", VPFOf(Paise(3333350), 3), st.Rupees(1000)) // ₹33,333.50 × 3% = ₹1,000.0005
	eq(t, "100%", VPFOf(st.Rupees(25001), 100), st.Rupees(25001))
	eq(t, "off", VPFOf(st.Rupees(40000), 0), Paise(0))

	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(40000)}}
	off := compute(t, base(), e, day("2026-12-01"))
	e.VPFPercent = 10
	on := compute(t, base(), e, day("2026-12-01"))
	eq(t, "on the full basic, above the ceiling", on.VPF, st.Rupees(4000))
	eq(t, "EPF unchanged", on.PF.Employee, off.PF.Employee)
	codes := []string{}
	for _, it := range on.Items {
		if it.Kind == Deduction {
			codes = append(codes, it.Code)
		}
	}
	at := func(c string) int {
		for i, x := range codes {
			if x == c {
				return i
			}
		}
		return -1
	}
	if at("VPF") != at("EPF")+1 || (at("TDS") >= 0 && at("TDS") < at("VPF")) {
		t.Fatalf("VPF after EPF and before TDS: %v", codes)
	}
	eq(t, "deductions", on.Deductions, off.Deductions+st.Rupees(4000)-(off.TDS-on.TDS))
	eq(t, "new regime: no tax change", on.TDS, off.TDS)

	// An allowance outside wages adds nothing, even where the Code on Wages adds it back to PF wages.
	e.Salary = []Pay{{basic, st.Rupees(20000)}, {Component{ID: "spl", Code: "SPL", Name: "Special", Kind: Earning, Class: ClassExcluded, Taxable: true}, st.Rupees(40000)}}
	if l := compute(t, base(), e, day("2026-12-01")); l.VPF != st.Rupees(2000) {
		t.Fatalf("VPF on basic only: %v", l.VPF)
	}
	e.Salary = []Pay{{basic, st.Rupees(40000)}}

	// Old regime with room under 80C: the VPF lowers the year's tax.
	e.VPFPercent = 0
	e.Salary = []Pay{{basic, st.Rupees(150000)}} // above the old regime's rebate
	e.Declaration = &Declaration{Regime: st.RegimeOld}
	oldOff := compute(t, base(), e, day("2026-12-01"))
	e.VPFPercent = 10
	oldOn := compute(t, base(), e, day("2026-12-01"))
	if oldOn.TDS >= oldOff.TDS {
		t.Fatalf("old regime: VPF counts under 80C (TDS %v, without %v)", oldOn.TDS, oldOff.TDS)
	}

	// No PF, no VPF.
	s := base()
	s.PF = false
	if l := compute(t, s, e, day("2026-12-01")); l.VPF != 0 {
		t.Fatalf("VPF without PF: %v", l.VPF)
	}
}
