package statutory

import (
	"fmt"
	"time"
)

// Regime is the income-tax regime.
type Regime string

const (
	RegimeNew Regime = "new" // the default regime (s.202, Income-tax Act 2025)
	RegimeOld Regime = "old"
)

// Slab charges RateBP on income above Above, up to the next slab.
type Slab struct {
	Above Paise
	Rate  BP
}

// SurchargeBand charges Rate on the tax when income is above Above.
type SurchargeBand struct {
	Above Paise
	Rate  BP
}

// RegimeRule is one regime's slabs, deduction and rebate for a tax year.
type RegimeRule struct {
	StandardDeduction Paise
	Slabs             []Slab // for those under 60, or everyone when no age slabs apply
	SeniorSlabs       []Slab // 60 to 79; nil when the regime has none
	SuperSeniorSlabs  []Slab // 80 and over; nil when the regime has none
	RebateLimit       Paise  // total income up to which the rebate applies
	RebateMax         Paise
	RebateMarginal    bool // tax above the limit cannot exceed income above it
	SurchargeCap      BP   // zero means no cap
	AllowsDeductions  bool // Chapter VI-A style deductions, HRA and home-loan interest
	// AllowsProfessionalTax: professional tax paid is deducted from salary income (IMP-191, F1): the
	// old regime (s.16(iii) of the 1961 Act; the 2025 Act's section not read officially), not the new.
	AllowsProfessionalTax bool
}

// TaxRule is one tax year's income-tax rules.
type TaxRule struct {
	Version
	New          RegimeRule
	Old          RegimeRule
	Surcharge    []SurchargeBand
	CessBP       BP
	Cap80C       Paise
	CapHomeLoan  Paise
	Cap80DSelf   Paise
	Cap80DSenior Paise
	// Z-21 (KL-104): the Income-tax Act 2025's old-regime deductions that were 80DD (s.127), 80DDB
	// (s.128), 80G (s.133: at most this share of the income after the other deductions), 80CCD(1B)
	// (s.124(3)) and 80TTA/80TTB (s.153). 80E (s.129) has no limit.
	Cap80DD            Paise
	Cap80DDSevere      Paise
	Cap80DDB           Paise
	Cap80DDBSenior     Paise
	Cap80GPercent      BP
	CapNPS             Paise
	CapSavingsInterest Paise // savings-account interest, under 60
	CapSeniorInterest  Paise // all deposit interest, 60 and over
	// Z-21e: the yearly rent above which Form No. 124 asks for the landlord's PAN (rule 205, Table
	// Sl. 1); nil asks for it at any rent.
	LandlordPANAbove Paise
}

func (r TaxRule) version() Version { return r.Version }

// LandlordPANAsked is whether Form No. 124 asks for the landlord's PAN at this yearly rent.
func (r TaxRule) LandlordPANAsked(yearlyRent Paise) bool {
	return yearlyRent > 0 && yearlyRent > r.LandlordPANAbove
}

// Deductions are the employee's declared or verified old-regime deductions.
type Deductions struct {
	Section80C        Paise
	Section80DSelf    Paise
	Section80DParents Paise
	SelfSenior        bool // for the 80D cap on the employee's own policy
	ParentsSenior     bool
	HomeLoanInterest  Paise
	HRAExempt         Paise // computed by HRAExemption
	Other             Paise // other deductions the payroll team has verified
	// Z-21 (KL-104): s.127 (80DD) for a dependant with a disability, severe at 80% or more; s.128
	// (80DDB) for treatment, the higher limit for a senior patient; s.129 (80E) education-loan interest;
	// s.133 (80G) donations, the deductible amount after the 50% or 100% rule; s.124(3) (80CCD(1B)) NPS;
	// s.153 (80TTA/80TTB) on interest declared as other income.
	Section80DD     Paise
	Severe80DD      bool
	Section80DDB    Paise
	Senior80DDB     bool
	Section80E      Paise
	Section80G      Paise
	NPS             Paise
	SavingsInterest Paise
	DepositInterest Paise
}

// TaxInput is one employee's year.
type TaxInput struct {
	Regime      Regime
	GrossSalary Paise // projected for the year
	OtherIncome Paise // declared income outside salary (IMP-105): no standard deduction
	// ProfessionalTax is the year's professional tax on the salary (paid and projected); deducted from
	// salary income only where the regime allows it (IMP-191, F1).
	ProfessionalTax Paise
	Deductions      Deductions
	Age             int
	TaxYearStart    time.Time
}

