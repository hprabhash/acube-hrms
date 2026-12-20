// Package loanplan holds the loan and advance rules (IMP-108, BR-LOAN-001 open) and their
// arithmetic: the plan of a request and what a payroll run recovers. Every figure is a
// provisional default, versioned with its source; none is an approved company policy.
package loanplan

import (
	"errors"
	"math/big"
	"sort"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

type Paise = statutory.Paise

// Kind is what an employee borrows.
type Kind string

const (
	Advance Kind = "advance" // a salary advance, up to one month's net pay
	Loan    Kind = "loan"    // a personal loan
)

// Rule is one version of the loan policy: since IMP-164 a company's settings (FromSettings); the
// coded rule below is IMP-108's, kept for its perquisite threshold and its arithmetic tests.
type Rule struct {
	statutory.Version
	SettingsVersion                    int   // the loans settings version (0 for the coded rule)
	Offer                              Offer // the products requests may ask for
	AdvanceNetPercent                  int   // an advance is limited to this share of net pay
	AdvanceMinMonths, AdvanceMaxMonths int
	LoanMinMonths, LoanMaxMonths       int
	LoanLimit                          Paise
	LoanMinServiceYears                int
	InterestFreeUpTo                   Paise        // a loan up to this principal is interest-free
	AnnualRate                         statutory.BP // on the whole principal of a larger loan
	ShareGuidelinePct                  int          // an instalment above this share of net pay is flagged on the page
	PerquisiteThreshold                Paise        // cheap loans above this may be a taxable perquisite (not computed, KL-105)
}

var rules = []Rule{{
	Version: statutory.Version{
		EffectiveFrom: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
		Source: statutory.Source{
			Ref: "Provisional default (owner directive 2026-12-12, BR-LOAN-001 open): illustrative values of the design Loans.dc.html",
			Tag: statutory.TagKnown,
		},
	},
	Offer:             Offer{Advance: true, Loan: true},
	AdvanceNetPercent: 100,
	AdvanceMinMonths:  2, AdvanceMaxMonths: 6,
	LoanMinMonths: 2, LoanMaxMonths: 24,
	LoanLimit:           statutory.Rupees(300000),
	LoanMinServiceYears: 1,
	InterestFreeUpTo:    statutory.Rupees(20000),
	AnnualRate:          600,
	ShareGuidelinePct:   40,
	PerquisiteThreshold: statutory.Rupees(20000),
}}

// RuleOn is the rule in force on a day.
func RuleOn(on time.Time) (Rule, error) {
	sorted := append([]Rule(nil), rules...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].EffectiveFrom.Before(sorted[j].EffectiveFrom) })
	for i := len(sorted) - 1; i >= 0; i-- {
		if !sorted[i].EffectiveFrom.After(on) {
			return sorted[i], nil
		}
	}
	return Rule{}, statutory.ErrNoRule
}

var (
	ErrKind   = errors.New("loanplan: unknown kind")
	ErrAmount = errors.New("loanplan: the amount must be more than zero")
	ErrTenure = errors.New("loanplan: tenure outside the rule")
	ErrLimit  = errors.New("loanplan: above the limit")
)

// Plan is how a request is repaid.
type Plan struct {
	Principal  Paise
	Months     int
	RateBP     statutory.BP
	Instalment Paise // each month's recovery, rounded up to the rupee; the last one is what is left
	Interest   Paise // rounded to the rupee
	Total      Paise // principal plus interest
}

// Tenure is the shortest and longest recovery the rule allows for a kind.
func (r Rule) Tenure(k Kind) (int, int, error) {
	switch k {
	case Advance:
		return r.AdvanceMinMonths, r.AdvanceMaxMonths, nil
	case Loan:
		return r.LoanMinMonths, r.LoanMaxMonths, nil
	}
	return 0, 0, ErrKind
}

