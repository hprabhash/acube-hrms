package statutory

import "testing"

// IMP-187 (F4, verified): S.O. 5109(E) raised the EPF, EPS and EDLI wage ceiling from ₹15,000 to ₹25,000
// from 17 Sep 2026, inside a wage month. The month's wages are split by calendar days (EPFO FAQ Q7):
// 1-16 Sep at ₹15,000 (×16/30), 17-30 Sep at ₹25,000 (×14/30). Each part is rounded to the paisa, the
// month's wages are their sum, and the contributions are on that sum at the month-end version's rates.

func part(from, to string, ceiling, wages Paise) PFPart {
	return PFPart{From: day(from), To: day(to), Ceiling: ceiling, Wages: wages}
}

func sameParts(t *testing.T, what string, got, want []PFPart) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("%s: %d parts %+v, want %+v", what, len(got), got, want)
	}
	for i := range got {
		if !got[i].From.Equal(want[i].From) || !got[i].To.Equal(want[i].To) || got[i].Ceiling != want[i].Ceiling || got[i].Wages != want[i].Wages {
			t.Errorf("%s: part %d = %+v, want %+v", what, i, got[i], want[i])
		}
	}
}

func TestPFMonthSplitsSeptember2026ByCalendarDays(t *testing.T) {
	d := Defaults()
	// ₹20,000 of PF wages: ₹15,000 × 16/30 + ₹20,000 × 14/30 = ₹8,000 + ₹9,333.33 = ₹17,333.33 (EPFO FAQ Q7's example).
	pf, parts, err := d.PFMonth(Rupees(20000), day("2026-09-30"), true)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "EPF wages", pf.Wages, Paise(1733333))
	eq(t, "EPS wages", pf.EPSWages, Paise(1733333))
	eq(t, "EDLI wages", pf.EDLIWages, Paise(1733333))
	sameParts(t, "₹20,000", parts, []PFPart{
		part("2026-09-01", "2026-09-16", Rupees(15000), Rupees(8000)),
		part("2026-09-17", "2026-09-30", Rupees(25000), Paise(933333)),
	})
	eq(t, "employee 12% of 17,333.33", pf.Employee, Rupees(2080))
	eq(t, "EPS 8.33% of 17,333.33 (1,443.87)", pf.EPS, Rupees(1444))
	eq(t, "employer EPF: 2,080 less 1,444", pf.EmployerEPF, Rupees(636))
	eq(t, "EDLI 0.5% (86.67)", pf.EDLI, Rupees(87))
	eq(t, "admin", pf.Admin, Rupees(87))
	if pf.Version.EffectiveFrom != day("2026-09-17") {
		t.Errorf("the month-end version is kept: %+v", pf.Version)
	}

	// ₹30,000: above both ceilings. ₹8,000 + ₹25,000 × 14/30 (₹11,666.67) = ₹19,666.67.
	pf, parts, _ = d.PFMonth(Rupees(30000), day("2026-09-01"), true)
	eq(t, "₹30,000: EPF wages", pf.Wages, Paise(1966667))
	sameParts(t, "₹30,000", parts, []PFPart{
		part("2026-09-01", "2026-09-16", Rupees(15000), Rupees(8000)),
		part("2026-09-17", "2026-09-30", Rupees(25000), Paise(1166667)),
	})
	eq(t, "₹30,000: employee", pf.Employee, Rupees(2360))
	eq(t, "₹30,000: EPS (1,638.23)", pf.EPS, Rupees(1638))
	eq(t, "₹30,000: employer EPF", pf.EmployerEPF, Rupees(722))
	eq(t, "₹30,000: EDLI (98.33)", pf.EDLI, Rupees(98))

	// Below both ceilings the parts add back to the wages.
	pf, _, _ = d.PFMonth(Rupees(12000), day("2026-09-15"), true)
	eq(t, "₹12,000: EPF wages", pf.Wages, Rupees(12000))
}

func TestPFMonthWithoutAChangeInTheMonthIsOneCeiling(t *testing.T) {
	d := Defaults()
	for _, c := range []struct {
		on      string
		ceiling Paise
	}{{"2026-08-31", Rupees(15000)}, {"2026-08-01", Rupees(15000)}, {"2026-10-31", Rupees(25000)}, {"2027-01-15", Rupees(25000)}} {
		pf, parts, err := d.PFMonth(Rupees(30000), day(c.on), true)
		if err != nil {
			t.Fatal(err)
		}
		if parts != nil {
			t.Errorf("%s: parts %+v, want none", c.on, parts)
		}
		eq(t, c.on+": EPF wages", pf.Wages, c.ceiling)
		whole, _ := d.PFFor(Rupees(30000), day(c.on), true)
		if pf != whole {
			t.Errorf("%s: %+v, want PFFor's %+v", c.on, pf, whole)
		}
	}
	// EPS at ₹25,000: ₹2,082.50 rounded to the rupee, 50 paise up (EPS 2026 para 4(3)).
	pf, _, _ := d.PFMonth(Rupees(25000), day("2026-10-31"), true)
	eq(t, "EPS at ₹25,000", pf.EPS, Rupees(2083))
	eq(t, "employer EPF at ₹25,000", pf.EmployerEPF, Rupees(917))
}

