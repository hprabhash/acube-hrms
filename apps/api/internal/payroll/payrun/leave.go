package payrun

// Late unpaid leave (Z-23b, KL-101 part; owner decision D-16 (1), 2026-12-20). Unpaid leave approved,
// or cancelled, after a month's run is approved is charged, or refunded, in a later monthly run as
// its own payslip line. Each earlier month is priced from the salary parts it was paid from: a part
// is owed the change between the days of unpaid leave it charged then and those on its dates now,
// at its salary's daily rate (the month's days, as the month was paid), component by component,
// less what later runs have already adjusted for the month. A charge is a negative earning, so gross,
// PF wages and taxable income fall as they would have in the month itself. DEFAULT (D-10, for the
// adviser): a charge is limited to half the net pay without it, and to the month's regular pay, as
// D-16 (3) limits a back-dated decrease; what is left waits for a later run.

import (
	"fmt"
	"math/big"
	"strconv"
	"strings"
	"time"
)

// LeaveAdjustCode is the payslip code of the adjustment; it has no component.
const LeaveAdjustCode = "LOP_ADJ"

// LeavePart is one salary part of an earlier month as it was paid: its salary, its dates and the
// unpaid leave it charged, in tenths of a day.
type LeavePart struct {
	Salary   []Pay
	From, To time.Time
	Charged  int64
}

// LeaveMonth is an earlier month already paid, with its unpaid leave as it stands now.
type LeaveMonth struct {
	Period     time.Time
	PeriodDays int
	Parts      []LeavePart
	Now        []DatedLOP      // the month's unpaid leave now, by date
	Prior      LeaveAdjustment // what approved later runs have adjusted for the month
}

// LeaveAdjustment is what one earlier month is owed (above zero) or owes (below), with its taxable,
// PF-wage and excluded parts of the same sign. Tenths is the change in days of unpaid leave, more
// leave above zero.
type LeaveAdjustment struct {
	Period                           time.Time
	Tenths                           int64
	Amount, Taxable, Wages, Excluded Paise
	Prior                            Paise // the month's adjustments already approved, when worked out
}

// LeaveAdjustments works out what each earlier month is still owed or owes; months square are left out.
func LeaveAdjustments(months []LeaveMonth) ([]LeaveAdjustment, error) {
	var out []LeaveAdjustment
	for _, m := range months {
		bad := func(why string) error {
			return fmt.Errorf("%w: unpaid leave of %s: %s", ErrInput, m.Period.Format("2006-01"), why)
		}
		if m.PeriodDays < 1 || len(m.Parts) == 0 {
			return nil, bad("no paid parts")
		}
		total := int64(m.PeriodDays) * 10
		end := lastDay(m.Period)
		if _, err := checkDated(m.Now, m.Period, end); err != nil {
			return nil, err
		}
		var due LeaveAdjustment
		for _, p := range m.Parts {
			if p.From.Before(m.Period) || p.To.After(end) || p.To.Before(p.From) {
				return nil, bad("a part outside the month")
			}
			if p.Charged < 0 || p.Charged > int64(days(p.From, p.To))*10 {
				return nil, bad("a part charged more than its days")
			}
			var now int64
			for _, d := range m.Now {
				if !d.Day.Before(p.From) && !d.Day.After(p.To) {
					now += d.Tenths
				}
			}
			delta := now - p.Charged
			if delta == 0 {
				continue
			}
			due.Tenths += delta
			sign, n := Paise(-1), delta // more leave is a charge
			if delta < 0 {
				sign, n = 1, -delta
			}
			pays, err := partPay([]Part{{Salary: p.Salary, PaidTenths: n}}, total)
			if err != nil {
				return nil, err
			}
			for _, x := range pays {
				a := sign * x.Amount
				due.Amount += a
				if x.Taxable {
					due.Taxable += a
				}
				switch x.Class {
				case ClassWages:
					due.Wages += a
				case ClassExcluded:
					due.Excluded += a
				}
			}
		}
		a := LeaveAdjustment{Period: m.Period, Tenths: due.Tenths, Prior: m.Prior.Amount,
			Amount: due.Amount - m.Prior.Amount, Taxable: due.Taxable - m.Prior.Taxable,
			Wages: due.Wages - m.Prior.Wages, Excluded: due.Excluded - m.Prior.Excluded}
		if a.Amount == 0 {
			continue
		}
		// The parts keep the amount's sign and stay within it (a part of the other sign is what is
		// left of an earlier, larger adjustment: it is dropped rather than paid against the amount).
		a.Taxable, a.Wages = within(a.Taxable, a.Amount), within(a.Wages, a.Amount)
		a.Excluded = within(a.Excluded, a.Amount-a.Wages)
		out = append(out, a)
	}
	return out, nil
}

