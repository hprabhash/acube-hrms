package payrun

// Arrears from back-dated salary revisions (PAY-005, IMP-093). Provisional defaults under the
// owner's 2026-12-13 decision to go with recommended defaults (BUSINESS_RULE_DECISIONS.md,
// "Arrears from back-dated revisions"):
//   - A month already paid is owed the difference between each component of the revision now
//     in force for it and the revision it was paid from, both prorated by that month's paid
//     days as the run prorates (per component, to the rupee), less the arrears for that month
//     already paid.
//   - Only a difference above zero is paid; a back-dated decrease is never recovered here.
//   - The taxable and PF-wage parts follow the components, kept between zero and the arrears.

import (
	"fmt"
	"time"
)

// ArrearsCode is the payslip code of the arrears earning; it has no component.
const ArrearsCode = "ARREARS"

// ArrearMonth is an earlier month already paid, as the arrears computation sees it.
type ArrearMonth struct {
	Period     time.Time
	PeriodDays int
	PaidTenths int64
	Paid       []Pay  // the revision the month was paid from; nil if it was paid without one
	Due        []Pay  // the revision now in force for the month
	Prior      Arrear // arrears for the month already paid in approved runs
}

// Arrear is what one earlier month is owed, with the parts that are taxable and PF wages.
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
		var due, paid Arrear
		for _, side := range []struct {
			pays []Pay
			to   *Arrear
		}{{m.Due, &due}, {m.Paid, &paid}} {
			for _, p := range side.pays {
				if p.Kind == Deduction {
					return nil, fmt.Errorf("%w: salary line %s is a deduction", ErrInput, p.Code)
				}
				a := prorate(p.Amount, m.PaidTenths, total)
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
		amount := due.Amount - paid.Amount - m.Prior.Amount
		if amount <= 0 {
			continue
		}
		within := func(v, most Paise) Paise { return min(max(v, 0), most) }
		a := Arrear{Period: m.Period, Amount: amount, Prior: m.Prior.Amount,
			Taxable: within(due.Taxable-paid.Taxable-m.Prior.Taxable, amount),
			Wages:   within(due.Wages-paid.Wages-m.Prior.Wages, amount)}
		a.Excluded = within(due.Excluded-paid.Excluded-m.Prior.Excluded, amount-a.Wages)
		out = append(out, a)
	}
	return out, nil
}
