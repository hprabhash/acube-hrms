// Package payrun computes one employee's pay for one month (PAY-005, IMP-079) from their
// salary revision, the month's loss-of-pay days and one-time pay, and the statutory engine.
// It is pure: the caller loads the inputs and stores the result.
//
// The proration and projection rules here are provisional defaults (owner decision
// 2026-12-12; BR-PAY-003 open), recorded in .project/implementation/PAYROLL_STATUTORY_SOURCES.md:
//   - Days in the period are the calendar days of the month, or a fixed 26 or 30.
//   - Paid days are those days less the calendar days not employed (before joining, after
//     exit) and the loss-of-pay days, never below zero. Each salary component is prorated by
//     paid days over the period's days and rounded to the rupee, half up.
//   - One-time pay is not prorated.
//   - PF wages are the "wages" components, with excluded components above half of all
//     remuneration counted back as wages (Code on Wages).
//   - ESI coverage is decided on the full monthly salary; contributions on the month's gross.
//   - TDS projects the tax year as the year so far, this month, and the full regular salary
//     for each month left before March or the exit; the tax still due is spread over the
//     months left, this one included. Under the old regime the year's professional tax (deducted
//     so far, this month's and the projected months') is deducted from salary income (IMP-191, F1).
//   - EPS is not charged for a person HR recorded as outside the pension scheme, nor once they
//     have reached the EPS age limit (58 by default) on the month's first day (IMP-191, E1).
//   - The PF ceiling is per member per wage month (IMP-193, M1): a run charges PF, EPS and EDLI only on
//     the headroom that the month's other approved runs left (Employee.PFWagesCharged).
//   - A month in which the ceiling changes is split by calendar days (IMP-187; EPFO FAQ Q7), and a
//     member outside EPS whose monthly wages are at or below the new ceiling is flagged for HR to enrol
//     (G.S.R. 847(E)).
package payrun