// TaxResult shows each step of the computation.
type TaxResult struct {
	// PAY-012 (IMP-385): what came off before the slabs, for the tax statement. StandardDeduction
	// and ProfessionalTax are what the salary allowed of them; HRAExempt, HomeLoanInterest (capped)
	// and ChapterVIA (every other deduction after its cap, 80G included) only where the regime
	// allows deductions. Gross salary and other income less these is the taxable income, before it
	// is floored at zero.
	StandardDeduction Paise
	ProfessionalTax   Paise
	HRAExempt         Paise
	HomeLoanInterest  Paise
	ChapterVIA        Paise
	Taxable           Paise
	SlabTax           Paise
	Rebate            Paise // the rebate, including marginal relief above the limit
	SurchargeRate     BP
	Surcharge         Paise // after marginal relief
	Cess              Paise
	Total             Paise // rounded to the rupee
	Version           Version
}

func slabTax(slabs []Slab, income Paise) Paise {
	var t Paise
	for i, s := range slabs {
		if income <= s.Above {
			break
		}
		top := income
		if i+1 < len(slabs) && slabs[i+1].Above < income {
			top = slabs[i+1].Above
		}
		t += pct(top-s.Above, s.Rate)
	}
	return t
}

func (g RegimeRule) slabsFor(age int) []Slab {
	switch {
	case age >= 80 && g.SuperSeniorSlabs != nil:
		return g.SuperSeniorSlabs
	case age >= 60 && g.SeniorSlabs != nil:
		return g.SeniorSlabs
	}
	return g.Slabs
}

// afterRebate is the slab tax less the rebate, with marginal relief.
func (g RegimeRule) afterRebate(slabs []Slab, income Paise) (tax, rebate Paise) {
	tax = slabTax(slabs, income)
	switch {
	case income <= g.RebateLimit:
		rebate = min(tax, g.RebateMax)
	case g.RebateMarginal && tax > income-g.RebateLimit:
		rebate = tax - (income - g.RebateLimit)
	}
	return tax, rebate
}

func (t TaxRule) surchargeRate(income Paise, cap BP) (BP, Paise, BP) {
	var rate, prev BP
	var above Paise
	for _, b := range t.Surcharge {
		if income > b.Above {
			prev, rate, above = rate, b.Rate, b.Above
		}
	}
	if cap != 0 {
		rate, prev = min(rate, cap), min(prev, cap)
	}
	return rate, above, prev
}

// TaxRuleOn is the income-tax rule of the tax year starting on taxYearStart (IMP-105: the
// estimate shows its 80C limit).
func (r *Rules) TaxRuleOn(taxYearStart time.Time) (TaxRule, error) {
	return pick(r.TaxRules, taxYearStart)
}

