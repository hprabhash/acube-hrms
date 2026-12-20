package payrun

// Off-cycle runs (PAY-005, IMP-092): one-time pay outside the monthly run, such as a bonus or
// a correction. Provisional defaults (owner decision 2026-12-13, "for decisions go with
// defaults please"):
//   - Gross is the one-time earnings, unprorated; one-time deductions are deducted.
//   - EPF is charged on the earnings whose component is PF wages, at the monthly rules; the
//     Code on Wages add-back of excluded pay is not applied to one-time pay. The ceiling is per
//     member per wage month (IMP-193, M1): only the headroom left by the month's approved runs
//     (Employee.PFWagesCharged) is charged.
//   - ESI, professional tax and LWF are not charged. EPS follows the person's EPS membership and
//     age (IMP-191).
//   - TDS is the tax on the extra income at the margin: tax on (projection + taxable
//     earnings) less tax on the projection, never below zero. The projection is the year's
//     projected taxable income from the employee's latest monthly line, or what approved runs
//     paid so far when there is none. Under the old regime the year's professional tax is
//     deducted on both sides: so far, the month's own while its regular run is not approved
//     (monthPaid false, IMP-193), and the months after.

import (
	"fmt"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// ComputeOffCycle works out one employee's one-time pay in an off-cycle run for the month
// starting on period. projected is 0 when the employee has no monthly line to project from.
// monthPaid says the month's regular run is approved, so its salary and professional tax are in
// e.YTD; otherwise they are projected, as OffCycleProjection does.
func ComputeOffCycle(rules *statutory.Rules, period time.Time, s Settings, e Employee, projected Paise, monthPaid bool) (Line, error) {
	if period.Day() != 1 {
		return Line{}, fmt.Errorf("%w: the period starts on the first of a month", ErrInput)
	}
	if len(e.Variable) == 0 {
		return Line{}, fmt.Errorf("%w: employee %s has no one-time pay in the run", ErrInput, e.ID)
	}
	if e.LOPTenths != 0 {
		return Line{}, fmt.Errorf("%w: loss of pay belongs to the monthly run", ErrInput)
	}
	l := Line{EmployeeID: e.ID}
	switch s.Basis {
	case Fixed26:
		l.PeriodDays = 26
	case Fixed30:
		l.PeriodDays = 30
	case Calendar, "":
		l.PeriodDays = days(period, lastDay(period))
	default:
		return Line{}, fmt.Errorf("%w: unknown basis %q", ErrInput, s.Basis)
	}
	l.PaidTenths = int64(l.PeriodDays) * 10
	if e.Held {
		l.Flags = append(l.Flags, FlagHeld)
	}
	if e.NoPAN {
		l.Flags = append(l.Flags, FlagNoPAN)
	}

	var wages, deductions Paise
	for _, p := range e.Variable {
		l.Items = append(l.Items, Item{ComponentID: p.ID, Code: p.Code, Name: p.Name, Kind: p.Kind, Amount: p.Amount})
		if p.Kind == Deduction {
			deductions += p.Amount
			continue
		}
		l.Gross += p.Amount
		l.VariableEarnings += p.Amount
		if p.Taxable {
			l.Taxable += p.Amount
		}
		if p.Class == ClassWages {
			wages += p.Amount
		}
	}
	statutoryItem := func(code, name string, amount Paise) {
		if amount > 0 {
			l.Items = append(l.Items, Item{Code: code, Name: name, Kind: Deduction, Amount: amount})
			deductions += amount
		}
	}
	if s.PF && wages > 0 {
		if err := chargePF(rules, &l, s, e, period, wages); err != nil {
			return Line{}, err
		}
		statutoryItem("EPF", "Employee provident fund", l.PF.Employee)
	}

	if projected == 0 {
		projected = e.YTD.Taxable
	}
	// The tax on the payment is the difference between two computations on the same declaration
	// (IMP-105), so the same deductions apply to both, professional tax included under the old regime
	// (IMP-191, F1: deducted so far and projected for the months after this one). While the month's
	// regular run is not approved, the projection holds its salary, so its tax counts too (IMP-193, L1).
	future, _ := projection(period, e.Exited)
	var monthPT, monthGross Paise
	if !monthPaid && s.PTCode != "" {
		for _, p := range e.Salary {
			if p.Kind == Earning {
				monthGross += p.Amount
			}
		}
		if monthGross > 0 {
			var err error
			monthPT, err = professionalTax(rules, s.PTCode, monthGross, e.YTD.HalfGross, period,
				statutory.PTPerson{Female: e.Female, Age: age(e.Born, lastDay(period)), Class: e.PTClass})
			if err != nil {
				return Line{}, err
			}
		}
	}
	pt, err := yearPT(rules, s, e, period, monthPT, monthGross, future)
	if err != nil {
		return Line{}, err
	}
	// The month's regular run may not be computed yet: the month counts at the salary (KL-104).
	thisHRA, thisBasic := salaryHRABasic(e)
	tax := func(gross Paise) (Paise, error) {
		return yearTax(rules, s, e, period, gross, 0, 0, pt, thisHRA, thisBasic)
	}
	before, err := tax(projected)
	if err != nil {
		return Line{}, err
	}
	l.ProjectedTaxable = projected + l.Taxable
	after, err := tax(l.ProjectedTaxable)
	if err != nil {
		return Line{}, err
	}
	l.TDS = max(0, after-before)
	statutoryItem("TDS", "Income tax (TDS)", l.TDS)

	l.Deductions = deductions
	l.Net = l.Gross - deductions
	switch {
	case l.Net < 0:
		l.Error = ErrNegativeNet
	case !e.HasBank && !e.Held:
		l.Error = ErrNoBank
	}
	return l, nil
}

// OffCycleProjection is the year's projected taxable income that an off-cycle payment is
// taxed against at the margin: what approved runs paid this tax year (e.YTD.Taxable), plus
// the regular taxable salary for each month still to be paid to March or the exit, the
// period's own month included unless its monthly run is already approved (monthPaid). Pass the
// same monthPaid to ComputeOffCycle, so the month's professional tax is projected with its salary.
func OffCycleProjection(period time.Time, e Employee, monthPaid bool) Paise {
	var regular Paise
	for _, p := range e.Salary {
		if p.Kind == Earning && p.Taxable {
			regular += p.Amount
		}
	}
	future, _ := projection(period, e.Exited)
	if !monthPaid {
		future++
	}
	return e.YTD.Taxable + regular*Paise(future)
}
