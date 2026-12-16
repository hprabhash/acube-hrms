package structure

// A CTC that holds the employer's costs (IMP-189; owner decision 2026-12-16 item 7, BR-PAY-002;
// Codex review of IMP-162, High). On a structure built on this basis, an entered CTC first reserves
// the employer's PF (EPF and EPS, on PF wages after the Code on Wages test and the ceiling in force),
// the employer's ESI when the gross is ESI-covered, and the gratuity provision on Basic; the gross is
// what is left, and the structure splits it (Basic a percentage of that gross). The costs depend on
// the split, so the gross is solved for: the largest whole-rupee gross whose split and costs fit in
// the monthly CTC. Each line is rounded to the rupee as the split always has, so a few rupees of the
// monthly CTC can be left over; they are kept as Rounding, never paid and never lost from the sum.
// Statutory values are the provisional dated defaults; no compliance is claimed.

import (
	"errors"
	"fmt"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Basis is what an annual CTC stands for on a structure.
type Basis string

const (
	// BasisGross: the CTC is the gross and is split whole into earnings (IMP-078); the employer's
	// costs come on top. Every structure before IMP-189 is on this basis.
	BasisGross Basis = "gross"
	// BasisWithEmployerCosts: the CTC holds the employer's costs; the gross is what is left.
	BasisWithEmployerCosts Basis = "with_employer_costs"
)

// Valid says whether b is a basis.
func (b Basis) Valid() bool { return b == BasisGross || b == BasisWithEmployerCosts }

// Reserve is what a CTC holds besides gross.
type Reserve struct {
	// GratuityBP is the gratuity provision, in basis points of the BASIC line (zero: none).
	GratuityBP int64
	// Costs is the employer's PF and ESI on one month split from a gross; covered says whether the
	// gross is taken as ESI-covered. Nil: neither is reserved.
	Costs func(amounts []Amount, gross statutory.Paise, covered bool) (pf, esi statutory.Paise, err error)
	// Covered says whether a gross is ESI-covered. Nil: ESI is not reserved.
	Covered func(gross statutory.Paise) (bool, error)
}

// Derived is one month of a CTC on the with-employer-costs basis.
type Derived struct {
	Gross       statutory.Paise // what the structure splits; the lines add up to it
	Amounts     []Amount        // the structure's lines on the gross, in their order
	EmployerPF  statutory.Paise // EPF and EPS
	EmployerESI statutory.Paise
	Gratuity    statutory.Paise
	Rounding    statutory.Paise // the part of the monthly CTC left over by rounding to the rupee
}

// ErrCTCTooSmall is a CTC that does not cover the employer's costs and the structure's fixed lines.
var ErrCTCTooSmall = errors.New("structure: the CTC does not cover the employer's costs and the fixed amounts")

// gratuityOf is the gratuity provision on the BASIC line, rounded half up to the rupee.
func gratuityOf(amounts []Amount, bp int64) statutory.Paise {
	for _, a := range amounts {
		if a.Code == BasicCode {
			return roundRupee(int64(a.Monthly) * bp / 10000)
		}
	}
	return 0
}

// CostsOn is the employer's costs on one month split from a gross (the template's breakdown):
// PF, ESI when the gross is covered, and the gratuity provision.
func (r Reserve) CostsOn(amounts []Amount, gross statutory.Paise) (pf, esi, gratuity statutory.Paise, err error) {
	covered := false
	if r.Covered != nil {
		if covered, err = r.Covered(gross); err != nil {
			return 0, 0, 0, err
		}
	}
	if r.Costs != nil {
		if pf, esi, err = r.Costs(amounts, gross, covered); err != nil {
			return 0, 0, 0, err
		}
	}
	return pf, esi, gratuityOf(amounts, r.GratuityBP), nil
}

// GrossFromCTC works out the gross an annual CTC leaves once the employer's costs are reserved, and
// its split. When ESI is reserved, the gross is first solved as ESI-covered; if that gross is over
// the ceiling, it is solved again without ESI (that gross is larger still, so over the ceiling too).
// A gross that fits both ways is taken as covered. When no gross fits with ESI reserved (fixed lines
// can put the smallest valid gross over the ceiling), the gross solved without ESI is taken only if
// it is not covered (the Codex review of IMP-189).
func GrossFromCTC(annualCTC statutory.Paise, lines []Line, r Reserve) (Derived, error) {
	if annualCTC <= 0 {
		return Derived{}, fmt.Errorf("structure: CTC must be positive")
	}
	noCovered := false
	if r.Covered != nil {
		d, err := solve(annualCTC, lines, r, true)
		switch {
		case errors.Is(err, ErrCTCTooSmall):
			noCovered = true
		case err != nil:
			return Derived{}, err
		default:
			ok, err := r.Covered(d.Gross)
			if err != nil || ok {
				return d, err
			}
		}
	}
	d, err := solve(annualCTC, lines, r, false)
	if err != nil || !noCovered {
		return d, err
	}
	// Covered, it would owe ESI, which did not fit.
	if ok, err := r.Covered(d.Gross); err != nil || ok {
		return Derived{}, errors.Join(ErrCTCTooSmall, err)
	}
	return d, nil
}

// at is the split of a whole-rupee gross and what it costs: gross plus the employer's costs. A gross
// below the structure's fixed lines is "under".
func at(gross statutory.Paise, lines []Line, r Reserve, covered bool) (d Derived, cost statutory.Paise, under bool, err error) {
	amounts, err := Split(gross*12, lines)
	if errors.Is(err, ErrOverCTC) {
		return Derived{}, 0, true, nil
	}
	if err != nil {
		return Derived{}, 0, false, err
	}
	d = Derived{Gross: gross, Amounts: amounts, Gratuity: gratuityOf(amounts, r.GratuityBP)}
	if r.Costs != nil {
		if d.EmployerPF, d.EmployerESI, err = r.Costs(amounts, gross, covered && r.Covered != nil); err != nil {
			return Derived{}, 0, false, err
		}
	}
	return d, gross + d.EmployerPF + d.EmployerESI + d.Gratuity, false, nil
}

// solve finds the largest whole-rupee gross whose cost fits in the monthly CTC. The cost never falls
// as the gross rises a rupee (each line and each contribution is a non-decreasing rounding of it), so
// "under the fixed lines or within the CTC" holds up to that gross and not beyond: a binary search.
func solve(annualCTC statutory.Paise, lines []Line, r Reserve, covered bool) (Derived, error) {
	monthly := Monthly(annualCTC)
	fits := func(rupees int64) (bool, error) {
		_, cost, under, err := at(statutory.Rupees(rupees), lines, r, covered)
		return under || cost <= monthly, err
	}
	lo, hi := int64(0), int64(monthly)/100+1 // fits(lo) is taken as true; fits(hi) is false
	for hi-lo > 1 {
		mid := lo + (hi-lo)/2
		ok, err := fits(mid)
		if err != nil {
			return Derived{}, err
		}
		if ok {
			lo = mid
		} else {
			hi = mid
		}
	}
	if lo == 0 {
		return Derived{}, ErrCTCTooSmall
	}
	d, cost, under, err := at(statutory.Rupees(lo), lines, r, covered)
	if err != nil {
		return Derived{}, err
	}
	if under {
		return Derived{}, ErrCTCTooSmall
	}
	d.Rounding = monthly - cost
	return d, nil
}
