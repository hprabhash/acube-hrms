package statutory

import (
	"testing"
	"time"
)

// IMP-191 (E1): a PF member outside the pension scheme (past the age limit, or not an EPS member)
// has EPS wages and an EPS contribution of nil, and the employer's whole 12% goes to EPF.
func TestPFForAMemberOutsideEPS(t *testing.T) {
	d := Defaults()
	pf, err := d.PFFor(Rupees(40000), day("2026-12-01"), false)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "wages", pf.Wages, Rupees(25000))
	eq(t, "EPS wages", pf.EPSWages, 0)
	eq(t, "EPS", pf.EPS, 0)
	eq(t, "employee", pf.Employee, Rupees(3000))
	eq(t, "employer EPF: the whole 12%", pf.EmployerEPF, Rupees(3000))
	eq(t, "EDLI wages", pf.EDLIWages, Rupees(25000))
	eq(t, "EDLI", pf.EDLI, Rupees(125))
	eq(t, "admin", pf.Admin, Rupees(125))

	// Below the ceiling, on the actual wages.
	pf, _ = d.PFFor(Paise(1812345), day("2026-12-01"), false)
	eq(t, "employee below the ceiling", pf.Employee, Rupees(2175))
	eq(t, "employer EPF below the ceiling", pf.EmployerEPF, Rupees(2175))
	eq(t, "no EPS below the ceiling", pf.EPS, 0)
}

// E3: EPS and EDLI wages are capped at the ceiling explicitly; for a member in EPS they are the
// PF wages up to the ceiling, and PF is the same as PFFor with EPS.
func TestPFCapsEPSAndEDLIWages(t *testing.T) {
	d := Defaults()
	for _, c := range []struct {
		on    string
		wages Paise
		cap   Paise
	}{
		{"2026-08-31", Rupees(40000), Rupees(15000)},
		{"2026-12-01", Rupees(40000), Rupees(25000)},
		{"2026-12-01", Paise(1812345), Paise(1812345)},
	} {
		pf, err := d.PF(c.wages, day(c.on))
		if err != nil {
			t.Fatal(err)
		}
		eq(t, c.on+" EPS wages", pf.EPSWages, c.cap)
		eq(t, c.on+" EDLI wages", pf.EDLIWages, c.cap)
		with, _ := d.PFFor(c.wages, day(c.on), true)
		if with != pf {
			t.Errorf("%s: PF %+v differs from PFFor with EPS %+v", c.on, pf, with)
		}
	}
}

// E1: the age rule. EPS stops once the member has reached the age limit (58 by default) on the
// wage month's first day; the month in which the age is reached is still charged (provisional).
// A member HR recorded as outside EPS is never charged; an unknown birth date does not stop EPS.
func TestEPSApplies(t *testing.T) {
	// Born 15 Dec 1968: 58 on 15 Dec 2026.
	for _, c := range []struct {
		what      string
		born      *string
		period    string
		limit     int
		notMember bool
		want      bool
	}{
		{"57 all of November", ptr("1968-12-15"), "2026-11-01", 58, false, true},
		{"reaches 58 in December: charged", ptr("1968-12-15"), "2026-12-01", 58, false, true},
		{"58 on 1 January", ptr("1968-12-15"), "2027-01-01", 58, false, false},
		{"58 on the month's first day", ptr("1968-12-01"), "2026-12-01", 58, false, false},
		{"a limit of 60", ptr("1968-12-15"), "2027-01-01", 60, false, true},
		{"no limit set: the default 58", ptr("1968-12-15"), "2027-01-01", 0, false, false},
		{"birth date unknown", nil, "2027-01-01", 58, false, true},
		{"not an EPS member", nil, "2026-11-01", 58, true, false},
	} {
		var b *time.Time
		if c.born != nil {
			b = ptr(day(*c.born))
		}
		if got := EPSApplies(b, day(c.period), c.limit, c.notMember); got != c.want {
			t.Errorf("%s: EPSApplies = %v, want %v", c.what, got, c.want)
		}
	}
	if DefaultEPSAgeLimit != 58 {
		t.Errorf("default age limit %d, want 58", DefaultEPSAgeLimit)
	}
}

func ptr[T any](v T) *T { return &v }