// The Central Government's 1.16% stays on wages up to ₹15,000 (G.S.R. 890(E)): its base is kept for
// reconciliation only and never charged; the employer's share stays 12% of the EPF wages.
func TestPFMonthKeepsTheGovernmentEPSBaseWithoutChargingIt(t *testing.T) {
	d := Defaults()
	for _, c := range []struct {
		on    string
		wages Paise
		base  Paise
	}{
		{"2026-09-30", Rupees(20000), Rupees(15000)},
		{"2026-09-30", Rupees(30000), Rupees(15000)},
		{"2026-09-30", Rupees(12000), Rupees(12000)},
		{"2026-10-31", Rupees(30000), Rupees(15000)},
		{"2026-08-31", Rupees(30000), Rupees(15000)},
	} {
		pf, _, err := d.PFMonth(c.wages, day(c.on), true)
		if err != nil {
			t.Fatal(err)
		}
		what := c.on + " " + c.wages.String()
		eq(t, what+": government EPS base", pf.EPSGovtWages, c.base)
		eq(t, what+": employer's share stays 12%", pf.EPS+pf.EmployerEPF, pctRupee(pf.Wages, 1200))
		out, _, _ := d.PFMonth(c.wages, day(c.on), false)
		eq(t, what+": outside EPS, no government base", out.EPSGovtWages, 0)
	}
}

func TestPFMonthOutsideEPS(t *testing.T) {
	pf, parts, err := Defaults().PFMonth(Rupees(20000), day("2026-09-30"), false)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "EPF wages", pf.Wages, Paise(1733333))
	eq(t, "EPS wages", pf.EPSWages, 0)
	eq(t, "EPS", pf.EPS, 0)
	eq(t, "employer EPF, the whole 12%", pf.EmployerEPF, Rupees(2080))
	eq(t, "EDLI wages", pf.EDLIWages, Paise(1733333))
	if len(parts) != 2 {
		t.Errorf("parts %+v", parts)
	}
}

// Generic: any dated version that starts inside a month splits it, not only 17 Sep 2026.
func TestPFMonthSplitsAnyVersionDate(t *testing.T) {
	r, err := Defaults().WithPFCeiling(day("2027-04-11"), Rupees(30000), Source{Ref: "Company setting", Tag: TagKnown})
	if err != nil {
		t.Fatal(err)
	}
	// April 2027: 10 days at ₹25,000, 20 days at ₹30,000. At ₹40,000: ₹8,333.33 + ₹20,000.
	pf, parts, err := r.PFMonth(Rupees(40000), day("2027-04-30"), true)
	if err != nil {
		t.Fatal(err)
	}
	sameParts(t, "April 2027", parts, []PFPart{
		part("2027-04-01", "2027-04-10", Rupees(25000), Paise(833333)),
		part("2027-04-11", "2027-04-30", Rupees(30000), Rupees(20000)),
	})
	eq(t, "April 2027: EPF wages", pf.Wages, Paise(2833333))
	// May 2027: ₹30,000 throughout; the company's version carries its source.
	pf, parts, _ = r.PFMonth(Rupees(40000), day("2027-05-31"), true)
	if parts != nil {
		t.Errorf("May 2027: parts %+v", parts)
	}
	eq(t, "May 2027: EPF wages", pf.Wages, Rupees(30000))
	if pf.Version.Source.Ref != "Company setting" || !pf.Version.EffectiveFrom.Equal(day("2027-04-11")) {
		t.Errorf("May 2027: version %+v", pf.Version)
	}
	// September 2026 is still split by the coded versions before the company's date.
	pf, _, _ = r.PFMonth(Rupees(20000), day("2026-09-30"), true)
	eq(t, "Sep 2026 under the company's rules", pf.Wages, Paise(1733333))
	// The defaults are not changed.
	pf, _, _ = Defaults().PFMonth(Rupees(40000), day("2027-05-31"), true)
	eq(t, "defaults in May 2027", pf.Wages, Rupees(25000))
}

