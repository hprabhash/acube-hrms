package structure

import (
	"errors"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-189 (owner decision 2026-12-16 item 7; BR-PAY-002; Codex High on IMP-162): on a structure whose
// CTC holds the employer's costs, an entered CTC first reserves the employer's PF (EPF and EPS, on PF
// wages after the Code on Wages test and the ceiling in force on the date), the employer's ESI when the
// gross is ESI-covered, and the gratuity provision on Basic; the gross is what is left, split by the
// structure. Each line is rounded to the rupee, so a few rupees of the monthly CTC can be left over.

// The template's lines (Basic 50% of gross, HRA 50% of Basic, Special the balance) with their wage
// classes for the Code on Wages test: Basic is wages, HRA and Special are excluded.
var (
	tplLines   = Template{BasicBP: 5000, HRABP: 5000}.Lines()
	tplClasses = []string{"wages", "excluded", "excluded"}
)

// reserveOn is the employer's costs by the provisional statutory defaults on a date, as the handler
// builds them: PF when deducted, ESI when counted.
func reserveOn(t *testing.T, on time.Time, pf, esi bool) Reserve {
	t.Helper()
	rules := statutory.Defaults()
	r := Reserve{GratuityBP: 481}
	r.Costs = func(amounts []Amount, gross statutory.Paise, covered bool) (statutory.Paise, statutory.Paise, error) {
		var wages, excluded, employerPF, employerESI statutory.Paise
		for i, a := range amounts {
			switch tplClasses[i] {
			case "wages":
				wages += a.Monthly
			case "excluded":
				excluded += a.Monthly
			}
		}
		if pf {
			p, err := rules.PF(statutory.CodeWages(wages, excluded, 5000), on)
			if err != nil {
				return 0, 0, err
			}
			employerPF = p.EmployerEPF + p.EPS
		}
		if covered {
			e, err := rules.ESI(gross, true, on)
			if err != nil {
				return 0, 0, err
			}
			employerESI = e.Employer
		}
		return employerPF, employerESI, nil
	}
	if esi {
		from, _ := statutory.ESIPeriod(on)
		r.Covered = func(gross statutory.Paise) (bool, error) { return rules.ESICovered(gross, false, from) }
	}
	return r
}

func TestGrossFromCTCReservesEmployerCosts(t *testing.T) {
	for _, c := range []struct {
		name                              string
		on                                time.Time
		monthlyCTC                        int64
		pf, esi                           bool
		gross, basic, epf, eesi, gratuity int64
	}{
		// Before 17 Sep 2026 the PF wage ceiling is Rs 15,000: Basic 23,534 is over it, so the employer's
		// PF is 12% of 15,000 = 1,800. Gratuity 4.81% of 23,534 = 1,131.99, to 1,132. 47,068 + 1,800 +
		// 1,132 = 50,000; at 47,069 Basic is 23,535 and the CTC would be 50,001.
		{"ceiling 15,000", time.Date(2026, time.August, 1, 0, 0, 0, 0, time.UTC), 50000, true, false, 47068, 23534, 1800, 0, 1132},
		// From 17 Sep 2026 the ceiling is Rs 25,000 (provisional): PF wages are Basic, 23,062: employer
		// 2,767.44 to 2,767; gratuity 1,109.28 to 1,109. 46,124 + 2,767 + 1,109 = 50,000.
		{"ceiling 25,000", time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), 50000, true, false, 46124, 23062, 2767, 0, 1109},
		// ESI-covered (gross up to Rs 21,000): employer ESI 3.25% rounded up. 17,911: Basic 8,956, PF
		// 1,074.72 to 1,075, ESI 582.11 up to 583, gratuity 430.78 to 431: 20,000 exactly.
		{"ESI-covered", time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), 20000, true, true, 17911, 8956, 1075, 583, 431},
		// PF not deducted: only the gratuity provision, checked by the invariants below.
		{"PF off", time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), 50000, false, false, -1, -1, 0, 0, -1},
	} {
		t.Run(c.name, func(t *testing.T) {
			d, err := GrossFromCTC(rupees(c.monthlyCTC*12), tplLines, reserveOn(t, c.on, c.pf, c.esi))
			if err != nil {
				t.Fatal(err)
			}
			if c.gross >= 0 && (d.Gross != rupees(c.gross) || d.Amounts[0].Monthly != rupees(c.basic) || d.Gratuity != rupees(c.gratuity)) {
				t.Fatalf("gross %s basic %s gratuity %s, want %d %d %d", d.Gross, d.Amounts[0].Monthly, d.Gratuity, c.gross, c.basic, c.gratuity)
			}
			if d.EmployerPF != rupees(c.epf) || d.EmployerESI != rupees(c.eesi) {
				t.Fatalf("employer PF %s ESI %s, want %d %d", d.EmployerPF, d.EmployerESI, c.epf, c.eesi)
			}
			checkDerived(t, rupees(c.monthlyCTC*12), d, reserveOn(t, c.on, c.pf, c.esi))
		})
	}
}