// Plan works out the instalments of a request. A product the rule does not offer is ErrOff. The
// advance's limit (a share of net pay, AdvanceLimit) is the caller's to check; the loan's limit is
// checked here.
func (r Rule) Plan(k Kind, principal Paise, months int) (Plan, error) {
	lo, hi, err := r.Tenure(k)
	if err != nil {
		return Plan{}, err
	}
	if !r.Offered(k) {
		return Plan{}, ErrOff
	}
	if principal <= 0 {
		return Plan{}, ErrAmount
	}
	if months < lo || months > hi {
		return Plan{}, ErrTenure
	}
	if k == Loan && principal > r.LoanLimit {
		return Plan{}, ErrLimit
	}
	p := Plan{Principal: principal, Months: months, Total: principal}
	if k == Loan && principal > r.InterestFreeUpTo && r.AnnualRate > 0 {
		p.RateBP = r.AnnualRate
	}
	if p.RateBP == 0 {
		p.Instalment = ceilRupee(new(big.Rat).SetFrac64(int64(principal), int64(months)))
		return p, nil
	}
	// EMI = P·i·(1+i)^n / ((1+i)^n − 1), i = rate ÷ 12, worked exactly.
	i := new(big.Rat).SetFrac64(int64(p.RateBP), 10000*12)
	g := new(big.Rat).Add(big.NewRat(1, 1), i)
	pow := big.NewRat(1, 1)
	for range months {
		pow.Mul(pow, g)
	}
	emi := new(big.Rat).Mul(new(big.Rat).SetInt64(int64(principal)), i)
	emi.Mul(emi, pow)
	emi.Quo(emi, new(big.Rat).Sub(pow, big.NewRat(1, 1)))
	interest := new(big.Rat).Mul(emi, new(big.Rat).SetInt64(int64(months)))
	interest.Sub(interest, new(big.Rat).SetInt64(int64(principal)))
	p.Instalment = ceilRupee(emi)
	p.Interest = roundRupee(interest)
	p.Total = principal + p.Interest
	return p, nil
}

// Row is one month of a plan's schedule (Z-25a, D-17 (4)).
type Row struct {
	Month                                             int
	Opening, Interest, Principal, Instalment, Closing Paise
}

// monthlyInterest is a balance's interest for a share of a month at the plan's rate, to the paisa
// (half up).
func monthlyInterest(p Plan, balance Paise, share *big.Rat) Paise {
	if p.RateBP == 0 || balance <= 0 {
		return 0
	}
	x := new(big.Rat).SetFrac64(int64(balance)*int64(p.RateBP), 10000*12)
	return roundHalfUp(x.Mul(x, share))
}

// Schedule is the plan month by month on the reducing balance (owner decision D-17 (4)): each
// instalment pays the month's interest on the balance, then principal. The last instalment is what
// the plan has left to recover, so the instalments add up to its total and the balance closes at zero.
func Schedule(p Plan) []Row {
	rows := make([]Row, 0, p.Months)
	balance, left := p.Principal, p.Total
	for m := 1; m <= p.Months && left > 0; m++ {
		r := Row{Month: m, Opening: balance}
		if m == p.Months || left <= p.Instalment {
			r.Instalment, r.Principal = left, balance
			r.Interest = left - balance
		} else {
			r.Instalment = p.Instalment
			r.Interest = monthlyInterest(p, balance, big.NewRat(1, 1))
			r.Principal = r.Instalment - r.Interest
		}
		r.Closing = balance - r.Principal
		balance, left = r.Closing, left-r.Instalment
		rows = append(rows, r)
	}
	return rows
}

// Due is what the next regular run recovers before the cap at net pay: the instalment, or what
// is left. When settling early in a run, the month's interest is charged in full (DueBy).
func Due(p Plan, recovered Paise, settle bool) Paise {
	if settle {
		return DueBy(p, recovered, big.NewRat(1, 1))
	}
	left := p.Total - recovered
	if left <= 0 {
		return 0
	}
	return min(p.Instalment, left)
}

