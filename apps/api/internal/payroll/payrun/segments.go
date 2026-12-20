package payrun

// Mid-month salary revisions (PAY-004, PAY-005, IMP-094). Provisional default under the
// owner's 2026-12-13 decision to go with recommended defaults (BUSINESS_RULE_DECISIONS.md,
// "Mid-month salary revisions"):
//   - The employed part of a month is split at each revision's effective date; the first
//     revision covers from the start of the employed part even if it takes effect later.
//   - The month's paid days are shared among the parts by calendar days, in tenths of a day
//     rounded down, the remainder to the last part; loss of pay is so spread over the month.
//   - Each part's components are prorated as a whole month's are (per component, to the
//     rupee, half up) and the same component's amounts are added.

import (
	"fmt"
	"time"
)

// Revision is a salary revision in force for part of a month.
type Revision struct {
	From   time.Time // when it takes effect; ignored for the first, which covers from the start
	Salary []Pay
}

// Part is a revision's share of a month's paid days, as recorded when the month was paid.
type Part struct {
	Salary     []Pay
	PaidTenths int64
}

// DatedLOP is loss of pay on one date (unpaid leave, IMP-095), in tenths of a day: 5 for a
// half day, 10 for a day.
type DatedLOP struct {
	Day    time.Time
	Tenths int64
}

// checkDated refuses dated loss of pay outside from..to, of nothing or more than a day, or on
// a date twice, and returns its total.
func checkDated(dated []DatedLOP, from, to time.Time) (int64, error) {
	var sum int64
	seen := map[time.Time]bool{}
	for _, d := range dated {
		if d.Day.Before(from) || d.Day.After(to) || d.Tenths < 1 || d.Tenths > 10 || seen[d.Day] {
			return 0, fmt.Errorf("%w: loss of pay on %s does not fit the days employed", ErrInput, d.Day.Format(time.DateOnly))
		}
		seen[d.Day] = true
		sum += d.Tenths
	}
	return sum, nil
}

// Segment is the part of the month one revision paid, in the order of the revisions.
type Segment struct {
	From, To   time.Time
	PaidTenths int64
	Amount     Paise // the salary the part paid, its components prorated (Z-23e)
}

// split shares the employed days from..to among revisions and the paid tenths among the
// parts, weighted by each part's calendar days less its dated loss of pay (IMP-095).
func split(revs []Revision, from, to time.Time, paid int64, dated []DatedLOP) ([]Segment, error) {
	segs := make([]Segment, len(revs))
	for i := range revs {
		start := from
		if i > 0 {
			start = revs[i].From
			if !start.After(segs[i-1].From) || start.After(to) {
				return nil, fmt.Errorf("%w: revision from %s is not within the month after the one before", ErrInput, start.Format(time.DateOnly))
			}
			segs[i-1].To = start.AddDate(0, 0, -1)
		}
		segs[i].From = start
	}
	segs[len(segs)-1].To = to
	weights := make([]int64, len(segs))
	var total, used int64
	for i, s := range segs {
		weights[i] = int64(days(s.From, s.To)) * 10
		for _, d := range dated {
			if !d.Day.Before(s.From) && !d.Day.After(s.To) {
				weights[i] -= d.Tenths
			}
		}
		total += weights[i]
	}
	for i := range segs {
		if i == len(segs)-1 || total == 0 {
			segs[len(segs)-1].PaidTenths = paid - used
			break
		}
		segs[i].PaidTenths = paid * weights[i] / total
		used += segs[i].PaidTenths
	}
	return segs, nil
}

// partPay is each component's pay over the parts, prorated per part and added, in the order
// the components first appear.
func partPay(parts []Part, total int64) ([]Pay, error) {
	var out []Pay
	at := map[string]int{}
	for _, part := range parts {
		if part.PaidTenths < 0 || part.PaidTenths > total {
			return nil, fmt.Errorf("%w: a part's paid days are outside the period", ErrInput)
		}
		for _, p := range part.Salary {
			if p.Kind == Deduction {
				return nil, fmt.Errorf("%w: salary line %s is a deduction", ErrInput, p.Code)
			}
			a := prorate(p.Amount, part.PaidTenths, total)
			if i, ok := at[p.ID]; ok {
				out[i].Amount += a
				continue
			}
			at[p.ID] = len(out)
			out = append(out, Pay{Component: p.Component, Amount: a})
		}
	}
	return out, nil
}

// parts pairs the revisions with their segments' paid tenths.
func parts(revs []Revision, segs []Segment) []Part {
	out := make([]Part, len(revs))
	for i, r := range revs {
		out[i] = Part{Salary: r.Salary, PaidTenths: segs[i].PaidTenths}
	}
	return out
}
