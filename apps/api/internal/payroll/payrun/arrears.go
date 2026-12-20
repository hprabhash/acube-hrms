package payrun

// Arrears from back-dated salary revisions (PAY-005, IMP-093). Provisional defaults under the
// owner's 2026-12-13 decision to go with recommended defaults (BUSINESS_RULE_DECISIONS.md,
// "Arrears from back-dated revisions"):
//   - A month already paid is owed the difference between each component of the revisions now
//     in force in it, split and prorated as the run splits a month (IMP-094), and what it was
//     paid from, as its parts were recorded, less the arrears for that month already paid.
//   - Only a difference above zero is paid; a back-dated decrease is never recovered here.
//   - The taxable and PF-wage parts follow the components, kept between zero and the arrears.

import (
	"fmt"
	"time"
)

// ArrearsCode is the payslip code of the arrears earnings, one a month; it has no component.
const ArrearsCode = "ARREARS"

// ArrearsName is a month's arrears line: "Salary arrears for Mar 2026 (tax year 2025-26)" (Z-23d).
func ArrearsName(month time.Time) string {
	return "Salary arrears for " + month.Format("Jan 2006") + " (tax year " + taxYearName(month) + ")"
}

// taxYearName is the tax year a month belongs to, April to March: "2025-26" for March 2026.
func taxYearName(month time.Time) string {
	y := month.Year()
	if month.Month() < time.April {
		y--
	}
	return fmt.Sprintf("%d-%02d", y, (y+1)%100)
}

// ArrearMonth is an earlier month already paid, as the arrears computation sees it.
type ArrearMonth struct {
	Period     time.Time
	PeriodDays int
	PaidTenths int64
	From, To   time.Time  // the part of the month employed; zero for the whole month
	Paid       []Part     // the parts the month was paid from; nil if it was paid without a salary
	Due        []Revision // the revisions now in force in the month, oldest first
	Prior      Arrear     // arrears for the month already paid in approved runs
	LOPDays    []DatedLOP // the month's unpaid leave as it stands now, weighting Due's parts
}

// Arrear is what one earlier month is owed, with the parts that are taxable and PF wages; below
// zero, what it was paid too much, to recover (Z-23c).
type Arrear struct {
	Period                           time.Time
	Amount, Taxable, Wages, Excluded Paise
	Prior                            Paise // the arrears for the month already paid, when worked out
}

// Arrears works out what each month is still owed; months owed nothing are left out.
func Arrears(months []ArrearMonth) ([]Arrear, error) {
	var out []Arrear
	for _, m := range months {
		total := int64(m.PeriodDays) * 10
		if m.PeriodDays < 1 || m.PaidTenths < 0 || m.PaidTenths > total {
			return nil, fmt.Errorf("%w: arrears for %s: paid days outside the period", ErrInput, m.Period.Format("2006-01"))
		}
		from, to := m.From, m.To
		if from.IsZero() {
			from = m.Period
		}
		if to.IsZero() {
			to = lastDay(m.Period)
		}
		if from.Before(m.Period) || to.After(lastDay(m.Period)) || to.Before(from) {
			return nil, fmt.Errorf("%w: arrears for %s: employed days outside the month", ErrInput, m.Period.Format("2006-01"))
		}
		var dueParts []Part
		if len(m.Due) > 0 {
			if _, err := checkDated(m.LOPDays, from, to); err != nil {
				return nil, err
			}
			segs, err := split(m.Due, from, to, m.PaidTenths, m.LOPDays)
			if err != nil {
				return nil, err
			}
			dueParts = parts(m.Due, segs)
		}
		var due, paid Arrear
		for _, side := range []struct {
			parts []Part
			to    *Arrear
		}{{dueParts, &due}, {m.Paid, &paid}} {
			pays, err := partPay(side.parts, total)
			if err != nil {
				return nil, err
			}
			for _, p := range pays {
				a := p.Amount
				side.to.Amount += a
				if p.Taxable {
					side.to.Taxable += a
				}
				switch p.Class {
				case ClassWages:
					side.to.Wages += a
				case ClassExcluded:
					side.to.Excluded += a
				}
			}
		}
		// Z-23c (D-16 (3)): a month owed less than it was paid is a negative arrear, recovered from
		// later runs; its parts have its sign.
		amount := due.Amount - paid.Amount - m.Prior.Amount
		if amount == 0 {
			continue
		}
		a := Arrear{Period: m.Period, Amount: amount, Prior: m.Prior.Amount,
			Taxable: within(due.Taxable-paid.Taxable-m.Prior.Taxable, amount),
			Wages:   within(due.Wages-paid.Wages-m.Prior.Wages, amount)}
		a.Excluded = within(due.Excluded-paid.Excluded-m.Prior.Excluded, amount-a.Wages)
		out = append(out, a)
	}
	return out, nil
}
