package statutory

import (
	"testing"
	"time"
)

// IMP-099: Gujarat and West Bengal tables, and exemptions by age and class, from the research of
// 2026-12-14 (STATUTORY_RESEARCH_2026-12-14.md). Provisional defaults; no compliance claimed.

func TestGujaratAndWestBengalProfessionalTax(t *testing.T) {
	d := Defaults()
	cases := []struct {
		state string
		gross Paise
		on    string
		want  Paise
	}{
		{"GJ", Rupees(12000), "2026-12-31", 0},
		{"GJ", Rupees(12001), "2026-12-31", Rupees(200)},
		{"GJ", Rupees(90000), "2026-02-28", Rupees(200)},
		{"WB", Rupees(20000), "2026-10-31", 0},
		{"WB", Rupees(20001), "2026-10-31", Rupees(100)},
		{"WB", Rupees(30000), "2026-10-31", Rupees(100)},
		{"WB", Rupees(30001), "2026-10-31", Rupees(140)},
		{"WB", Rupees(50001), "2026-10-31", Rupees(170)},
		{"WB", Rupees(100000), "2026-10-31", Rupees(170)},
		{"WB", Rupees(100001), "2026-10-31", Rupees(208)},
	}
	for _, c := range cases {
		got, err := d.PTMonthly(c.state, c.gross, time.Month(day(c.on).Month()), PTPerson{}, day(c.on))
		if err != nil {
			t.Errorf("%s %s: %v", c.state, c.gross, err)
			continue
		}
		eq(t, c.state+" "+c.gross.String(), got, c.want)
	}
	// West Bengal's earlier schedule was not researched: a period before 1 October 2026 is
	// refused rather than taxed at an invented rate.
	if _, err := d.PTMonthly("WB", Rupees(40000), time.September, PTPerson{}, day("2026-09-30")); err == nil {
		t.Error("West Bengal before 1 October 2026 must be refused as not configured")
	}
}

func TestProfessionalTaxExemptions(t *testing.T) {
	d := Defaults()
	on := day("2026-12-31")
	cases := []struct {
		name  string
		state string
		p     PTPerson
		want  Paise
	}{
		{"MH 64", "MH", PTPerson{Age: 64}, Rupees(200)},
		{"MH 65", "MH", PTPerson{Age: 65}, 0},
		{"KA 65", "KA", PTPerson{Age: 65}, 0},
		{"TS 70 (no age exemption)", "TS", PTPerson{Age: 70}, Rupees(200)},
		{"MH armed forces", "MH", PTPerson{Class: PTArmedForces}, 0},
		{"MH disability", "MH", PTPerson{Class: PTDisability}, 0},
		{"MH guardian", "MH", PTPerson{Class: PTDisabilityGuardian}, 0},
		{"TS disability", "TS", PTPerson{Class: PTDisability}, 0},
		{"TS guardian (not exempt there)", "TS", PTPerson{Class: PTDisabilityGuardian}, Rupees(200)},
		{"KA armed forces (not in the defaults)", "KA", PTPerson{Class: PTArmedForces}, Rupees(200)},
		{"GJ disability (exemptions not researched)", "GJ", PTPerson{Class: PTDisability}, Rupees(200)},
	}
	for _, c := range cases {
		got, err := d.PTMonthly(c.state, Rupees(40000), time.December, c.p, on)
		if err != nil {
			t.Errorf("%s: %v", c.name, err)
			continue
		}
		eq(t, c.name, got, c.want)
	}
	// Half-yearly Chennai has no exemptions configured, so age changes nothing.
	got, err := d.PTHalfYearly("TN-CHENNAI", Rupees(90000), PTPerson{Age: 80, Class: PTDisability}, on)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "Chennai, 80 with a disability", got, Rupees(1250))
}

func TestPTExemptClassesAreKnown(t *testing.T) {
	for _, r := range Defaults().PTRules {
		for _, c := range r.Exempt {
			if !ValidPTClass(string(c)) {
				t.Errorf("%s: unknown exemption class %q", r.Code, c)
			}
		}
	}
	if ValidPTClass("pilot") || !ValidPTClass("armed_forces") {
		t.Error("ValidPTClass")
	}
}

func TestChennaiSourceVerified(t *testing.T) {
	for _, r := range Defaults().PTRules {
		if r.Code == "TN-CHENNAI" && (r.Source.Tag != TagPrimary || r.Source.Alternative != "") {
			t.Errorf("Chennai source: %+v (the official GCC page confirms the table)", r.Source)
		}
	}
}

func TestPTAge(t *testing.T) {
	born := day("1961-12-31")
	if got := AgeOn(born, day("2026-12-30")); got != 64 {
		t.Errorf("a day before the birthday: %d", got)
	}
	if got := AgeOn(born, day("2026-12-31")); got != 65 {
		t.Errorf("on the birthday: %d", got)
	}
}