// checkDerived holds for every derivation: the lines add up to the gross, a whole number of rupees;
// gross, the employer's costs and the rounding add up to the monthly CTC exactly; the rounding is not
// negative; and one rupee more of gross would cost more than the CTC.
func checkDerived(t *testing.T, annual statutory.Paise, d Derived, r Reserve) {
	t.Helper()
	monthly := Monthly(annual)
	var sum statutory.Paise
	for _, a := range d.Amounts {
		sum += a.Monthly
	}
	if sum != d.Gross || d.Gross%100 != 0 || d.Gross <= 0 {
		t.Fatalf("lines %s, gross %s", sum, d.Gross)
	}
	if d.Rounding < 0 || d.Gross+d.EmployerPF+d.EmployerESI+d.Gratuity+d.Rounding != monthly {
		t.Fatalf("gross %s + PF %s + ESI %s + gratuity %s + rounding %s is not %s", d.Gross, d.EmployerPF, d.EmployerESI, d.Gratuity, d.Rounding, monthly)
	}
	covered := d.EmployerESI > 0
	next, err := Split((d.Gross+100)*12, tplLines)
	if err != nil {
		t.Fatal(err)
	}
	pf, esi, err := r.Costs(next, d.Gross+100, covered)
	if err != nil {
		t.Fatal(err)
	}
	more := d.Gross + 100 + pf + esi + gratuityOf(next, r.GratuityBP)
	if more <= monthly {
		t.Fatalf("one rupee more of gross (%s) still fits in %s", more, monthly)
	}
}

func TestGrossFromCTCAcrossTheESICeiling(t *testing.T) {
	on := time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC)
	r := reserveOn(t, on, true, true)
	// A CTC whose gross is ESI-covered either way is taken as covered; one whose covered gross would be
	// over Rs 21,000 is not covered, and its gross is over the ceiling too. Every monthly CTC from
	// 22,000 to 25,000 in steps of Rs 7 lands on one side, never in between.
	for ctc := int64(22000); ctc <= 25000; ctc += 7 {
		d, err := GrossFromCTC(rupees(ctc*12), tplLines, r)
		if err != nil {
			t.Fatal(err)
		}
		if d.EmployerESI > 0 && d.Gross > rupees(21000) {
			t.Fatalf("CTC %d: ESI counted on a gross %s over the ceiling", ctc, d.Gross)
		}
		if d.EmployerESI == 0 && d.Gross <= rupees(21000) {
			t.Fatalf("CTC %d: a gross %s within the ceiling without ESI", ctc, d.Gross)
		}
		checkDerived(t, rupees(ctc*12), d, r)
	}
	// Rs 23,000 a month: covered gross 20,599 or so, within the ceiling, so ESI is reserved.
	d, err := GrossFromCTC(rupees(23000*12), tplLines, r)
	if err != nil || d.EmployerESI == 0 {
		t.Fatalf("Rs 23,000: %+v %v", d, err)
	}
	// Rs 24,000 a month: covered gross would be about 21,495, over the ceiling: not covered.
	d, err = GrossFromCTC(rupees(24000*12), tplLines, r)
	if err != nil || d.EmployerESI != 0 || d.Gross <= rupees(21000) {
		t.Fatalf("Rs 24,000: %+v %v", d, err)
	}
}

