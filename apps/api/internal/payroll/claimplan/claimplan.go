// Package claimplan holds the reimbursement claim rules (IMP-111, BR-CLM-001 and BR-APR-001
// open): the suggested claim types a company may add, the tax year a claim counts in, the checks
// on a claim and whether a claim is taxed. Every figure is a provisional default, versioned with
// its source (STATUTORY_RESEARCH_2026-12-15_REIMBURSEMENTS.md); none is an approved policy.
package claimplan

import (
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

type Paise = statutory.Paise

// Group is what a claim type pays for.
type Group string

const (
	Benefit  Group = "benefit"  // a tax-free benefit, part of CTC, claimed against bills
	Business Group = "business" // a business expense, paid at actuals
)

// Period is how a type's limit runs.
type Period string

const (
	Monthly Period = "month" // the limit is a month's; a tax year allows twelve
	Yearly  Period = "year"
	NoLimit Period = "none" // actuals; the limit note is shown, not checked (KL-106)
)

// Treatment is how a paid claim is taxed.
type Treatment string

const (
	Exempt        Treatment = "exempt"
	OldRegimeOnly Treatment = "old_regime" // exempt under the old regime only
	Taxable       Treatment = "taxable"
)

// TaxedUnder says whether a claim of this treatment is added to taxable salary under a regime.
func (t Treatment) TaxedUnder(r statutory.Regime) bool {
	switch t {
	case Exempt:
		return false
	case OldRegimeOnly:
		return r != statutory.RegimeOld
	}
	return true
}

// Type is one claim type.
type Type struct {
	Code, Name   string
	Group        Group
	Limit        Paise // for Monthly and Yearly
	Period       Period
	LimitNote    string // the policy table's words
	Proof        string
	BillRequired bool
	ManagerStep  bool // the reporting manager approves before payroll verifies
	Tax          Treatment
	Rate         *Rate // a business limit per km, night or day (Z-26a); nil without one
	// BillThreshold is the type's own bill threshold (Z-26c; D-18 (3)): above it a claim needs an
	// uploaded bill. Nil: the company's applies.
	BillThreshold *Paise
}

// YearLimit is the most a tax year allows, or nil without a checked limit.
func (t Type) YearLimit() *Paise {
	var y Paise
	switch t.Period {
	case Monthly:
		y = t.Limit * 12
	case Yearly:
		y = t.Limit
	default:
		return nil
	}
	return &y
}

// Suggested is one version of the suggested claim types.
type Suggested struct {
	statutory.Version
	Types []Type
}

var suggested = []Suggested{{
	Version: statutory.Version{
		EffectiveFrom: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
		Source: statutory.Source{
			Ref: "Provisional default (owner directive 2026-12-12, BR-CLM-001 and BR-APR-001 open): types, limits and proofs are the illustrative values of the design Reimbursements.dc.html; tax treatment from STATUTORY_RESEARCH_2026-12-15_REIMBURSEMENTS.md (secondary sources; fuel official use primary)",
			Tag: statutory.TagSecondary,
		},
	},
	Types: []Type{
		{Code: "FUEL", Name: "Fuel & vehicle upkeep", Group: Benefit, Limit: statutory.Rupees(1600), Period: Monthly, LimitNote: "₹1,600 / month",
			Proof: "Fuel or service bills", BillRequired: true, Tax: Exempt},
		{Code: "PHONE", Name: "Phone & internet", Group: Benefit, Limit: statutory.Rupees(1000), Period: Monthly, LimitNote: "₹1,000 / month",
			Proof: "Bill in employee's name", BillRequired: true, Tax: Exempt},
		{Code: "LTA", Name: "Leave travel (LTA)", Group: Benefit, Limit: statutory.Rupees(30000), Period: Yearly, LimitNote: "₹30,000 / year · 2 trips in 4 years",
			Proof: "Tickets and boarding passes", BillRequired: true, Tax: OldRegimeOnly},
		{Code: "BOOKS", Name: "Books & learning", Group: Benefit, Limit: statutory.Rupees(6000), Period: Yearly, LimitNote: "₹6,000 / year",
			Proof: "Invoice", BillRequired: true, Tax: Taxable},
		{Code: "TRAVEL", Name: "Client travel", Group: Business, Period: NoLimit, LimitNote: "Actuals · economy air above 500 km",
			Proof: "Tickets, cab receipts", ManagerStep: true, Tax: Exempt},
		{Code: "CONVEY", Name: "Local conveyance", Group: Business, Period: NoLimit, LimitNote: "₹8 / km for own vehicle",
			Proof: "Trip log", ManagerStep: true, Tax: Exempt},
		{Code: "HOTEL", Name: "Hotel stay", Group: Business, Period: NoLimit, LimitNote: "₹4,500 / night metro · ₹3,000 others",
			Proof: "Hotel invoice", ManagerStep: true, Tax: Exempt},
		{Code: "MEALS", Name: "Meals on client visits", Group: Business, Period: NoLimit, LimitNote: "₹600 / day",
			Proof: "Restaurant bill", ManagerStep: true, Tax: Exempt},
		{Code: "CERT", Name: "Certification fee", Group: Business, Period: NoLimit, LimitNote: "Actuals · pre-approved certifications",
			Proof: "Exam receipt and certificate", ManagerStep: true, Tax: Exempt},
		{Code: "OTHER", Name: "Other business expense", Group: Business, Period: NoLimit, LimitNote: "Actuals",
			Proof: "Bill or receipt", ManagerStep: true, Tax: Exempt},
	},
}, ownerSet20261216} // IMP-166: the owner's six types from 2026-12-16 (suggested_2026_12_16.go).

// SuggestedOn is the suggested set in force on a day.
func SuggestedOn(on time.Time) (Suggested, error) {
	sorted := append([]Suggested(nil), suggested...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].EffectiveFrom.Before(sorted[j].EffectiveFrom) })
	for i := len(sorted) - 1; i >= 0; i-- {
		if !sorted[i].EffectiveFrom.After(on) {
			return sorted[i], nil
		}
	}
	return Suggested{}, statutory.ErrNoRule
}

// TaxYearStart is the 1 April that starts the tax year of a day.
func TaxYearStart(d time.Time) time.Time {
	y := d.Year()
	if d.Month() < time.April {
		y--
	}
	return time.Date(y, time.April, 1, 0, 0, 0, 0, time.UTC)
}

// MaxAmount is the largest single claim (a provisional guard against typing errors).
var MaxAmount = statutory.Rupees(1000000)

var (
	ErrAmount = errors.New("claimplan: the amount must be more than zero and at most the maximum")
	ErrBill   = errors.New("claimplan: this type needs a bill")
)

// OverLimit reports a claim above what is left of the tax year's limit.
type OverLimit struct{ Left Paise }

func (e *OverLimit) Error() string { return fmt.Sprintf("claimplan: only %s left this year", e.Left) }

// Check refuses a claim of amount, with used already claimed in the tax year.
func Check(t Type, amount, used Paise, billKept bool) error {
	if amount <= 0 || amount > MaxAmount {
		return ErrAmount
	}
	if t.BillRequired && !billKept {
		return ErrBill
	}
	if y := t.YearLimit(); y != nil && used+amount > *y {
		return &OverLimit{Left: max(0, *y-used)}
	}
	return nil
}