// AnnualTax computes the year's tax on salary.
func (r *Rules) AnnualTax(in TaxInput) (TaxResult, error) {
	rule, err := pick(r.TaxRules, in.TaxYearStart)
	if err != nil {
		return TaxResult{}, err
	}
	var g RegimeRule
	switch in.Regime {
	case RegimeNew:
		g = rule.New
	case RegimeOld:
		g = rule.Old
	default:
		return TaxResult{}, fmt.Errorf("statutory: unknown regime %q", in.Regime)
	}
	fromSalary := g.StandardDeduction
	if g.AllowsProfessionalTax {
		fromSalary += max(in.ProfessionalTax, 0)
	}
	taxable := max(in.GrossSalary-fromSalary, 0) + in.OtherIncome
	// What the salary allowed of the standard deduction, then of professional tax (PAY-012).
	applied := min(fromSalary, max(in.GrossSalary, 0))
	steps := TaxResult{StandardDeduction: min(g.StandardDeduction, applied)}
	steps.ProfessionalTax = applied - steps.StandardDeduction
	if g.AllowsDeductions {
		d := in.Deductions
		cap80D := func(senior bool) Paise {
			if senior {
				return rule.Cap80DSenior
			}
			return rule.Cap80DSelf
		}
		cap80DD, cap80DDB := rule.Cap80DD, rule.Cap80DDB
		if d.Severe80DD {
			cap80DD = rule.Cap80DDSevere
		}
		if d.Senior80DDB {
			cap80DDB = rule.Cap80DDBSenior
		}
		interest := min(max(d.SavingsInterest, 0), rule.CapSavingsInterest)
		if in.Age >= 60 {
			interest = min(max(d.SavingsInterest, 0)+max(d.DepositInterest, 0), rule.CapSeniorInterest)
		}
		steps.HomeLoanInterest, steps.HRAExempt = min(d.HomeLoanInterest, rule.CapHomeLoan), d.HRAExempt
		steps.ChapterVIA = min(d.Section80C, rule.Cap80C) +
			min(d.Section80DSelf, cap80D(d.SelfSenior)) +
			min(d.Section80DParents, cap80D(d.ParentsSenior)) +
			d.Other +
			min(max(d.Section80DD, 0), cap80DD) + min(max(d.Section80DDB, 0), cap80DDB) + max(d.Section80E, 0) +
			min(max(d.NPS, 0), rule.CapNPS) + interest
		taxable -= steps.HomeLoanInterest + steps.HRAExempt + steps.ChapterVIA
		// s.133: donations at most the share of the income left after the other deductions (DEFAULT:
		// every donation within the qualifying limit, the lower reading).
		donation := min(max(d.Section80G, 0), pct(max(taxable, 0), rule.Cap80GPercent))
		taxable -= donation
		steps.ChapterVIA += donation
	}
	taxable = max(taxable, 0)
	slabs := g.slabsFor(in.Age)
	tax, rebate := g.afterRebate(slabs, taxable)
	res := steps
	res.Taxable, res.SlabTax, res.Rebate, res.Version = taxable, tax, rebate, rule.Version
	net := tax - rebate

	rate, above, prev := rule.surchargeRate(taxable, g.SurchargeCap)
	if rate > 0 {
		s := pct(net, rate)
		// Marginal relief: tax and surcharge may not exceed the tax and surcharge at the
		// threshold by more than the income above it.
		atTax, atRebate := g.afterRebate(slabs, above)
		atNet := atTax - atRebate
		limit := atNet + pct(atNet, prev) + (taxable - above) - net
		res.SurchargeRate, res.Surcharge = rate, max(0, min(s, limit))
	}
	res.Cess = pct(net+res.Surcharge, rule.CessBP)
	res.Total = roundRupee(net + res.Surcharge + res.Cess)
	return res, nil
}

// MonthlyTDS spreads the tax still due over the months left, this one included,
// rounded to the rupee. Nothing is deducted once the year's tax is covered.
func MonthlyTDS(annualTax, deductedSoFar Paise, monthsLeft int64) Paise {
	due := annualTax - deductedSoFar
	if due <= 0 {
		return 0
	}
	if monthsLeft < 1 {
		monthsLeft = 1
	}
	return roundRupee(Paise(divRound(int64(due), monthsLeft)))
}

// HRAExemption is the old-regime exemption: the least of the HRA received, the rent
// paid less 10% of salary, and 50% (metro) or 40% of salary. Salary is basic plus DA.
func HRAExemption(hraReceived, rentPaid, salary Paise, metro bool) Paise {
	share := BP(4000)
	if metro {
		share = 5000
	}
	return max(0, min(hraReceived, rentPaid-pct(salary, 1000), pct(salary, share)))
}

// NoPANRule is the deduction from salary for an employee who has not furnished a valid PAN
// (s.206AA of the Income-tax Act 1961; IMP-096): the higher of the tax at the rates in force
// and Rate of the total income, nothing when the income is below the taxable limit.
type NoPANRule struct {
	Version
	Rate BP
}

func (r NoPANRule) version() Version { return r.Version }

// NoPANTax is the year's tax to deduct from the salary of an employee without a valid PAN,
// per CBDT Circular 08/2013 para 4.8.1: nothing when the tax at the rates in force is nil;
// otherwise that tax when its average rate is above the rule's rate, else the rule's rate of
// the total income, without cess.
func (r *Rules) NoPANTax(t TaxResult, taxYearStart time.Time) (Paise, Version, error) {
	rule, err := pick(r.NoPANRules, taxYearStart)
	if err != nil {
		return 0, Version{}, err
	}
	if t.Total <= 0 {
		return 0, rule.Version, nil
	}
	return max(t.Total, pctRupee(t.Taxable, rule.Rate)), rule.Version, nil
}