func TestWithPFCeiling(t *testing.T) {
	d := Defaults()
	// The coded value itself: the rules are kept with their primary source.
	same, err := d.WithPFCeiling(day("2026-09-17"), Rupees(25000), Source{Ref: "Company setting", Tag: TagKnown})
	if err != nil {
		t.Fatal(err)
	}
	pf, _ := same.PFFor(Rupees(30000), day("2026-12-31"), true)
	coded, _ := d.PFFor(Rupees(30000), day("2026-12-31"), true)
	if pf.Version != coded.Version || pf.Version.Source.Ref == "Company setting" {
		t.Errorf("the coded version is kept: %+v", pf.Version)
	}
	// A different date moves the change: ₹25,000 from 1 Oct 2026, so September is ₹15,000 until the 16th
	// and the coded ₹25,000 from the 17th (versions before the company's date are kept) and October the company's.
	moved, _ := d.WithPFCeiling(day("2026-10-01"), Rupees(26000), Source{Ref: "Company setting", Tag: TagKnown})
	pf, _ = moved.PFFor(Rupees(30000), day("2026-10-01"), true)
	eq(t, "from 1 Oct 2026", pf.Wages, Rupees(26000))
	eq(t, "rates kept: employee", pf.Employee, Rupees(3120))
	pf, _ = moved.PFFor(Rupees(30000), day("2026-09-30"), true)
	eq(t, "30 Sep 2026", pf.Wages, Rupees(25000))
	// A later coded version keeps its own date and rates, at the company's ceiling (none coded now: the list grows by one).
	if len(moved.PFRules) != len(d.PFRules)+1 {
		t.Errorf("versions %d, want %d", len(moved.PFRules), len(d.PFRules)+1)
	}
	if _, err := d.WithPFCeiling(day("2026-10-01"), 0, Source{}); err == nil {
		t.Error("a ceiling of nil is refused")
	}
}

// IMP-193 with the split: the ceiling is per member per wage month, so a second run of September 2026
// charges only what one computation on all the month's wages leaves, part by part.
func TestPFAfterInASplitMonth(t *testing.T) {
	d := Defaults()
	on := day("2026-09-30")
	first, _, _ := d.PFMonth(Rupees(20000), on, true) // the regular run: ₹17,333.33
	pf, parts, err := d.PFAfterParts(first.Wages, Rupees(10000), on, true)
	if err != nil {
		t.Fatal(err)
	}
	whole, wholeParts, _ := d.PFMonth(Rupees(30000), on, true)
	eq(t, "the headroom: 19,666.67 less 17,333.33", pf.Wages, Paise(233334))
	sameParts(t, "the headroom's parts", parts, []PFPart{
		part("2026-09-01", "2026-09-16", Rupees(15000), 0),
		part("2026-09-17", "2026-09-30", Rupees(25000), Paise(233334)),
	})
	sum := PFResult{Wages: first.Wages + pf.Wages, EPSWages: first.EPSWages + pf.EPSWages, EDLIWages: first.EDLIWages + pf.EDLIWages,
		EPSGovtWages: first.EPSGovtWages + pf.EPSGovtWages, Employee: first.Employee + pf.Employee, EmployerEPF: first.EmployerEPF + pf.EmployerEPF,
		EPS: first.EPS + pf.EPS, EDLI: first.EDLI + pf.EDLI, Admin: first.Admin + pf.Admin, Version: whole.Version}
	if sum != whole {
		t.Errorf("the month's runs together %+v, one computation %+v", sum, whole)
	}
	if len(wholeParts) != 2 {
		t.Fatalf("whole parts %+v", wholeParts)
	}
	// PFAfter gives the same figures.
	again, _ := d.PFAfter(first.Wages, Rupees(10000), on, true)
	if again != pf {
		t.Errorf("PFAfter %+v, PFAfterParts %+v", again, pf)
	}
	// At the month's cap (₹19,666.67), or above it (a run approved before IMP-187 charged ₹25,000): nothing more.
	for _, prior := range []Paise{whole.Wages, Rupees(25000)} {
		pf, _ = d.PFAfter(prior, Rupees(10000), on, true)
		if pf != (PFResult{Version: pf.Version}) {
			t.Errorf("prior %s: %+v, want nothing", prior, pf)
		}
	}
}

func TestUncappedPFWages(t *testing.T) {
	d := Defaults()
	for _, c := range []struct {
		on            string
		capped, wages Paise
	}{
		{"2026-09-30", Paise(1733333), Paise(1999999)}, // the least wages that give it (₹20,000 gives it too)
		{"2026-09-30", Rupees(12000), Rupees(12000)},
		{"2026-09-30", Paise(1966667), Rupees(25000)}, // the month's cap: the highest ceiling
		{"2026-09-30", Rupees(25000), Rupees(25000)},  // above the cap
		{"2026-09-30", 0, 0},
		{"2026-10-31", Rupees(20000), Rupees(20000)},
		{"2026-10-31", Rupees(30000), Rupees(25000)},
	} {
		got, err := d.UncappedPFWages(c.capped, day(c.on))
		if err != nil {
			t.Fatal(err)
		}
		eq(t, c.on+" "+c.capped.String(), got, c.wages)
	}
	// Every paisa amount of capped wages up to the cap maps back to wages that give it.
	for capped := Paise(1733300); capped <= 1733400; capped++ {
		w, _ := d.UncappedPFWages(capped, day("2026-09-30"))
		pf, _, _ := d.PFMonth(w, day("2026-09-30"), true)
		if pf.Wages < capped {
			t.Fatalf("%s: wages %s give %s", capped, w, pf.Wages)
		}
	}
}

