package structure

// The company's salary structure template (IMP-162; owner decision 2026-12-16 item 7, BR-PAY-002):
// Basic a percentage of monthly gross (50), HRA a percentage of Basic (40, or 50 where the company
// marks its city a metro), Special allowance the balance, never negative. Employer PF and the
// gratuity provision are inside CTC, on top of gross. Every percentage is a company setting; the
// values are provisional defaults until the CA confirms them.

import (
	"errors"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// The component codes a template structure is built from.
const (
	HRACode     = "HRA"
	SpecialCode = "SPECIAL"
)

// Template is the split of monthly gross, in basis points.
type Template struct {
	BasicBP int64 // Basic, of monthly gross
	HRABP   int64 // HRA, of Basic (the metro or the other rate, as the company chose)
}

var (
	ErrTemplateRange     = errors.New("structure: a template percentage is out of range")
	ErrTemplateOverGross = errors.New("structure: Basic and HRA come to more than the gross")
)

// Check refuses a Basic outside (0, 100%], an HRA outside [0, 100%] and a split whose Basic and
// HRA come to more than the gross (the Special allowance would be negative).
func (t Template) Check() error {
	if t.BasicBP <= 0 || t.BasicBP > 10000 || t.HRABP < 0 || t.HRABP > 10000 {
		return ErrTemplateRange
	}
	if t.BasicBP*(10000+t.HRABP) > 10000*10000 {
		return ErrTemplateOverGross
	}
	return nil
}

// Lines are the structure lines the template gives: BASIC a percentage of the CTC the structure
// splits (the gross, in this product's structures), HRA a percentage of Basic, SPECIAL the balance.
func (t Template) Lines() []Line {
	return []Line{
		{Code: BasicCode, Calc: PercentCTC, Value: t.BasicBP},
		{Code: HRACode, Calc: PercentBasic, Value: t.HRABP},
		{Code: SpecialCode, Calc: Balance},
	}
}

// Breakdown is one month's pay by the template, and the CTC with the employer's costs.
type Breakdown struct {
	Gross, Basic, HRA, Special statutory.Paise
	EmployerPF, Gratuity       statutory.Paise // zero when CTC excludes the employer's costs
	CTC                        statutory.Paise // monthly
}

// Costs are the employer's costs a breakdown adds to gross when CTC includes them.
type Costs struct {
	Include    bool
	GratuityBP int64                                                          // the gratuity provision, of Basic
	PF         func(basic, excluded statutory.Paise) (statutory.Paise, error) // the employer's PF on the month's pay; nil when PF is off
}

// FromGross splits a monthly gross by the template, as a structure built from it would (each
// line but the balance rounded half up to the rupee), and adds the employer's costs.
func FromGross(t Template, monthlyGross statutory.Paise, c Costs) (Breakdown, error) {
	if err := t.Check(); err != nil {
		return Breakdown{}, err
	}
	if monthlyGross <= 0 {
		return Breakdown{}, errors.New("structure: gross must be positive")
	}
	amounts, err := Split(monthlyGross*12, t.Lines())
	if err != nil {
		return Breakdown{}, err
	}
	b := Breakdown{Gross: monthlyGross, Basic: amounts[0].Monthly, HRA: amounts[1].Monthly, Special: amounts[2].Monthly}
	b.CTC = b.Gross
	if !c.Include {
		return b, nil
	}
	b.Gratuity = roundRupee(int64(b.Basic) * c.GratuityBP / 10000)
	if c.PF != nil {
		if b.EmployerPF, err = c.PF(b.Basic, b.HRA+b.Special); err != nil {
			return Breakdown{}, err
		}
	}
	b.CTC += b.EmployerPF + b.Gratuity
	return b, nil
}
