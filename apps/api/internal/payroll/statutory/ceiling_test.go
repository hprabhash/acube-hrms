package statutory

import "testing"

// IMP-193 (L2): PF wages exactly at the ceiling and a paisa above it. EPF, EPS and EDLI wages are
// all the ceiling; a member outside EPS has EPS wages of nil either way.
func TestPFAtTheCeilingAndAPaisaAbove(t *testing.T) {
	d := Defaults()
	for _, c := range []struct {
		on      string
		ceiling Paise
	}{
		{"2026-08-31", Rupees(15000)},
		{"2026-12-01", Rupees(25000)},
	} {
		for _, wages := range []Paise{c.ceiling, c.ceiling + 1} {
			pf, err := d.PFFor(wages, day(c.on), true)
			if err != nil {
				t.Fatal(err)
			}
			what := c.on + " " + wages.String()
			eq(t, what+" EPF wages", pf.Wages, c.ceiling)
			eq(t, what+" EPS wages", pf.EPSWages, c.ceiling)
			eq(t, what+" EDLI wages", pf.EDLIWages, c.ceiling)
			at, _ := d.PFFor(c.ceiling, day(c.on), true)
			if pf != at {
				t.Errorf("%s: %+v, want the ceiling's %+v", what, pf, at)
			}
			out, _ := d.PFFor(wages, day(c.on), false)
			eq(t, what+" outside EPS: EPF wages", out.Wages, c.ceiling)
			eq(t, what+" outside EPS: EPS wages", out.EPSWages, 0)
			eq(t, what+" outside EPS: EDLI wages", out.EDLIWages, c.ceiling)
		}
	}
	pf, _ := d.PFFor(Rupees(25000), day("2026-12-01"), true)
	eq(t, "employee at the ceiling", pf.Employee, Rupees(3000))
	eq(t, "EPS at the ceiling", pf.EPS, Rupees(2083))
	eq(t, "EDLI at the ceiling", pf.EDLI, Rupees(125))
}
