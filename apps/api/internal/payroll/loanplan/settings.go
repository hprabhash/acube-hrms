package loanplan

// A company's loan settings (IMP-164; owner decision 2026-12-16 item 12, BR-LOAN-001): which
// products are offered and their values, a version of the loans area of the policy settings
// framework (IMP-152). The defaults are salary advances only (up to one month's net pay,
// interest-free, 1 to 3 months since D-81 (3), 00281) with personal loans off and IMP-108's values kept for when they
// are switched on. The cheap-loan perquisite threshold stays the coded tax value (BR-TAX-002).

import (
	"errors"
	"math/big"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Settings is one version of a company's loan settings.
type Settings struct {
	Version       int // the loans area version (0 before the first is recorded)
	EffectiveFrom time.Time
	Source        string

	AdvancesEnabled                    bool
	AdvanceNetPercent                  int // an advance is limited to this share of the latest paid net pay
	AdvanceMinMonths, AdvanceMaxMonths int

	PersonalLoansEnabled         bool
	LoanLimit                    Paise
	LoanMinServiceYears          int
	LoanMinMonths, LoanMaxMonths int
	InterestFreeUpTo             Paise
	AnnualRate                   statutory.BP
	ShareGuidelinePct            int
}

var (
	// ErrSettings is a settings version the arithmetic cannot use.
	ErrSettings = errors.New("loanplan: settings out of range")
	// ErrOff is a product the company does not offer.
	ErrOff = errors.New("loanplan: the company does not offer this product")
)

// FromSettings is the rule a new request follows under a company's settings. The perquisite
// threshold is the coded tax value in force on the day (it is not a company setting).
func FromSettings(s Settings, on time.Time) (Rule, error) {
	if s.AdvanceNetPercent < 1 || s.AdvanceNetPercent > 100 || s.AdvanceMinMonths < 1 || s.AdvanceMinMonths > s.AdvanceMaxMonths ||
		s.LoanMinMonths < 1 || s.LoanMinMonths > s.LoanMaxMonths || s.LoanLimit <= 0 || s.InterestFreeUpTo < 0 ||
		s.AnnualRate < 0 || s.LoanMinServiceYears < 0 {
		return Rule{}, ErrSettings
	}
	coded, err := RuleOn(on)
	if err != nil {
		return Rule{}, err
	}
	return Rule{
		Version:         statutory.Version{EffectiveFrom: s.EffectiveFrom, Source: statutory.Source{Ref: s.Source, Tag: statutory.TagKnown}},
		Offer:           Offer{Advance: s.AdvancesEnabled, Loan: s.PersonalLoansEnabled},
		SettingsVersion: s.Version, AdvanceNetPercent: s.AdvanceNetPercent,
		AdvanceMinMonths: s.AdvanceMinMonths, AdvanceMaxMonths: s.AdvanceMaxMonths,
		LoanMinMonths: s.LoanMinMonths, LoanMaxMonths: s.LoanMaxMonths,
		LoanLimit: s.LoanLimit, LoanMinServiceYears: s.LoanMinServiceYears,
		InterestFreeUpTo: s.InterestFreeUpTo, AnnualRate: s.AnnualRate,
		ShareGuidelinePct:   s.ShareGuidelinePct,
		PerquisiteThreshold: coded.PerquisiteThreshold,
	}, nil
}

// Offer says which products a rule offers.
type Offer struct{ Advance, Loan bool }

// Offered is whether the rule offers a kind.
func (r Rule) Offered(k Kind) bool {
	switch k {
	case Advance:
		return r.Offer.Advance
	case Loan:
		return r.Offer.Loan
	}
	return false
}

// AdvanceLimit is the most an advance can be on a net pay: its AdvanceNetPercent share, rounded
// down to the paisa (100% is the whole net pay).
func (r Rule) AdvanceLimit(net Paise) Paise {
	if net <= 0 {
		return 0
	}
	x := new(big.Int).Mul(big.NewInt(int64(net)), big.NewInt(int64(r.AdvanceNetPercent)))
	return Paise(x.Quo(x, big.NewInt(100)).Int64())
}