func TestGrossFromCTCHoldsForManyCTCs(t *testing.T) {
	for _, on := range []time.Time{time.Date(2026, time.August, 1, 0, 0, 0, 0, time.UTC), time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC)} {
		r := reserveOn(t, on, true, true)
		// Annual CTCs with paise and odd rupees, from Rs 1.2 lakh to Rs 60 lakh.
		for annual := int64(12000000); annual <= 600000000; annual = annual*13/10 + 3357 {
			d, err := GrossFromCTC(statutory.Paise(annual), tplLines, r)
			if err != nil {
				t.Fatalf("%d: %v", annual, err)
			}
			checkDerived(t, statutory.Paise(annual), d, r)
			if d.Rounding >= rupees(5) {
				t.Fatalf("%d: rounding %s is more than a few rupees", annual, d.Rounding)
			}
		}
	}
}

func TestGrossFromCTCWithoutCostsIsTheWholeCTC(t *testing.T) {
	// No PF, no ESI and no gratuity: the gross is the monthly CTC to the rupee, the paise left over.
	d, err := GrossFromCTC(statutory.Paise(60000050), tplLines, Reserve{})
	if err != nil {
		t.Fatal(err)
	}
	if d.Gross != rupees(50000) || d.Rounding != 4 || d.EmployerPF != 0 || d.EmployerESI != 0 || d.Gratuity != 0 {
		t.Fatalf("%+v", d)
	}
}

func TestGrossFromCTCRefusals(t *testing.T) {
	r := reserveOn(t, time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), true, false)
	// A fixed line the CTC cannot cover once the employer's costs are reserved.
	fixed := []Line{{Code: BasicCode, Calc: Fixed, Value: int64(rupees(5000))}, {Code: SpecialCode, Calc: Balance}}
	if _, err := GrossFromCTC(rupees(3000*12), fixed, Reserve{GratuityBP: 481}); !errors.Is(err, ErrCTCTooSmall) {
		t.Fatalf("want too small, got %v", err)
	}
	// Covers it: Basic 5,000 fixed, gratuity 241, the rest Special.
	d, err := GrossFromCTC(rupees(8000*12), fixed, Reserve{GratuityBP: 481})
	if err != nil || d.Gross != rupees(7759) || d.Gratuity != rupees(241) {
		t.Fatalf("fixed Basic: %+v %v", d, err)
	}
	if _, err := GrossFromCTC(0, tplLines, r); err == nil {
		t.Fatal("a zero CTC is refused")
	}
	// Without a balance line the lines cannot follow a gross worked out from the CTC.
	noBalance := []Line{{Code: BasicCode, Calc: PercentCTC, Value: 9000}}
	if _, err := GrossFromCTC(rupees(50000*12), noBalance, r); !errors.Is(err, ErrNoBalance) {
		t.Fatalf("want no balance, got %v", err)
	}
	// A rupee a year covers nothing.
	if _, err := GrossFromCTC(rupees(1), tplLines, r); !errors.Is(err, ErrCTCTooSmall) {
		t.Fatalf("want too small, got %v", err)
	}
}

func TestCostsOnAGross(t *testing.T) {
	r := reserveOn(t, time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), true, true)
	for _, c := range []struct {
		gross, pf, esi, gratuity int64
	}{
		{46124, 2767, 0, 1109},  // over the ESI ceiling: no ESI
		{17911, 1075, 583, 431}, // covered
		{21000, 1260, 683, 505}, // at the ceiling: covered; 3.25% of 21,000 = 682.50, up to 683
	} {
		amounts, err := Split(rupees(c.gross*12), tplLines)
		if err != nil {
			t.Fatal(err)
		}
		pf, esi, gratuity, err := r.CostsOn(amounts, rupees(c.gross))
		if err != nil || pf != rupees(c.pf) || esi != rupees(c.esi) || gratuity != rupees(c.gratuity) {
			t.Fatalf("gross %d: PF %s ESI %s gratuity %s (%v)", c.gross, pf, esi, gratuity, err)
		}
	}
	// Nothing reserved: no costs.
	amounts, _ := Split(rupees(50000*12), tplLines)
	if pf, esi, gratuity, err := (Reserve{}).CostsOn(amounts, rupees(50000)); err != nil || pf != 0 || esi != 0 || gratuity != 0 {
		t.Fatalf("no reserve: %s %s %s %v", pf, esi, gratuity, err)
	}
}

