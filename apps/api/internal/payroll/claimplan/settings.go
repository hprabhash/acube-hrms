package claimplan

// The company's reimbursement settings (IMP-166; owner decision 2026-12-16 item 13, BR-CLM-001):
// a bill upload above a threshold (Rs 500), every claim to the manager first, tax-free benefit types
// off until the CA sets them. The values live in the database (claim_settings, area claims of the
// policy settings framework); these are the rules a claim is checked against with them. Provisional
// defaults; no compliance is claimed.

import (
	"errors"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// MaxBills is how many bill files one claim takes (the upload policy's PerRecord).
const MaxBills = 5

// Settings are a company's reimbursement values in force, with their version and source.
type Settings struct {
	Version       int
	EffectiveFrom time.Time
	Source        string
	// BillThreshold: a claim above it needs an uploaded bill (Rs 500.00 by default).
	BillThreshold Paise
	// ManagerFirst sends every claim to the claimant's approver first, whatever its type says.
	ManagerFirst bool
	// BenefitTypesEnabled lets tax-free benefit types be claimed (off until the CA sets them).
	BenefitTypesEnabled bool
}

// Defaults are the owner's answer of 2026-12-16 (item 13), as the database starts each company.
var Defaults = Settings{BillThreshold: statutory.Rupees(500), ManagerFirst: true}

var (
	// ErrBenefitOff refuses a tax-free benefit type while the company has them off.
	ErrBenefitOff = errors.New("claimplan: tax-free benefit types are off")
	// ErrBillUpload refuses a claim above the threshold without an uploaded bill.
	ErrBillUpload = errors.New("claimplan: a claim above the bill threshold needs an uploaded bill")
	// ErrTooManyBills refuses more bills than a claim takes.
	ErrTooManyBills = errors.New("claimplan: too many bills")
)

// Offers reports whether a type may be claimed under the settings.
func (s Settings) Offers(t Type) bool { return t.Group != Benefit || s.BenefitTypesEnabled }

// NeedsUpload reports whether a claim of amount needs an uploaded bill: above the threshold, never
// at it.
func (s Settings) NeedsUpload(amount Paise) bool { return amount > s.BillThreshold }

// ThresholdFor is the bill threshold a claim of the type follows: the type's own, else the
// company's (Z-26c; D-18 (3)).
func (s Settings) ThresholdFor(t Type) Paise {
	if t.BillThreshold != nil {
		return *t.BillThreshold
	}
	return s.BillThreshold
}

// ManagerStep reports whether a claim of the type goes to the claimant's approver first.
func (s Settings) ManagerStep(t Type) bool { return s.ManagerFirst || t.ManagerStep }

// CheckClaim refuses a claim of amount under the settings: a type that is not offered, too many
// bills, no uploaded bill above the threshold, then Check's rules (an uploaded bill counts as a bill
// kept).
func CheckClaim(s Settings, t Type, amount, used Paise, billKept bool, bills int) error {
	if !s.Offers(t) {
		return ErrBenefitOff
	}
	if bills > MaxBills {
		return ErrTooManyBills
	}
	if err := Check(t, amount, used, billKept || bills > 0); err != nil {
		return err
	}
	if amount > s.ThresholdFor(t) && bills == 0 {
		return ErrBillUpload
	}
	return nil
}