// G.S.R. 847(E): a member outside EPS whose wages on the date of a ceiling rise are at or below the new
// ceiling is brought into EPS from that date; payroll flags them for HR in that month.
func TestCeilingRise(t *testing.T) {
	d := Defaults()
	from, ceiling, ok := d.CeilingRise(day("2026-09-30"))
	if !ok || !from.Equal(day("2026-09-17")) || ceiling != Rupees(25000) {
		t.Errorf("September 2026: %s %s %v", from, ceiling, ok)
	}
	for _, on := range []string{"2026-08-31", "2026-10-01", "2025-11-30"} {
		if _, _, ok := d.CeilingRise(day(on)); ok {
			t.Errorf("%s: a rise reported", on)
		}
	}
	// A company version on the 1st of a month is a rise in that month too, without a split.
	r, _ := d.WithPFCeiling(day("2027-04-01"), Rupees(30000), Source{Ref: "Company setting", Tag: TagKnown})
	if from, _, ok := r.CeilingRise(day("2027-04-30")); !ok || !from.Equal(day("2027-04-01")) {
		t.Errorf("April 2027: %s %v", from, ok)
	}
	if _, parts, _ := r.PFMonth(Rupees(40000), day("2027-04-30"), true); parts != nil {
		t.Errorf("a version on the 1st splits nothing: %+v", parts)
	}
}

// The government's base of a line approved before IMP-187, which kept none: its EPS wages up to the
// limit in force at the month's end.
func TestGovtEPSWagesOf(t *testing.T) {
	d := Defaults()
	for _, c := range []struct{ eps, want Paise }{{Rupees(25000), Rupees(15000)}, {Rupees(12000), Rupees(12000)}, {0, 0}} {
		got, err := d.GovtEPSWagesOf(c.eps, day("2026-11-30"))
		if err != nil {
			t.Fatal(err)
		}
		eq(t, c.eps.String(), got, c.want)
	}
}

// The review of IMP-187 (Low): a setting equal to an earlier coded version still sets every later version
// (₹15,000 from 21 Nov 2025 keeps ₹15,000 after 17 Sep 2026 too).
func TestWithPFCeilingEqualToAnEarlierVersion(t *testing.T) {
	r, err := Defaults().WithPFCeiling(day("2025-11-21"), Rupees(15000), Source{Ref: "Company setting", Tag: TagKnown})
	if err != nil {
		t.Fatal(err)
	}
	pf, err := r.PFFor(Rupees(30000), day("2026-10-31"), true)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "October 2026", pf.Wages, Rupees(15000))
}

// A change of the company's ceiling setting may not reach a closed month: the rules agree on every day
// through the last approved month, or the change is refused.
func TestSamePFCeilingThrough(t *testing.T) {
	d := Defaults()
	src := Source{Ref: "Company setting", Tag: TagKnown}
	later, _ := d.WithPFCeiling(day("2027-04-11"), Rupees(30000), src)
	moved, _ := d.WithPFCeiling(day("2026-10-01"), Rupees(25000), src)
	earlier, _ := d.WithPFCeiling(day("2026-09-01"), Rupees(25000), src)
	higher, _ := d.WithPFCeiling(day("2026-09-17"), Rupees(26000), src)
	for _, c := range []struct {
		what    string
		a, b    *Rules
		through string
		want    bool
	}{
		{"the coded rules", d, d, "2027-12-31", true},
		{"from 11 Apr 2027, closed through March", d, later, "2027-03-31", true},
		{"from 11 Apr 2027, closed through April", d, later, "2027-04-30", false},
		// A later date adds a version; the coded 17 Sep 2026 one stays in force before it.
		{"Rs 25,000 from 1 Oct 2026 changes nothing", d, moved, "2027-12-31", true},
		{"brought forward to 1 Sep 2026, closed through August", d, earlier, "2026-08-31", true},
		{"brought forward to 1 Sep 2026, closed through September", d, earlier, "2026-09-30", false},
		{"Rs 26,000 from 17 Sep 2026, closed through September", d, higher, "2026-09-30", false},
		{"back from a later setting", later, d, "2027-03-31", true},
	} {
		if got := SamePFCeilingThrough(c.a, c.b, day(c.through)); got != c.want {
			t.Errorf("%s: %v, want %v", c.what, got, c.want)
		}
	}
}
