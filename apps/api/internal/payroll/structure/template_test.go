package structure

import (
	"errors"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-162 (owner decision 2026-12-16 item 7): Basic 50% of gross, HRA 40% of Basic (50% in a metro),
// Special the balance, never negative; employer PF and gratuity inside CTC.

func rupees(r int64) statutory.Paise { return statutory.Rupees(r) }

func TestTemplateSplitsGross(t *testing.T) {
	for _, c := range []struct {
		name                string
		tpl                 Template
		gross               int64
		basic, hra, special int64
	}{
		{"defaults, not a metro", Template{BasicBP: 5000, HRABP: 4000}, 50000, 25000, 10000, 15000},
		{"defaults, a metro", Template{BasicBP: 5000, HRABP: 5000}, 50000, 25000, 12500, 12500},
		{"all Basic, no HRA: a zero balance", Template{BasicBP: 10000, HRABP: 0}, 40000, 40000, 0, 0},
		{"a changed percentage", Template{BasicBP: 4000, HRABP: 5000}, 50000, 20000, 10000, 20000},
	} {
		t.Run(c.name, func(t *testing.T) {
			b, err := FromGross(c.tpl, rupees(c.gross), nil)
			if err != nil {
				t.Fatal(err)
			}
			if b.Basic != rupees(c.basic) || b.HRA != rupees(c.hra) || b.Special != rupees(c.special) || b.CTC != rupees(c.gross) {
				t.Fatalf("got basic %s hra %s special %s ctc %s", b.Basic, b.HRA, b.Special, b.CTC)
			}
			if b.Basic+b.HRA+b.Special != b.Gross {
				t.Fatalf("the lines do not add up to the gross")
			}
		})
	}
}

func TestTemplateRoundsEachLineToTheRupee(t *testing.T) {
	// Gross Rs 33,333: Basic 16,666.50 rounds half up to 16,667; HRA 40% of 16,667 = 6,666.80 to 6,667;
	// Special takes the rest exactly.
	b, err := FromGross(Template{BasicBP: 5000, HRABP: 4000}, rupees(33333), nil)
	if err != nil {
		t.Fatal(err)
	}
	if b.Basic != rupees(16667) || b.HRA != rupees(6667) || b.Special != rupees(9999) {
		t.Fatalf("got basic %s hra %s special %s", b.Basic, b.HRA, b.Special)
	}
}

func TestTemplateNeverLeavesANegativeBalance(t *testing.T) {
	for _, tpl := range []Template{{BasicBP: 8000, HRABP: 5000}, {BasicBP: 10000, HRABP: 1}} {
		if err := tpl.Check(); !errors.Is(err, ErrTemplateOverGross) {
			t.Fatalf("%+v: want over gross, got %v", tpl, err)
		}
		if _, err := FromGross(tpl, rupees(50000), nil); !errors.Is(err, ErrTemplateOverGross) {
			t.Fatalf("%+v: FromGross should refuse, got %v", tpl, err)
		}
	}
	for _, tpl := range []Template{{BasicBP: 0, HRABP: 4000}, {BasicBP: 10001, HRABP: 0}, {BasicBP: 5000, HRABP: -1}, {BasicBP: 5000, HRABP: 10001}} {
		if err := tpl.Check(); !errors.Is(err, ErrTemplateRange) {
			t.Fatalf("%+v: want out of range, got %v", tpl, err)
		}
	}
}

func TestTemplateAddsEmployerCostsInsideCTC(t *testing.T) {
	rules := statutory.Defaults()
	on := time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC)
	costs := func(amounts []Amount, _ statutory.Paise, _ bool) (statutory.Paise, statutory.Paise, error) {
		r, err := rules.PF(statutory.CodeWages(amounts[0].Monthly, amounts[1].Monthly+amounts[2].Monthly, 5000), on)
		return r.EmployerEPF + r.EPS, 0, err
	}
	// Gross Rs 50,000: Basic 25,000; PF wages capped at the ceiling in force on the day; gratuity
	// 4.81% of Basic = 1,202.50, rounded to 1,203.
	b, err := FromGross(Template{BasicBP: 5000, HRABP: 4000}, rupees(50000), &Reserve{GratuityBP: 481, Costs: costs})
	if err != nil {
		t.Fatal(err)
	}
	want, err := rules.PF(rupees(25000), on)
	if err != nil {
		t.Fatal(err)
	}
	if b.EmployerPF != want.EmployerEPF+want.EPS || b.EmployerPF == 0 {
		t.Fatalf("employer PF %s, want %s", b.EmployerPF, want.EmployerEPF+want.EPS)
	}
	if b.Gratuity != rupees(1203) || b.CTC != b.Gross+b.EmployerPF+b.Gratuity {
		t.Fatalf("gratuity %s ctc %s", b.Gratuity, b.CTC)
	}
	// Excluded from CTC: gross only.
	b, err = FromGross(Template{BasicBP: 5000, HRABP: 4000}, rupees(50000), nil)
	if err != nil || b.CTC != b.Gross || b.EmployerPF != 0 || b.Gratuity != 0 {
		t.Fatalf("without employer costs: %+v %v", b, err)
	}
	// PF off: no employer PF, gratuity still provided for.
	b, err = FromGross(Template{BasicBP: 5000, HRABP: 4000}, rupees(50000), &Reserve{GratuityBP: 481})
	if err != nil || b.EmployerPF != 0 || b.CTC != b.Gross+rupees(1203) {
		t.Fatalf("PF off: %+v %v", b, err)
	}
}

func TestTemplateLinesMatchAStructure(t *testing.T) {
	lines := Template{BasicBP: 5000, HRABP: 4000}.Lines()
	if len(lines) != 3 || lines[0].Code != BasicCode || lines[0].Calc != PercentCTC || lines[0].Value != 5000 ||
		lines[1].Code != HRACode || lines[1].Calc != PercentBasic || lines[1].Value != 4000 ||
		lines[2].Code != SpecialCode || lines[2].Calc != Balance {
		t.Fatalf("lines %+v", lines)
	}
}
