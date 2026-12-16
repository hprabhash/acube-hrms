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

// Due is what the next regular run recovers before the cap at net pay: the instalment, or what
// is left. When settling early, the principal still owed: each recovery counts towards
// principal and interest in proportion, and interest not yet due is waived.
func Due(p Plan, recovered Paise, settle bool) Paise {
	left := p.Total - recovered
	if left <= 0 {
		return 0
	}
	if settle {
		paid := new(big.Rat).SetFrac64(int64(recovered)*int64(p.Principal), int64(p.Total))
		owed := p.Principal - roundHalfUp(paid)
		return max(0, min(owed, left))
	}
	return min(p.Instalment, left)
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
