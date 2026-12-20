package statutory

import (
	"encoding/json"
	"testing"
	"time"
)

// Z-21c: EPF on wages above the ceiling. Para 19 of the EPF Scheme 2026 lets the employee alone
// contribute on them (admin charges on them too); para 9(4) lets employee and employer jointly opt, the
// employer's share above the ceiling going to EPF (EPS para 4(1): EPS up to the ceiling). An EPS-1995
// higher-pension member (EPS 2026 para 4(2), second proviso) has EPS on the whole wage, with 1.16% more
// on the part above 15,000. A member who defers the pension contributes to EPS to 60 (para 12(9)).
func TestPFOnHigherWages(t *testing.T) {
	d := Defaults()
	dec := time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC)
	capped, err := d.PFFor(Rupees(40000), dec, true)
	if err != nil {
		t.Fatal(err)
	}
	type want struct{ wages, epsWages, edliWages, employee, epf, eps, edli, admin Paise }
	got := func(r PFResult) want {
		return want{r.Wages, r.EPSWages, r.EDLIWages, r.Employee, r.EmployerEPF, r.EPS, r.EDLI, r.Admin}
	}
	for _, c := range []struct {
		name string
		opt  PFOption
		want want
	}{
		{"none", PFOption{}, want{Rupees(25000), Rupees(25000), Rupees(25000), Rupees(3000), Rupees(917), Rupees(2083), Rupees(125), Rupees(125)}},
		{"employee alone (para 19)", PFOption{Higher: HigherEmployee},
			want{Rupees(40000), Rupees(25000), Rupees(25000), Rupees(4800), Rupees(917), Rupees(2083), Rupees(125), Rupees(200)}},
		{"joint (para 9(4))", PFOption{Higher: HigherJoint},
			want{Rupees(40000), Rupees(25000), Rupees(25000), Rupees(4800), Rupees(2717), Rupees(2083), Rupees(125), Rupees(200)}},
		{"joint with the EPS-1995 higher pension", PFOption{Higher: HigherJoint, HigherPension: true},
			want{Rupees(40000), Rupees(40000), Rupees(25000), Rupees(4800), Rupees(1178), Rupees(3622), Rupees(125), Rupees(200)}},
	} {
		res, err := d.HigherWagesPF(capped, 0, Rupees(40000), dec, c.opt, true)
		if err != nil {
			t.Fatal(err)
		}
		if g := got(res); g != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, g, c.want)
		}
	}

	// Outside EPS (past the age limit), the higher pension charges no EPS.
	outside, _ := d.PFFor(Rupees(40000), dec, false)
	res, _ := d.HigherWagesPF(outside, 0, Rupees(40000), dec, PFOption{Higher: HigherJoint, HigherPension: true}, false)
	if res.EPS != 0 || res.EPSWages != 0 || res.EmployerEPF != Rupees(4800) {
		t.Errorf("outside EPS: %+v", res)
	}

	// A second run of the month: 30,000 already charged, 10,000 more.
	later, _, err := d.PFAfterParts(Rupees(25000), Rupees(10000), dec, true)
	if err != nil {
		t.Fatal(err)
	}
	res, err = d.HigherWagesPF(later, Rupees(30000), Rupees(10000), dec, PFOption{Higher: HigherJoint}, true)
	if err != nil {
		t.Fatal(err)
	}
	if g := got(res); g != (want{Rupees(10000), 0, 0, Rupees(1200), Rupees(1200), 0, 0, Rupees(50)}) {
		t.Errorf("second run: %+v", g)
	}

	// Deferred pension: EPS to 60.
	if got := d.EPSAgeLimitFor(58, true, dec); got != 60 {
		t.Errorf("deferred age limit %d", got)
	}
	if got := d.EPSAgeLimitFor(58, false, dec); got != 58 {
		t.Errorf("age limit %d", got)
	}

	// Both values are part of the PF rule, optional, in their stored form.
	list, err := d.Versions()
	if err != nil {
		t.Fatal(err)
	}
	var last FamilyVersion
	for _, fv := range list {
		if fv.Family == "pf" {
			last = fv
		}
	}
	var m map[string]any
	if err := json.Unmarshal(last.Rule, &m); err != nil || m["higherPensionExtraPercent"] != "1.16" || m["deferredPensionAge"] != float64(60) {
		t.Fatalf("stored PF rule %s", last.Rule)
	}
}