// within keeps v between zero and most, which may be negative.
func within(v, most Paise) Paise {
	if most < 0 {
		return -within(-v, -most)
	}
	return min(max(v, 0), most)
}

// validLeaveAdjustment checks one adjustment handed to Compute: a month before the run's, an amount,
// and parts of its sign within it.
func validLeaveAdjustment(a LeaveAdjustment, period time.Time) bool {
	if !a.Period.Before(period) || a.Period.Day() != 1 {
		return false
	}
	return signedParts(a.Amount, a.Taxable, a.Wages, a.Excluded)
}

// signedParts reports whether an amount is not zero and its taxable, wage and excluded parts have
// its sign and stay within it (an arrear or a late leave adjustment).
func signedParts(amount, taxable, wages, excluded Paise) bool {
	if amount == 0 {
		return false
	}
	if amount < 0 {
		amount, taxable, wages, excluded = -amount, -taxable, -wages, -excluded
	}
	return taxable >= 0 && wages >= 0 && excluded >= 0 && taxable <= amount && wages+excluded <= amount
}

// charge is a late unpaid leave charge or a back-dated decrease to recover, below zero.
type charge struct {
	period   time.Time
	amount   Paise
	recovery bool
	leave    LeaveAdjustment
	arrear   Arrear
}

// RecoveryCode is the payslip code of a back-dated decrease recovered (Z-23c); it has no component.
const RecoveryCode = "SAL_REC"

// recoveryName is the payslip line's name, with what is left to recover when the month's recovery
// was capped: "Excess salary recovered for Oct 2026 (₹12,345 left)".
func recoveryName(month time.Time, left Paise) string {
	name := "Excess salary recovered for " + month.Format("Jan 2006")
	if left > 0 {
		name += " (" + indian(left) + " left)"
	}
	return name
}

// indian is rupees in the Indian grouping (₹12,34,567), with paise only when there are some.
func indian(p Paise) string {
	sign := ""
	if p < 0 {
		sign, p = "-", -p
	}
	whole := strconv.FormatInt(int64(p/100), 10)
	if len(whole) > 3 {
		head, last := whole[:len(whole)-3], whole[len(whole)-3:]
		var groups []string
		for len(head) > 2 {
			groups = append([]string{head[len(head)-2:]}, groups...)
			head = head[:len(head)-2]
		}
		whole = strings.Join(append(append([]string{head}, groups...), last), ",")
	}
	if p%100 != 0 {
		whole += fmt.Sprintf(".%02d", int64(p%100))
	}
	return sign + "₹" + whole
}

// leaveAdjustName is the payslip line's name: "Unpaid leave charged for Oct 2026".
func leaveAdjustName(a LeaveAdjustment) string {
	if a.Amount < 0 {
		return "Unpaid leave charged for " + a.Period.Format("Jan 2006")
	}
	return "Unpaid leave refunded for " + a.Period.Format("Jan 2006")
}

// scale is v * part / whole, truncated toward zero, for the proportional parts of a capped charge
// (in big integers: the product can pass int64 on a large salary).
func scale(v, part, whole Paise) Paise {
	if whole == 0 {
		return 0
	}
	x := new(big.Int).Mul(big.NewInt(int64(v)), big.NewInt(int64(part)))
	return Paise(x.Quo(x, big.NewInt(int64(whole))).Int64())
}
