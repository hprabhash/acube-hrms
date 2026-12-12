// Package structure splits an annual CTC into monthly component amounts by a salary
// structure (PAY-003 "CTC preview"; IMP-078). Provisional: BR-PAY-002 is open, so the CTC
// is taken as the sum of the structure's earnings; employer contributions (PF, ESI) are
// shown beside it by the run, not carved out of it.
package structure

import (
	"errors"
	"fmt"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Calc is how a line's amount is worked out.
type Calc string

const (
	Fixed        Calc = "fixed"         // Value is a monthly amount in paise
	PercentCTC   Calc = "percent_ctc"   // Value is basis points of the monthly CTC
	PercentBasic Calc = "percent_basic" // Value is basis points of the BASIC line
	Balance      Calc = "balance"       // what is left of the monthly CTC
)

// BasicCode is the component code percent-of-basic lines refer to.
const BasicCode = "BASIC"

// Line is one line of a structure, in its order.
type Line struct {
	Code  string
	Calc  Calc
	Value int64
}

// Amount is a component's monthly amount.
type Amount struct {
	Code    string
	Monthly statutory.Paise
}

var (
	ErrOverCTC   = errors.New("structure: the lines come to more than the CTC")
	ErrNoBalance = errors.New("structure: the lines do not add up to the CTC and there is no balance line")
	ErrNoBasic   = errors.New("structure: a percent-of-basic line needs a BASIC line worked out first")
)

// Monthly is the annual CTC over twelve, rounded half up to the paisa.
func Monthly(annual statutory.Paise) statutory.Paise {
	m := int64(annual) / 12
	if int64(annual)%12*2 >= 12 {
		m++
	}
	return statutory.Paise(m)
}

func roundRupee(p int64) statutory.Paise { return statutory.Paise((p + 50) / 100 * 100) }

// Split works out each line's monthly amount. Each line but the balance is rounded half up
// to the rupee; the balance takes the rest, so the lines add up to the monthly CTC exactly.
func Split(annualCTC statutory.Paise, lines []Line) ([]Amount, error) {
	if annualCTC <= 0 {
		return nil, fmt.Errorf("structure: CTC must be positive")
	}
	monthly := int64(Monthly(annualCTC))
	out := make([]Amount, len(lines))
	var basic *statutory.Paise
	balance := -1
	var sum int64
	// Fixed and percent-of-CTC lines first, so BASIC is known before percent-of-basic lines.
	for pass := 0; pass < 2; pass++ {
		for i, l := range lines {
			out[i].Code = l.Code
			var v statutory.Paise
			switch {
			case l.Calc == Balance:
				balance = i
				continue
			case pass == 0 && l.Calc == Fixed:
				v = statutory.Paise(l.Value)
			case pass == 0 && l.Calc == PercentCTC:
				v = roundRupee(monthly * l.Value / 10000)
			case pass == 1 && l.Calc == PercentBasic:
				if basic == nil {
					return nil, ErrNoBasic
				}
				v = roundRupee(int64(*basic) * l.Value / 10000)
			default:
				continue
			}
			out[i].Monthly = v
			sum += int64(v)
			if l.Code == BasicCode && l.Calc != PercentBasic {
				b := v
				basic = &b
			}
		}
	}
	rest := monthly - sum
	switch {
	case rest < 0:
		return nil, ErrOverCTC
	case balance >= 0:
		out[balance].Monthly = statutory.Paise(rest)
	case rest != 0:
		return nil, ErrNoBalance
	}
	return out, nil
}
