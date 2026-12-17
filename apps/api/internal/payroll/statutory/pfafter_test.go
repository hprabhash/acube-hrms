package statutory

import "testing"

// IMP-193 (M1): the ceiling is per member per wage month. PFAfter charges wages paid in a month in
// which other approved runs already charged PF on prior wages: only the headroom left under the ceiling,
// so the month's runs together charge what one computation on all the month's wages would.
func TestPFAfterChargesOnlyTheHeadroomLeft(t *testing.T) {
	d := Defaults()
	on := day("2026-12-01")

	// At the ceiling already: nothing more, in EPF, EPS or EDLI.
	pf, err := d.PFAfter(Rupees(25000), Rupees(10000), on, true)
	if err != nil {
		t.Fatal(err)
	}
	if pf.Wages != 0 || pf.EPSWages != 0 || pf.EDLIWages != 0 || pf.Employee != 0 || pf.EmployerEPF != 0 || pf.EPS != 0 || pf.EDLI != 0 || pf.Admin != 0 {
		t.Fatalf("at the ceiling: %+v", pf)
	}

	// ₹20,000 charged: ₹5,000 of headroom.
	pf, _ = d.PFAfter(Rupees(20000), Rupees(10000), on, true)
	eq(t, "EPF wages", pf.Wages, Rupees(5000))
	eq(t, "EPS wages", pf.EPSWages, Rupees(5000))
	eq(t, "EDLI wages", pf.EDLIWages, Rupees(5000))
	eq(t, "employee", pf.Employee, Rupees(600))
	eq(t, "EPS: 2,083 less 1,666", pf.EPS, Rupees(417))
	eq(t, "employer EPF: 917 less 734", pf.EmployerEPF, Rupees(183))
	eq(t, "EDLI", pf.EDLI, Rupees(25))
	eq(t, "admin", pf.Admin, Rupees(25))
	if pf.Version.EffectiveFrom.IsZero() {
		t.Errorf("the rule's version is kept: %+v", pf.Version)
	}

	// Together with what was charged, the month's figures are one computation's.
	first, _ := d.PFFor(Rupees(20000), on, true)
	whole, _ := d.PFFor(Rupees(30000), on, true)
	// IMP-187: the government's EPS base is a figure of the month too.
	sum := PFResult{Wages: first.Wages + pf.Wages, EPSWages: first.EPSWages + pf.EPSWages, EDLIWages: first.EDLIWages + pf.EDLIWages,
		EPSGovtWages: first.EPSGovtWages + pf.EPSGovtWages, Employee: first.Employee + pf.Employee, EmployerEPF: first.EmployerEPF + pf.EmployerEPF, EPS: first.EPS + pf.EPS,
		EDLI: first.EDLI + pf.EDLI, Admin: first.Admin + pf.Admin, Version: whole.Version}
	if sum != whole {
		t.Errorf("the month's runs together %+v, one computation %+v", sum, whole)
	}

	// A paisa short of the ceiling: a paisa of wages.
	pf, _ = d.PFAfter(Rupees(25000)-1, 2, on, true)
	eq(t, "a paisa of headroom", pf.Wages, 1)
	eq(t, "a paisa of EPS wages", pf.EPSWages, 1)
	eq(t, "a paisa of EDLI wages", pf.EDLIWages, 1)

	// Outside EPS: no EPS, the employer's whole share to EPF.
	pf, _ = d.PFAfter(Rupees(20000), Rupees(10000), on, false)
	eq(t, "outside EPS: EPS wages", pf.EPSWages, 0)
	eq(t, "outside EPS: EPS", pf.EPS, 0)
	eq(t, "outside EPS: employer EPF", pf.EmployerEPF, Rupees(600))
	eq(t, "outside EPS: EDLI wages", pf.EDLIWages, Rupees(5000))

	// Nothing charged before: PFFor.
	pf, _ = d.PFAfter(0, Rupees(40000), on, true)
	all, _ := d.PFFor(Rupees(40000), on, true)
	if pf != all {
		t.Errorf("no prior: %+v, want %+v", pf, all)
	}
}
