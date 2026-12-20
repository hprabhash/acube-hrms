package settlement

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-22a and Z-22b (KL-103; the gratuity defaults of 2026-12-15; owner decision D-10). The fixture
// joined 1 Jan 2020, so gratuity is 121,154 (TestCompute): 30,000 × 15 ÷ 26 × 7 years.
// Gratuity is due 30 days after the LWD of Wednesday 20 Jan 2027: Friday 19 Feb 2027.
func TestGratuityForfeitureCoverageAndInterest(t *testing.T) {
	cases := []struct {
		name     string
		edit     func(*Input, *Settings)
		lines    []string
		gross    Paise
		basisHas map[string]string
		err      error
	}{
		{
			// s.53(6): the amount payroll forfeits comes off the gratuity, with the ground and reason.
			name: "a forfeiture comes off the gratuity",
			edit: func(in *Input, _ *Settings) {
				in.Type = Termination
				in.Forfeiture = &Forfeiture{Amount: rs(21154), Ground: "damage", Reason: "Damaged the server rack"}
			},
			lines:    with("GRATUITY=100000.00"),
			gross:    rs(138709),
			basisHas: map[string]string{"GRATUITY": "21154.00 forfeited under SS Code s.53(6), damage: Damaged the server rack"},
		},
		{
			name: "the whole gratuity may be forfeited",
			edit: func(in *Input, _ *Settings) {
				in.Type = Termination
				in.Forfeiture = &Forfeiture{Amount: rs(121154), Ground: "moral_turpitude", Reason: "Theft at the site"}
			},
			lines: pay,
			gross: rs(38709),
		},
		{
			name: "never more than the gratuity",
			edit: func(in *Input, _ *Settings) {
				in.Type = Termination
				in.Forfeiture = &Forfeiture{Amount: rs(121155), Ground: "misconduct", Reason: "Violence at the site"}
			},
			err: ErrForfeitAboveGratuity,
		},
		{
			name: "only on a termination",
			edit: func(in *Input, _ *Settings) {
				in.Forfeiture = &Forfeiture{Amount: rs(1000), Ground: "misconduct", Reason: "Violence at the site"}
			},
			err: ErrInput,
		},
		{
			// Q5: not covered by Chapter V: a note with the amount, nothing paid.
			name:     "not covered: a note, not a payment",
			edit:     func(_ *Input, s *Settings) { s.GratuityCovered.Value = false },
			lines:    with("GRATUITY_NOT_COVERED=121154.00"),
			gross:    rs(38709),
			basisHas: map[string]string{"GRATUITY_NOT_COVERED": "not covered by Chapter V"},
		},
		{
			// s.56(4): paid 73 days after the due date, at 10% a year: 121,154 × 10% × 73 ÷ 365 = 2,423.08 → 2,423.
			name:     "interest on gratuity paid late",
			edit:     func(in *Input, _ *Settings) { in.PayDate = day("2027-05-03") },
			lines:    with("GRATUITY=121154.00", "GRATUITY_INTEREST=2423.00"),
			gross:    rs(162286),
			basisHas: map[string]string{"GRATUITY_INTEREST": "121154.00 × 10.00% × 73 days ÷ 365, from the due date 19 Feb 2027 to the pay date 3 May 2027 (SS Code s.56(4))"},
		},
		{
			// At the company's rate: 121,154 × 9.5% × 73 ÷ 365 = 2,301.93 → 2,302; on the amount after a forfeiture.
			name: "at the company's rate, on what is paid",
			edit: func(in *Input, s *Settings) {
				in.PayDate, s.GratuityInterestBP.Value = day("2027-05-03"), 950
				in.Type, in.Forfeiture = Termination, &Forfeiture{Amount: rs(21154), Ground: "damage", Reason: "Damaged the server rack"}
			},
			lines: with("GRATUITY=100000.00", "GRATUITY_INTEREST=1900.00"),
			gross: rs(140609),
		},
		{
			name:  "paid on the due date: no interest",
			edit:  func(in *Input, _ *Settings) { in.PayDate = day("2027-02-19") },
			lines: with("GRATUITY=121154.00"),
			gross: rs(159863),
		},
		{
			name:  "not covered: no interest either",
			edit:  func(in *Input, s *Settings) { in.PayDate, s.GratuityCovered.Value = day("2027-05-03"), false },
			lines: with("GRATUITY_NOT_COVERED=121154.00"),
			gross: rs(38709),
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			in, s := base(), DefaultSettings()
			in.Joined, in.EarnedLeave = day("2020-01-01"), 0
			c.edit(&in, &s)
			got, err := Compute(statutory.Defaults(), in, s)
			if c.err != nil {
				if !errors.Is(err, c.err) {
					t.Fatalf("err %v, want %v", err, c.err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if lines := summary(got); !reflect.DeepEqual(lines, c.lines) {
				t.Errorf("lines\n got %v\nwant %v", lines, c.lines)
			}
			if got.Gross != c.gross {
				t.Errorf("gross %s, want %s", got.Gross, c.gross)
			}
			for code, has := range c.basisHas {
				found := false
				for _, l := range got.Lines {
					if l.Code == code {
						found = true
						if !strings.Contains(l.Basis, has) {
							t.Errorf("%s basis %q lacks %q", code, l.Basis, has)
						}
					}
				}
				if !found {
					t.Errorf("no %s line", code)
				}
			}
		})
	}
	s := DefaultSettings()
	if !s.GratuityCovered.Value || s.GratuityInterestBP.Value != 1000 || s.GratuityInterestBP.Source == "" {
		t.Errorf("defaults: covered %v, interest %d bp (%q)", s.GratuityCovered.Value, s.GratuityInterestBP.Value, s.GratuityInterestBP.Source)
	}
	// The interest is not salary for TDS; the gratuity after forfeiture is taxed above the exemption only.
	in := base()
	in.Joined, in.EarnedLeave, in.PayDate = day("2020-01-01"), 0, day("2027-05-03")
	got, err := Compute(statutory.Defaults(), in, s)
	if err != nil {
		t.Fatal(err)
	}
	if ti := TaxableIncome(got, s, map[string]bool{"BASIC": true, "HRA": true, "SPECIAL": true}, 0); ti != rs(38709) {
		t.Errorf("taxable %s, want the salary 38709.00 only", ti)
	}
	_ = time.Now
}