import (
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

type Paise = statutory.Paise

// Basis is how many days a month's pay is spread over.
type Basis string

const (
	Calendar Basis = "calendar"
	Fixed26  Basis = "fixed_26"
	Fixed30  Basis = "fixed_30"
)

const (
	Earning   = "earning"
	Deduction = "deduction"

	ClassWages    = "wages"
	ClassExcluded = "excluded"
	ClassNone     = "none"
)

// Problems that stop a line from being paid. A line with ErrNoSalary is left out of the
// run's totals; the others block approval until fixed (or, for ErrNoBank, held).
const (
	ErrNoSalary    = "no_salary"
	ErrNoBank      = "no_bank"
	ErrNegativeNet = "negative_net"
)

// Flags explain a line on the review tab.
const (
	FlagJoiner = "joiner"
	FlagLeaver = "leaver"
	FlagLOP    = "lop"
	FlagHeld   = "held"
	FlagNoPAN  = "no_pan" // no valid PAN: TDS by the no-PAN rule (IMP-096)
	// FlagLoanShort: net pay could not cover a loan's due recovery; the rest carries to later months (IMP-108).
	FlagLoanShort = "loan_short"
	// FlagEPSEnrol: HR recorded the member as outside EPS, and the month's wage ceiling rose to at or above
	// their monthly wages: G.S.R. 847(E) brings them into EPS from the rise (IMP-187); HR confirms and
	// records the membership. Nothing is charged to EPS until then.
	FlagEPSEnrol = "eps_enrol"
	// FlagEPSCheck (Z-21c, KL-163): the person joined in the month with monthly PF wages above the ceiling
	// on the joining day, and is recorded in EPS: a new EPF member above the ceiling is not in EPS (EPS 2026
	// para 7(1)(i)), one who was a member before stays in it. Payroll checks and records the membership.
	FlagEPSCheck = "eps_check"
)

// ExcludedShare is the Code on Wages limit on excluded components: 50%. Gratuity wages use it too.
const ExcludedShare statutory.BP = 5000

// Settings are the company's payroll settings that the computation reads.
type Settings struct {
	Basis    Basis
	PF, ESI  bool
	PTCode   string // empty when the company deducts no professional tax
	LWFState string // empty when no Labour Welfare Fund applies
	Regime   statutory.Regime
	// EPSAgeLimit is the age at which EPS stops (IMP-191, E1; the company's statutory output setting);
	// zero is statutory.DefaultEPSAgeLimit.
	EPSAgeLimit int
}

// Component is a salary component as configured.
type Component struct {
	ID, Code, Name string
	Kind           string // Earning or Deduction
	Class          string // ClassWages, ClassExcluded or ClassNone
	Taxable        bool
}

// Pay is an amount of one component: monthly for a salary line, as entered for one-time pay.
type Pay struct {
	Component
	Amount Paise
}

// YTD is what earlier approved runs in the same tax year paid.
type YTD struct {
	Taxable   Paise // taxable earnings
	TDS       Paise
	HalfGross Paise // gross in the current professional-tax half-year
	EPF       Paise // employee provident fund deducted (IMP-105: counts towards 80C)
	PT        Paise // professional tax deducted (IMP-191, F1: deducted from income under the old regime)
	Months    int64 // earlier months of the tax year with a regular run (IMP-105: the HRA exemption's months)
	// HRA and Basic paid by those regular runs (KL-104): the HRA exemption counts what was paid, so a
	// month with loss of pay counts less. Basic is the wages-class earnings other than HRA.
	HRA, Basic Paise
}

// Declaration is the employee's latest submitted tax declaration for the tax year (IMP-105).
// Amounts are for the year, but rent, which is monthly.
type Declaration struct {
	Regime           statutory.Regime
	Section80C       Paise // the declared 80C items; Provident Fund is added from payroll
	HomeLoanInterest Paise
	RentMonthly      Paise
	Metro            bool
	OtherIncome      Paise
	PreviousIncome   Paise // from an earlier employer this tax year
	PreviousPF       Paise
	PreviousTDS      Paise
	// Z-21 (KL-104): the Income-tax Act 2025's other old-regime deductions, each limited by the tax rule.
	Section80DSelf    Paise // s.126, self and family; the limit follows the employee's age
	Section80DParents Paise // s.126, parents
	ParentsSenior     bool
	Section80DD       Paise // s.127
	Severe80DD        bool
	Section80DDB      Paise // s.128
	Senior80DDB       bool
	Section80E        Paise // s.129
	Section80G        Paise // s.133, the deductible amount
	NPS               Paise // s.124(3)
	SavingsInterest   Paise // s.153: savings-account interest, part of OtherIncome
	DepositInterest   Paise // s.153: other deposit interest (seniors), part of OtherIncome
}

// Employee is everything the month's computation needs about one person.
type Employee struct {
	ID     string
	Joined time.Time
	Exited *time.Time
	Born   *time.Time
	Salary []Pay // the revision in force on the last day employed in the period; nil if none
	// Earlier revisions in force in the period before Salary, oldest first, and the date Salary
	// took effect; the month is paid in parts (IMP-094). Without them Salary pays the month.
	Earlier    []Revision
	SalaryFrom time.Time
	LOPTenths  int64      // loss-of-pay days, in tenths of a day, LOPDays included
	LOPDays    []DatedLOP // the dated part of LOPTenths: unpaid leave (IMP-095)
	Variable   []Pay      // one-time pay for the month
	Arrears    []Arrear   // arrears for earlier months, paid this month (IMP-093); below zero, recovered (Z-23c)
	// LeaveAdjust is late unpaid leave of earlier months, oldest first: refunds above zero, charges
	// below (Z-23b, D-16 (1)).
	LeaveAdjust []LeaveAdjustment
	Held        bool
	HasBank     bool
	NoPAN       bool              // no valid PAN on file (missing or inoperative), IMP-096
	PANLast5    string            // the operative PAN's last five characters, kept on the line; the engine does not read it
	Female      bool              // recorded as female: PT follows the state's women's table where it has one (IMP-097)
	PTClass     statutory.PTClass // the PT exemption class recorded, if any (IMP-099)
	// EPSNotMember: HR recorded the person as outside the pension scheme (IMP-191, E1), so no EPS is
	// charged and the employer's whole PF share goes to EPF.
	EPSNotMember bool
	// PFOption (Z-21c): EPF on wages above the ceiling, by the employee alone or jointly, and the EPS-1995
	// higher pension. EPSDeferred: the member defers the pension, so EPS goes on to the rule's age (60).
	PFOption    statutory.PFOption
	EPSDeferred bool
	// VPFPercent (UX-D-021; D-78 (4)): the approved voluntary PF in force, a percentage of the month's
	// basic plus DA (wages-class earnings, uncapped); 0 when off. Provisional.
	VPFPercent int
	// PFFullCharged is the EPF wages the month's other approved runs charged in full (above the ceiling
	// for a member with a higher-wage option; else PFWagesCharged), Z-21c.
	PFFullCharged Paise
	// PFWagesCharged is the PF wages other approved runs of the same wage month already charged (IMP-193,
	// M1): the ceiling is per member per month, so this run charges only the headroom left.
	PFWagesCharged Paise
	// Z-21b (S.O. 2351(E)): ESI coverage is decided at the contribution period's start and lasts to
	// its end. ESIStartWages is the monthly earnings of the salary in force on the period's first day
	// (or the joining day, if later), nil if none; ESICoveredEarlier says an approved regular run
	// earlier in the period charged ESI.
	ESIStartWages     *Paise
	ESICoveredEarlier bool
	Declaration       *Declaration // the latest submitted tax declaration, if any (IMP-105)
	Loans             []LoanDue    // approved loans and advances due this month, in loan-number order (IMP-108)
	// LoanPerquisite is the month's perquisite on cheap loans from the employer, taxable and not
	// paid (Z-25c; owner decision D-17 (7)).
	LoanPerquisite Paise
	Claims         []ClaimDue // verified reimbursement claims paid this month (IMP-112)
	// LeaveEncash is leave days closed years encashed under the OSH Code, each priced by the caller
	// (Z-27g, KL-122; owner decision 2026-12-16, F2).
	LeaveEncash []LeaveEncash
	// UnusedBenefits are the unused yearly benefit limits paid in this run (Z-26g).
	UnusedBenefits []UnusedBenefit
	// MedicalBonuses are the maternity medical bonuses paid in this run (Z-29a).
	MedicalBonuses []MedicalBonus
	YTD            YTD
}

// UnusedBenefit is a benefit type's unused yearly limit paid with the tax year's last monthly run
// (Z-26g; D-18 (8)), each priced by the caller.
type UnusedBenefit struct {
	Code, Name string // the claim type's code, and the payslip line's name
	Amount     Paise
}

// MedicalBonus is the maternity medical bonus of one birth (Z-29a; Code on Social Security 2020 s.64),
// priced by the caller; its code is MedicalBonusPrefix and the expected delivery date (YYYYMMDD), so a
// birth's bonus is paid once.
type MedicalBonus struct {
	Code, Name string
	Amount     Paise
}

// MedicalBonusPrefix starts a maternity medical bonus's payslip code.
const MedicalBonusPrefix = "MMB_"

// UnusedBenefitPrefix starts the payslip code of an unused benefit payout: UB_ and the type's code
// (at most 20 characters, as RB_ for claims).
const UnusedBenefitPrefix = "UB_"

// LeaveEncashCode is the payslip code of year-end leave encashment (Z-27g); it has no component.
const LeaveEncashCode = "LEAVE_ENC"

// LeaveEncash is one closed year's encashed days of one leave type (Ref, the closing line), or an
// approved request to encash leave (Request; Ref, the request: Z-92c, D-43), with the line's name
// and its amount as the caller priced it.
type LeaveEncash struct {
	Ref, Days, Name string
	Amount          Paise
	Request         bool
}

// Loan recovery items (IMP-108).
const (
	LoanKindAdvance = "advance"
	LoanKindLoan    = "loan"
	AdvanceCode     = "ADV"
	LoanCode        = "LOAN"
)

// LoanDue is what one loan or advance is due to recover this month, before the cap at net pay.
type LoanDue struct {
	ID   string
	Kind string // LoanKindAdvance or LoanKindLoan
	Due  Paise
}

// LoanRecovery is what a line recovers for one loan.
type LoanRecovery struct {
	ID     string
	Amount Paise
}

// Item is one earning or deduction on the payslip. Statutory deductions have no component.
type Item struct {
	ComponentID string
	Code, Name  string
	Kind        string
	Amount      Paise
}

// Line is one employee's result for the month.
type Line struct {
	EmployeeID       string
	PeriodDays       int
	PaidTenths       int64
	LOPTenths        int64
	LOPLeaveTenths   int64 // the dated part of LOPTenths: unpaid leave (IMP-095)
	Items            []Item
	Gross            Paise
	MonthlyEarnings  Paise // the salary's full-month earnings, before proration
	VariableEarnings Paise // the month's one-time earnings, in gross unprorated
	ArrearsEarnings  Paise // arrears for earlier months, in gross (IMP-093)
	// LeaveAdjustment is the late unpaid leave adjustments in gross, below zero when charged, and
	// LeaveAdjust each month's as applied: a charge may be capped (Z-23b).
	LeaveAdjustment Paise
	LeaveAdjust     []LeaveAdjustment
	// Recovered is the back-dated decreases recovered, below zero, and Recoveries each month's as
	// applied: within half the net, the rest carried forward (Z-23c, D-16 (3)).
	Recovered        Paise
	Recoveries       []Arrear
	Segments         []Segment // the part each revision paid: Earlier's, then Salary's (IMP-094)
	Taxable          Paise
	ProjectedTaxable Paise
	// ProjectedTax is the tax year's tax on ProjectedTaxable (UX-D-027: the payslip's projected annual
	// tax); TaxProjected says it was worked out (not on a line that stopped before tax).
	ProjectedTax   Paise
	TaxProjected   bool
	LoanPerquisite Paise // taxable, in Taxable, and not paid (Z-25c)
	PF             statutory.PFResult
	// PFParts are the parts of a wage month whose ceiling changed in it, as this line charged them
	// (IMP-187); nil when one ceiling covered the month. PFBase is the PF wages before the ceiling.
	PFParts []statutory.PFPart
	PFBase  Paise
	// PFArrears is the part of PF the month's arrears charged (Z-28c2): PF less what the line would
	// charge without them, for an arrear return; zero without arrears.
	PFArrears statutory.PFResult
	// VPF is the month's voluntary PF (UX-D-021): VPFPercent of the wages-class earnings, to the rupee, after EPF and
	// before TDS; with the employee's PF for 80C. Only where EPF is deducted.
	VPF         Paise
	ESIEmployee Paise
	ESIEmployer Paise
	PT          Paise
	LWFEmployee Paise
	LWFEmployer Paise
	TDS         Paise
	Loans       []LoanRecovery // loan and advance recoveries, after TDS (IMP-108)
	Claims      []ClaimPayment // reimbursement claims paid, in gross (IMP-112)
	Reimbursed  Paise          // their total
	LeaveEncash []LeaveEncash  // year-end leave encashment paid, in gross and one-time pay (Z-27g)
	Deductions  Paise
	Net         Paise
	Flags       []string
	Error       string
}

// ErrInput reports inputs that cannot be computed; the caller validates them first.
var ErrInput = errors.New("payrun: invalid input")

func lastDay(period time.Time) time.Time { return period.AddDate(0, 1, -1) }

// days is the number of calendar days from a to b inclusive.
func days(a, b time.Time) int { return int(b.Sub(a).Hours()/24) + 1 }

// prorate is amount × paid / total, rounded to the rupee, half up.
func prorate(amount Paise, paid, total int64) Paise {
	if paid == total {
		return amount
	}
	p := int64(amount) * paid
	r := (p + total*50) / (total * 100) // whole rupees, half up
	return Paise(r * 100)
}

// Compute works out one employee's pay for the month starting on period.
func Compute(rules *statutory.Rules, period time.Time, s Settings, e Employee) (Line, error) {
	if period.Day() != 1 {
		return Line{}, fmt.Errorf("%w: the period starts on the first of a month", ErrInput)
	}
	end := lastDay(period)
	if e.Joined.After(end) || (e.Exited != nil && e.Exited.Before(period)) {
		return Line{}, fmt.Errorf("%w: employee %s was not employed in the period", ErrInput, e.ID)
	}
	if e.LOPTenths < 0 {
		return Line{}, fmt.Errorf("%w: negative loss of pay", ErrInput)
	}

	l := Line{EmployeeID: e.ID, LOPTenths: e.LOPTenths}
	monthDays := days(period, end)
	switch s.Basis {
	case Fixed26:
		l.PeriodDays = 26
	case Fixed30:
		l.PeriodDays = 30
	case Calendar, "":
		l.PeriodDays = monthDays
	default:
		return Line{}, fmt.Errorf("%w: unknown basis %q", ErrInput, s.Basis)
	}
	from, to := period, end
	if e.Joined.After(from) {
		from = e.Joined
		l.Flags = append(l.Flags, FlagJoiner)
	}
	if e.Exited != nil && e.Exited.Before(to) {
		to = *e.Exited
		l.Flags = append(l.Flags, FlagLeaver)
	}
	notEmployed := int64(monthDays - days(from, to))
	available := max(0, int64(l.PeriodDays)-notEmployed) * 10
	if e.LOPTenths > available {
		return Line{}, fmt.Errorf("%w: loss of pay is more than the days employed", ErrInput)
	}
	if dated, err := checkDated(e.LOPDays, from, to); err != nil {
		return Line{}, err
	} else if dated > e.LOPTenths {
		return Line{}, fmt.Errorf("%w: dated loss of pay is more than the loss of pay", ErrInput)
	} else {
		l.LOPLeaveTenths = dated
	}
	l.PaidTenths = available - e.LOPTenths
	if e.LOPTenths > 0 {
		l.Flags = append(l.Flags, FlagLOP)
	}
	if e.Held {
		l.Flags = append(l.Flags, FlagHeld)
	}
	if e.NoPAN {
		l.Flags = append(l.Flags, FlagNoPAN)
	}
	if len(e.Salary) == 0 {
		l.Error = ErrNoSalary
		return l, nil
	}

	total := int64(l.PeriodDays) * 10
	var wages, excluded, regular, regularTaxable, deductions Paise
	add := func(p Pay, amount Paise) {
		l.Items = append(l.Items, Item{ComponentID: p.ID, Code: p.Code, Name: p.Name, Kind: p.Kind, Amount: amount})
		if p.Kind == Deduction {
			deductions += amount
			return
		}
		l.Gross += amount
		if p.Taxable {
			l.Taxable += amount
		}
		switch p.Class {
		case ClassWages:
			wages += amount
		case ClassExcluded:
			excluded += amount
		}
	}
	for _, p := range e.Salary {
		regular += p.Amount
		l.MonthlyEarnings += p.Amount
		if p.Taxable {
			regularTaxable += p.Amount
		}
	}
	revs := append(append([]Revision{}, e.Earlier...), Revision{From: e.SalaryFrom, Salary: e.Salary})
	segs, err := split(revs, from, to, l.PaidTenths, e.LOPDays)
	if err != nil {
		return Line{}, err
	}
	// Z-23e (D-16 (5)): each part's salary, for the payslip; the parts add up to the salary paid.
	for i := range segs {
		for _, p := range revs[i].Salary {
			if p.Kind != Deduction {
				segs[i].Amount += prorate(p.Amount, segs[i].PaidTenths, total)
			}
		}
	}
	l.Segments = segs
	pays, err := partPay(parts(revs, segs), total)
	if err != nil {
		return Line{}, err
	}
	var regularPay Paise // the month's salary as paid, the most a late charge may take
	for _, p := range pays {
		regularPay += p.Amount
		add(p, p.Amount)
	}
	for _, p := range e.Variable {
		if p.Kind != Deduction {
			l.VariableEarnings += p.Amount
		}
		add(p, p.Amount)
	}
	var owed, recover []Arrear
	var arrearWages, arrearExcluded Paise // the owed arrears' PF wage parts (Z-28c2)
	for _, a := range e.Arrears {
		if !signedParts(a.Amount, a.Taxable, a.Wages, a.Excluded) {
			return Line{}, fmt.Errorf("%w: arrears for %s", ErrInput, a.Period.Format("2006-01"))
		}
		if a.Amount < 0 {
			recover = append(recover, a)
			continue
		}
		owed = append(owed, a)
		l.ArrearsEarnings += a.Amount
		l.Taxable += a.Taxable
		wages += a.Wages
		excluded += a.Excluded
		arrearWages += a.Wages
		arrearExcluded += a.Excluded
	}
	// Z-23d (D-16 (4)): one line a month, named with its tax year, for relief on arrears.
	for _, a := range owed {
		l.Items = append(l.Items, Item{Code: ArrearsCode, Name: ArrearsName(a.Period), Kind: Earning, Amount: a.Amount})
	}
	l.Gross += l.ArrearsEarnings
	// Late unpaid leave (Z-23b) and back-dated decreases (Z-23c): refunds in full; charges and
	// recoveries, oldest month first (a month's leave before its recovery), within half the net pay
	// without them and the month's regular pay. The rest waits for a later run.
	adjust := func(a LeaveAdjustment) {
		l.Items = append(l.Items, Item{Code: LeaveAdjustCode, Name: leaveAdjustName(a), Kind: Earning, Amount: a.Amount})
		l.Gross += a.Amount
		l.Taxable += a.Taxable
		wages += a.Wages
		excluded += a.Excluded
		l.LeaveAdjustment += a.Amount
		l.LeaveAdjust = append(l.LeaveAdjust, a)
	}
	var refunds []LeaveAdjustment
	var charges []charge
	for _, a := range e.LeaveAdjust {
		if !validLeaveAdjustment(a, period) {
			return Line{}, fmt.Errorf("%w: unpaid leave adjustment for %s", ErrInput, a.Period.Format("2006-01"))
		}
		if a.Amount > 0 {
			refunds = append(refunds, a)
		} else {
			charges = append(charges, charge{leave: a, period: a.Period, amount: a.Amount})
		}
	}
	for _, a := range recover {
		charges = append(charges, charge{recovery: true, arrear: a, period: a.Period, amount: a.Amount})
	}
	for _, a := range refunds {
		adjust(a)
	}
	if len(charges) > 0 {
		sort.SliceStable(charges, func(i, j int) bool {
			if !charges[i].period.Equal(charges[j].period) {
				return charges[i].period.Before(charges[j].period)
			}
			return !charges[i].recovery && charges[j].recovery
		})
		without := e
		without.LeaveAdjust, without.Arrears = refunds, owed
		base, err := Compute(rules, period, s, without)
		if err != nil {
			return Line{}, err
		}
		room := min(regularPay, base.Net/2)
		if base.Error != "" {
			room = 0
		}
		for _, c := range charges {
			take := min(-c.amount, room)
			if take <= 0 {
				break
			}
			room -= take
			if c.recovery {
				a, name := c.arrear, recoveryName(c.arrear.Period, -c.amount-take)
				if take < -a.Amount { // capped: the parts in proportion
					a.Taxable, a.Wages, a.Excluded = scale(a.Taxable, take, -a.Amount), scale(a.Wages, take, -a.Amount), scale(a.Excluded, take, -a.Amount)
					a.Amount = -take
				}
				l.Items = append(l.Items, Item{Code: RecoveryCode, Name: name, Kind: Earning, Amount: a.Amount})
				l.Gross += a.Amount
				l.Taxable += a.Taxable
				wages += a.Wages
				excluded += a.Excluded
				l.Recovered += a.Amount
				l.Recoveries = append(l.Recoveries, a)
				continue
			}
			a := c.leave
			if take < -a.Amount { // capped: the parts in proportion
				a.Taxable, a.Wages, a.Excluded = scale(a.Taxable, take, -a.Amount), scale(a.Wages, take, -a.Amount), scale(a.Excluded, take, -a.Amount)
				a.Amount = -take
			}
			adjust(a)
		}
	}
	// A charge priced on an earlier month's salary can take more of one class than this month has.
	l.Taxable, wages, excluded = max(l.Taxable, 0), max(wages, 0), max(excluded, 0)
	statutoryItem := func(code, name string, amount Paise) {
		if amount > 0 {
			l.Items = append(l.Items, Item{Code: code, Name: name, Kind: Deduction, Amount: amount})
			deductions += amount
		}
	}

	if s.PF {
		if err := chargePF(rules, &l, s, e, period, statutory.CodeWages(wages, excluded, ExcludedShare)); err != nil {
			return Line{}, err
		}
		// Z-28c2: the PF the arrears charged, as the difference from the month without them.
		if arrearWages > 0 || arrearExcluded > 0 {
			b := l
			if err := chargePF(rules, &b, s, e, period, statutory.CodeWages(max(wages-arrearWages, 0), max(excluded-arrearExcluded, 0), ExcludedShare)); err != nil {
				return Line{}, err
			}
			l.PFArrears = pfDifference(l.PF, b.PF)
		}
		statutoryItem("EPF", "Employee provident fund", l.PF.Employee)
		if e.VPFPercent > 0 && l.PF.Employee > 0 {
			// D-78 (4): of basic plus DA, the wages-class earnings, without the Code on Wages' add-back.
			l.VPF = VPFOf(wages, e.VPFPercent)
			statutoryItem(VPFCode, "Voluntary provident fund", l.VPF)
		}
		if e.EPSNotMember {
			if _, ceiling, ok := rules.CeilingRise(end); ok && monthlyPFWages(e.Salary) <= ceiling {
				l.Flags = append(l.Flags, FlagEPSEnrol)
			}
		} else if !e.Joined.Before(period) && !e.Joined.After(end) {
			ceiling, err := rules.PFCeilingOn(e.Joined)
			if err != nil {
				return Line{}, err
			}
			if monthlyPFWages(e.Salary) > ceiling {
				l.Flags = append(l.Flags, FlagEPSCheck)
			}
		}
	}
	if s.ESI {
		esiFrom, _ := statutory.ESIPeriod(period)
		// The ₹25,000 ceiling for a person with a disability: recorded as the PT class (the same RPwD
		// benchmark disability; a DEFAULT for the adviser to confirm).
		disabled := e.PTClass == statutory.PTDisability
		covered, err := rules.ESICovered(regular, disabled, esiFrom)
		if err != nil {
			return Line{}, err
		}
		if !covered && e.ESIStartWages != nil {
			if covered, err = rules.ESICovered(*e.ESIStartWages, disabled, esiFrom); err != nil {
				return Line{}, err
			}
		}
		covered = covered || e.ESICoveredEarlier
		esi, err := rules.ESI(l.Gross, covered, end)
		if err != nil {
			return Line{}, err
		}
		if covered {
			exempt, err := rules.ESIEmployeeExempt(l.Gross, l.PaidTenths, end)
			if err != nil {
				return Line{}, err
			}
			if exempt {
				esi.Employee = 0
			}
		}
		l.ESIEmployee, l.ESIEmployer = esi.Employee, esi.Employer
		statutoryItem("ESI", "Employee state insurance", esi.Employee)
	}
	if s.PTCode != "" {
		pt, err := professionalTax(rules, s.PTCode, l.Gross, e.YTD.HalfGross, period,
			statutory.PTPerson{Female: e.Female, Age: age(e.Born, lastDay(period)), Class: e.PTClass})
		if err != nil {
			return Line{}, err
		}
		l.PT = pt
		statutoryItem("PT", "Professional tax", pt)
	}
	if s.LWFState != "" {
		lwf, err := rules.LWF(s.LWFState, period.Month(), end)
		if err != nil {
			return Line{}, err
		}
		l.LWFEmployee, l.LWFEmployer = lwf.Employee, lwf.Employer
		statutoryItem("LWF", "Labour welfare fund", lwf.Employee)
	}

	// Claims, after the wages-based deductions and before tax (IMP-112).
	claimsTaxable, err := payClaims(&l, s, e)
	if err != nil {
		return Line{}, err
	}
	l.Taxable += claimsTaxable
	// Z-27g: year-end leave encashment, likewise after the wage-based deductions: not wages for PF or
	// ESI (MoLE FAQ, EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 3), professional tax on the salary
	// alone; fully taxable during service.
	for _, x := range e.LeaveEncash {
		if x.Amount <= 0 {
			return Line{}, fmt.Errorf("%w: year-end leave encashment of %s", ErrInput, x.Amount)
		}
		l.Items = append(l.Items, Item{Code: LeaveEncashCode, Name: x.Name, Kind: Earning, Amount: x.Amount})
		l.Gross += x.Amount
		l.VariableEarnings += x.Amount
		l.Taxable += x.Amount
		l.LeaveEncash = append(l.LeaveEncash, x)
	}
	// Z-26g (D-18 (8)): an unused benefit paid out, likewise: taxable pay, paid after the wage-based
	// deductions like the claims it stands in for, not wages (provisional, IMP-283).
	for _, x := range e.UnusedBenefits {
		if x.Amount <= 0 {
			return Line{}, fmt.Errorf("%w: unused benefit payout of %s", ErrInput, x.Amount)
		}
		l.Items = append(l.Items, Item{Code: UnusedBenefitPrefix + x.Code, Name: x.Name, Kind: Earning, Amount: x.Amount})
		l.Gross += x.Amount
		l.VariableEarnings += x.Amount
		l.Taxable += x.Amount
	}
	// Z-29a (s.64): the maternity medical bonus, likewise: taxable one-time pay, not wages (provisional, IMP-293).
	for _, x := range e.MedicalBonuses {
		if x.Amount <= 0 {
			return Line{}, fmt.Errorf("%w: maternity medical bonus of %s", ErrInput, x.Amount)
		}
		l.Items = append(l.Items, Item{Code: x.Code, Name: x.Name, Kind: Earning, Amount: x.Amount})
		l.Gross += x.Amount
		l.VariableEarnings += x.Amount
		l.Taxable += x.Amount
	}
	// Z-25c: the loan perquisite is taxed in its month only; each month adds its own, so the
	// projection does not assume the balance stays (it falls as the loan is repaid).
	l.LoanPerquisite = e.LoanPerquisite
	l.Taxable += e.LoanPerquisite

	future, left := projection(period, e.Exited)
	l.ProjectedTaxable = e.YTD.Taxable + l.Taxable + regularTaxable*Paise(future)
	pt, err := yearPT(rules, s, e, period, l.PT, l.Gross, future)
	if err != nil {
		return Line{}, err
	}
	thisHRA, thisBasic := paidHRABasic(e, l.Items)
	tax, err := yearTax(rules, s, e, period, l.ProjectedTaxable, l.PF.Employee+l.VPF, future, pt, thisHRA, thisBasic)
	if err != nil {
		return Line{}, err
	}
	l.ProjectedTax, l.TaxProjected = tax, true
	deducted := e.YTD.TDS
	if e.Declaration != nil {
		deducted += e.Declaration.PreviousTDS
	}
	l.TDS = statutory.MonthlyTDS(tax, deducted, left)
	statutoryItem("TDS", "Income tax (TDS)", l.TDS)

	// Loans and advances, after tax, never taking net pay below zero (IMP-108).
	for _, d := range e.Loans {
		amount := max(0, min(d.Due, l.Gross-deductions))
		if amount < d.Due && (len(l.Flags) == 0 || l.Flags[len(l.Flags)-1] != FlagLoanShort) {
			l.Flags = append(l.Flags, FlagLoanShort)
		}
		if amount == 0 {
			continue
		}
		code, name := LoanCode, "Loan recovery"
		if d.Kind == LoanKindAdvance {
			code, name = AdvanceCode, "Salary advance recovery"
		}
		l.Items = append(l.Items, Item{Code: code, Name: name, Kind: Deduction, Amount: amount})
		l.Loans = append(l.Loans, LoanRecovery{ID: d.ID, Amount: amount})
		deductions += amount
	}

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

// yearTax is the tax year's tax on the projected salary: at the rates in force, or for an
// employee without a valid PAN by the no-PAN rule (IMP-096). A submitted declaration chooses the
// regime and adds other and earlier employers' income and, under the old regime, 80C (with
// Provident Fund), home-loan interest and the HRA exemption (IMP-105). pt is the year's professional
// tax, deducted from salary income where the regime allows it (IMP-191, F1). thisHRA and thisBasic are
// what this month pays of them (KL-104).
func yearTax(rules *statutory.Rules, s Settings, e Employee, period time.Time, gross, pfMonth Paise, future int64, pt, thisHRA, thisBasic Paise) (Paise, error) {
	in := statutory.TaxInput{Regime: regime(s, e), GrossSalary: gross, ProfessionalTax: pt, Age: age(e.Born, taxYearEnd(period)),
		TaxYearStart: taxYearStart(period)}
	if d := e.Declaration; d != nil {
		in.Regime = d.Regime
		in.GrossSalary += d.PreviousIncome
		in.OtherIncome = d.OtherIncome
		hraMonthly, basicMonthly := salaryHRABasic(e)
		// The exemption covers the months the projection holds: earlier months as paid, this one as
		// computed and the rest at the salary (KL-104); the rent is for every one of them.
		months := Paise(e.YTD.Months + 1 + future)
		hraPaid := e.YTD.HRA + thisHRA + hraMonthly*Paise(future)
		basicPaid := e.YTD.Basic + thisBasic + basicMonthly*Paise(future)
		in.Deductions = statutory.Deductions{
			Section80C:       d.Section80C + e.YTD.EPF + pfMonth*Paise(1+future) + d.PreviousPF,
			HomeLoanInterest: d.HomeLoanInterest,
			HRAExempt:        statutory.HRAExemption(hraPaid, d.RentMonthly*months, basicPaid, d.Metro),
			Section80DSelf:   d.Section80DSelf, Section80DParents: d.Section80DParents,
			SelfSenior: in.Age >= 60, ParentsSenior: d.ParentsSenior,
			Section80DD: d.Section80DD, Severe80DD: d.Severe80DD, Section80DDB: d.Section80DDB, Senior80DDB: d.Senior80DDB,
			Section80E: d.Section80E, Section80G: d.Section80G, NPS: d.NPS,
			SavingsInterest: d.SavingsInterest, DepositInterest: d.DepositInterest,
		}
	}
	r, err := rules.AnnualTax(in)
	if err != nil || !e.NoPAN {
		return r.Total, err
	}
	t, _, err := rules.NoPANTax(r, taxYearStart(period))
	return t, err
}

// chargePF puts the month's PF on the line (IMP-193, IMP-187): on raw PF wages, after what the month's
// other approved runs charged, the month split by calendar days where its ceiling changed.
func chargePF(rules *statutory.Rules, l *Line, s Settings, e Employee, period time.Time, raw Paise) error {
	eps := epsApplies(rules, s, e, period)
	pf, parts, err := rules.PFAfterParts(e.PFWagesCharged, raw, lastDay(period), eps)
	if err != nil {
		return err
	}
	// Z-21c: the member's option on the full wages.
	if pf, err = rules.HigherWagesPF(pf, e.PFFullCharged, raw, lastDay(period), e.PFOption, eps); err != nil {
		return err
	}
	l.PF, l.PFParts, l.PFBase = pf, parts, raw
	return nil
}

// pfDifference is what one PF charge has above another, part by part, never below zero.
func pfDifference(with, without statutory.PFResult) statutory.PFResult {
	d := func(a, b Paise) Paise { return max(a-b, 0) }
	return statutory.PFResult{Wages: d(with.Wages, without.Wages), EPSWages: d(with.EPSWages, without.EPSWages),
		EDLIWages: d(with.EDLIWages, without.EDLIWages), EPSGovtWages: d(with.EPSGovtWages, without.EPSGovtWages),
		Employee: d(with.Employee, without.Employee), EmployerEPF: d(with.EmployerEPF, without.EmployerEPF), EPS: d(with.EPS, without.EPS),
		EDLI: d(with.EDLI, without.EDLI), Admin: d(with.Admin, without.Admin), Version: with.Version}
}

// monthlyPFWages are a salary's full-month PF wages: its wage components with excluded pay above half
// counted back (Code on Wages), before loss of pay and proration (IMP-187: the wages G.S.R. 847(E) reads).
func monthlyPFWages(salary []Pay) Paise {
	var wages, excluded Paise
	for _, p := range salary {
		switch {
		case p.Kind != Earning:
		case p.Class == ClassWages:
			wages += p.Amount
		case p.Class == ClassExcluded:
			excluded += p.Amount
		}
	}
	return statutory.CodeWages(wages, excluded, ExcludedShare)
}

// epsApplies says whether the month charges EPS (IMP-191, E1): not for a person HR recorded as
// outside the scheme, nor once they have reached the company's EPS age limit on the month's first day
// (for a member who deferred the pension, the rule's deferred pension age; Z-21c).
func epsApplies(rules *statutory.Rules, s Settings, e Employee, period time.Time) bool {
	return statutory.EPSApplies(e.Born, period, rules.EPSAgeLimitFor(s.EPSAgeLimit, e.EPSDeferred, lastDay(period)), e.EPSNotMember)
}

// yearPT is the tax year's professional tax for the TDS projection (IMP-191, F1): what approved runs
// deducted, this month's, and the tax on the regular monthly earnings for each later month the
// projection holds (monthly schemes each month; half-yearly schemes in September and March on the
// half-year's income, this half-year's earlier gross and this month's included). Nothing is projected
// when no professional tax applies.
func yearPT(rules *statutory.Rules, s Settings, e Employee, period time.Time, month, gross Paise, future int64) (Paise, error) {
	total := e.YTD.PT + month
	if s.PTCode == "" || future == 0 {
		return total, nil
	}
	var regular Paise
	for _, p := range e.Salary {
		if p.Kind == Earning {
			regular += p.Amount
		}
	}
	half := e.YTD.HalfGross + gross
	m := period
	for i := int64(0); i < future; i++ {
		m = m.AddDate(0, 1, 0)
		end := lastDay(m)
		person := statutory.PTPerson{Female: e.Female, Age: age(e.Born, end), Class: e.PTClass}
		halfYearly, err := rules.PTIsHalfYearly(s.PTCode, m)
		if err != nil {
			return 0, err
		}
		var pt Paise
		if !halfYearly {
			pt, err = rules.PTMonthly(s.PTCode, regular, m.Month(), person, end)
		} else {
			if m.Month() == time.April || m.Month() == time.October {
				half = 0
			}
			half += regular
			if m.Month() == time.September || m.Month() == time.March {
				pt, err = rules.PTHalfYearly(s.PTCode, half, person, end)
			}
		}
		if err != nil {
			return 0, err
		}
		total += pt
	}
	return total, nil
}

// professionalTax is the month's tax: monthly schemes every month, half-yearly schemes in
// September and March on the half-year's income.
func professionalTax(rules *statutory.Rules, code string, gross, halfSoFar Paise, period time.Time, p statutory.PTPerson) (Paise, error) {
	half, err := rules.PTIsHalfYearly(code, period)
	if err != nil {
		return 0, err
	}
	if !half {
		return rules.PTMonthly(code, gross, period.Month(), p, lastDay(period))
	}
	if m := period.Month(); m != time.September && m != time.March {
		return 0, nil
	}
	return rules.PTHalfYearly(code, halfSoFar+gross, p, lastDay(period))
}

func taxYearStart(period time.Time) time.Time {
	y := period.Year()
	if period.Month() < time.April {
		y--
	}
	return time.Date(y, time.April, 1, 0, 0, 0, 0, time.UTC)
}

func taxYearEnd(period time.Time) time.Time { return taxYearStart(period).AddDate(1, 0, -1) }

// projection counts the months after this one, to March, that the employee is still
// employed at the start of, and the months over which the remaining tax is spread.
func projection(period time.Time, exited *time.Time) (future, left int64) {
	end := taxYearEnd(period)
	for m := period.AddDate(0, 1, 0); !m.After(end); m = m.AddDate(0, 1, 0) {
		if exited != nil && exited.Before(m) {
			break
		}
		future++
	}
	return future, future + 1
}

// HRACode is the component code read as house rent allowance for the HRA exemption (IMP-105).
const HRACode = "HRA"

// salaryHRABasic is the salary's monthly HRA and Basic (the wages-class earnings other than HRA).
func salaryHRABasic(e Employee) (hra, basic Paise) {
	for _, p := range e.Salary {
		switch {
		case p.Code == HRACode:
			hra += p.Amount
		case p.Class == ClassWages:
			basic += p.Amount
		}
	}
	return hra, basic
}

// paidHRABasic is what this month's earning items pay of the salary's HRA and Basic.
func paidHRABasic(e Employee, items []Item) (hra, basic Paise) {
	class := map[string]Component{}
	for _, p := range e.Salary {
		class[p.ID] = p.Component
	}
	for _, it := range items {
		c, ok := class[it.ComponentID]
		if it.Kind != Earning || !ok {
			continue
		}
		switch {
		case c.Code == HRACode:
			hra += it.Amount
		case c.Class == ClassWages:
			basic += it.Amount
		}
	}
	return hra, basic
}

func age(born *time.Time, on time.Time) int {
	if born == nil {
		return 0
	}
	return statutory.AgeOn(*born, on)
}

// VPFCode is the voluntary PF deduction's item code (UX-D-021).
const VPFCode = "VPF"

// VPFOf is pct percent of the PF wages before the ceiling, rounded to the rupee, half up.
func VPFOf(base Paise, pct int) Paise {
	if base <= 0 || pct <= 0 {
		return 0
	}
	return Paise((int64(base)*int64(pct) + 5000) / 10000 * 100)
}