// DueBy is what settles a plan early (owner decision D-17 (4)): the balance of the first instalment
// not fully recovered, and its month's interest for the share of the month up to the repayment date,
// less what was recovered of that instalment (it pays the interest first). Never more than the plan
// has left to recover. Before D-17 each recovery counted towards principal and interest in proportion.
func DueBy(p Plan, recovered Paise, share *big.Rat) Paise {
	left := p.Total - recovered
	if left <= 0 {
		return 0
	}
	before := Paise(0)
	for _, r := range Schedule(p) {
		if recovered < before+r.Instalment {
			owed := r.Opening + monthlyInterest(p, r.Opening, share) - (recovered - before)
			return max(0, min(owed, left))
		}
		before += r.Instalment
	}
	return 0
}

// ceilRupee rounds paise up to the next whole rupee.
func ceilRupee(x *big.Rat) Paise {
	q, m := new(big.Int).QuoRem(x.Num(), new(big.Int).Mul(x.Denom(), big.NewInt(100)), new(big.Int))
	r := q.Int64()
	if m.Sign() > 0 {
		r++
	}
	return Paise(r * 100)
}

// roundRupee rounds paise to the nearest rupee, half up.
func roundRupee(x *big.Rat) Paise {
	return Paise(roundHalfUp(new(big.Rat).Quo(x, big.NewRat(100, 1))) * 100)
}

// roundHalfUp rounds a non-negative rational to the nearest whole number, half up.
func roundHalfUp(x *big.Rat) Paise {
	twice := new(big.Int).Mul(x.Num(), big.NewInt(2))
	twice.Add(twice, x.Denom())
	q := new(big.Int).Quo(twice, new(big.Int).Mul(x.Denom(), big.NewInt(2)))
	return Paise(q.Int64())
}

// Opening is the principal still owed at the start of the first instalment not fully recovered,
// the largest balance of its month (Z-25c); zero once the plan is recovered.
func Opening(p Plan, recovered Paise) Paise {
	if p.Total-recovered <= 0 {
		return 0
	}
	before := Paise(0)
	for _, r := range Schedule(p) {
		if recovered < before+r.Instalment {
			return r.Opening
		}
		before += r.Instalment
	}
	return 0
}

// Balance is one loan's principal owed at the month's start and the rate it is charged. Medical
// marks a loan for the medical treatment of a specified disease, and Insured what medical insurance
// reimbursed of it (Z-25d).
type Balance struct {
	Principal Paise
	RateBP    statutory.BP
	Medical   bool
	Insured   Paise
}

// PartOf is a share of a month's amount, to the paisa, half up: a settlement's part month (Z-25d).
func PartOf(p Paise, share *big.Rat) Paise {
	x := new(big.Rat).Mul(new(big.Rat).SetInt64(int64(p)), share)
	q, m := new(big.Int).QuoRem(x.Num(), x.Denom(), new(big.Int))
	if new(big.Int).Mul(m, big.NewInt(2)).Cmp(x.Denom()) >= 0 {
		q.Add(q, big.NewInt(1))
	}
	return Paise(q.Int64())
}

// Perquisite is a month's perquisite on a person's loans from the employer (Z-25c; owner decision
// D-17 (7); provisional rule, D-10): nothing while their balances in all are at most the rule's
// threshold, or while no benchmark rate is entered; above it, each loan's balance at the benchmark
// rate less the rate charged, for a twelfth of a year, to the paisa (half up). Z-25d: while the rule
// exempts medical loans, a medical loan's value is on its insured part only; its whole balance still
// counts towards the threshold.
func Perquisite(rule statutory.LoanPerquisiteRule, loans []Balance) Paise {
	if rule.Benchmark == nil {
		return 0
	}
	var all, out Paise
	for _, l := range loans {
		all += l.Principal
	}
	if all <= rule.Threshold {
		return 0
	}
	for _, l := range loans {
		valued := l.Principal
		if l.Medical && rule.MedicalExempt {
			valued = min(l.Principal, l.Insured)
		}
		if gap := int64(*rule.Benchmark - l.RateBP); gap > 0 && valued > 0 {
			out += Paise((int64(valued)*gap*2 + 120000) / 240000)
		}
	}
	return out
}