// The Codex review of IMP-189 (Medium): a structure with fixed lines has no valid split below them,
// so the search must still find the largest gross that fits, and must not stop short of a CTC just
// above the fixed lines and the reserve. GrossFromCTC is compared with a scan of every whole-rupee
// gross, by the documented rule: the largest gross that fits with ESI reserved, if it is covered;
// otherwise the largest that fits without ESI, if it is not covered; otherwise the CTC is too small.
func TestGrossFromCTCMatchesAScanAboveFixedLines(t *testing.T) {
	on := time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC)
	r := reserveOn(t, on, true, true)
	structures := map[string]struct {
		lines    []Line
		from, to int64 // monthly CTC, rupees
	}{
		// Basic fixed under the ESI ceiling: the smallest valid gross (21,000) is covered.
		"fixed Basic, covered at the smallest gross": {[]Line{{Code: BasicCode, Calc: Fixed, Value: int64(rupees(15000))}, {Code: HRACode, Calc: PercentBasic, Value: 4000}, {Code: SpecialCode, Calc: Balance}}, 21000, 26000},
		// Basic fixed above it: the smallest valid gross (25,200) is over the ESI ceiling.
		"fixed Basic, over the ESI ceiling": {[]Line{{Code: BasicCode, Calc: Fixed, Value: int64(rupees(18000))}, {Code: HRACode, Calc: PercentBasic, Value: 4000}, {Code: SpecialCode, Calc: Balance}}, 25200, 30000},
		// A percentage Basic with a fixed allowance.
		"fixed HRA": {[]Line{{Code: BasicCode, Calc: PercentCTC, Value: 4000}, {Code: HRACode, Calc: Fixed, Value: int64(rupees(8000))}, {Code: SpecialCode, Calc: Balance}}, 12000, 24000},
	}
	for name, st := range structures {
		scan := func(annual statutory.Paise, covered bool) int64 {
			monthly := Monthly(annual)
			for g := int64(monthly) / 100; g >= 1; g-- {
				_, cost, under, err := at(statutory.Rupees(g), st.lines, r, covered)
				if err != nil {
					t.Fatalf("%s: %v", name, err)
				}
				if !under && cost <= monthly {
					return g
				}
			}
			return 0
		}
		covered := func(g int64) bool {
			ok, err := r.Covered(statutory.Rupees(g))
			if err != nil {
				t.Fatal(err)
			}
			return ok
		}
		for m := st.from - 1500; m <= st.to; m += 37 {
			annual := rupees(m*12) + 7
			want := scan(annual, true)
			if want == 0 || !covered(want) {
				first := want
				want = scan(annual, false)
				if first == 0 && want > 0 && covered(want) {
					want = 0
				}
			}
			d, err := GrossFromCTC(annual, st.lines, r)
			switch {
			case want == 0 && !errors.Is(err, ErrCTCTooSmall):
				t.Fatalf("%s, Rs %d a month: want too small, got %+v %v", name, m, d, err)
			case want > 0 && (err != nil || d.Gross != statutory.Rupees(want)):
				t.Fatalf("%s, Rs %d a month: want gross Rs %d, got %+v %v", name, m, want, d, err)
			case want > 0:
				var sum statutory.Paise
				for _, a := range d.Amounts {
					sum += a.Monthly
				}
				if sum != d.Gross || d.Rounding < 0 || d.Gross+d.EmployerPF+d.EmployerESI+d.Gratuity+d.Rounding != Monthly(annual) {
					t.Fatalf("%s, Rs %d a month: the split does not add up: %+v", name, m, d)
				}
			}
		}
	}
}
