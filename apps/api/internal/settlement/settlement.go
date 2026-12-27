// Package settlement computes a full-and-final settlement (HR-011, IMP-125a): the lines, totals,
// receivable and due dates for one leaver. It is pure: no database and no HTTP. The caller loads
// the inputs, including the TDS worked out by the payroll off-cycle method (IMP-092), and stores
// the result.
//
// Every rule is a PROVISIONAL default of BR-EXT-001 (.project/BUSINESS_RULE_DECISIONS.md), from
// .project/research/EXIT_SETTLEMENT_RESEARCH_2026-12-15.md section 8, held in Settings with its
// source. None is owner-approved and no compliance is claimed; section 9 of the research lists
// the points awaiting the owner, a legal adviser or a CA.
//
// Reuse:
//   - Salary for the days worked, arrears, and employee PF, ESI, PT and LWF on the wage lines come
//     from the payroll engine (payrun.Compute) for the LWD's month, with the employee leaving on
//     the LWD. Its own TDS is discarded: the caller supplies the settlement's TDS.
//   - Gratuity comes from the statutory engine (statutory.Rules.Gratuity, BR-GRT-001) on the Code
//     wages of the full month (statutory.CodeWages), as the gratuity report computes it. The
//     BR-GRT-001 Q4 fifth-year rule (240 or 190 days worked) is applied here, at settlement only.
//
// Money is integer paise. Per-day amounts (notice pay, shortfall, leave encashment) are worked
// out in one division, monthly × days ÷ divisor, rounded half up to the rupee, as the payroll
// engine prorates (payrun.prorate and statutory.roundRupee, unexported, mirrored in perDay). The
// 50% cap is rounded down to the paisa so it is never exceeded.
package settlement

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Paise is an amount of money in paise.
type Paise = statutory.Paise

// Hundredths is a number of days in hundredths of a day: 750 is 7.5 days.
type Hundredths int64

// Kind says how a line counts in the totals.
type Kind string

const (
	Earning   Kind = "earning"   // paid to the employee, in Gross
	Deduction Kind = "deduction" // a statutory deduction: PF, ESI, PT, LWF, TDS
	Recovery  Kind = "recovery"  // a recovery: loans, advances, the notice shortfall set off
	Info      Kind = "info"      // shown, not counted: the shortfall worked out, and what is receivable
)

// Separation types, as exit_cases stores them (IMP-124).
const (
	Resignation   = "resignation"
	Termination   = "termination"
	Retirement    = "retirement"
	EndOfContract = "end_of_contract"
	Absconding    = "absconding"
	Medical       = "medical"
	Death         = "death"
)

var separationTypes = []string{Resignation, Termination, Retirement, EndOfContract, Absconding, Medical, Death}

// Setting values.
const (
	EncashWholeBalance   = "whole_balance"   // the whole earned-leave balance
	EncashStatutoryFloor = "statutory_floor" // only the days the law forces, given by the caller
	EncashHigherOfBoth   = "higher_of_both"  // IMP-154 (F2): the higher of fixed gross ÷ the divisor and the previous month's daily average
	EncashGross26        = "gross_26"        // fixed gross ÷ the divisor only
	CapBaseCodeWages     = "code_wages"      // s.2(y) wages paid in the settlement
	CapBaseWageLines     = "wage_lines"      // the gross of the wage lines
	DueFromLWD           = "lwd"             // the settlement due date runs from the LWD
	DueFromAcceptance    = "acceptance"      // ... or from the resignation's acceptance
)

// Line codes.
const (
	CodeArrears            = payrun.ArrearsCode
	CodeNoticePay          = "NOTICE_PAY"
	CodeLeaveEncashment    = "LEAVE_ENCASHMENT"
	CodeSickLeavePay       = "SICK_LEAVE_PAY"
	CodeYearEndLeave       = payrun.LeaveEncashCode // Z-27g: a closed year's OSH encashment not yet paid
	CodeGratuity           = "GRATUITY"
	CodeGratuityReview     = "GRATUITY_REVIEW"
	CodeGratuityInterest   = "GRATUITY_INTEREST"    // s.56(4) interest on gratuity paid late (Z-22a)
	CodeGratuityNotCovered = "GRATUITY_NOT_COVERED" // a note: the company is not covered by Chapter V (Z-22b)
	// Z-27c: the statutory heads (IR Code s.70, s.83; Code on Wages ss.26-29; Telangana S&E Act s.47).
	CodeRetrenchment              = "RETRENCHMENT"
	CodeRetrenchmentNotDue        = "RETRENCHMENT_NOT_DUE"         // a note: under the minimum service
	CodeReskillingFund            = "RESKILLING_FUND"              // a note: the employer pays it into the fund
	CodeStatutoryBonus            = "STATUTORY_BONUS"              // the proportionate bonus of the accounting year
	CodeBonusWithheld             = "BONUS_WITHHELD"               // a note: disqualified under s.29
	CodeServiceCompensation       = "SERVICE_COMPENSATION"         // Telangana
	CodeServiceCompensationNotDue = "SERVICE_COMPENSATION_NOT_DUE" // a note: gratuity is paid (s.47(5))
	CodeClaims                    = "CLAIMS"
	CodeTDS                       = "TDS"
	CodeNoticeRecovery            = "NOTICE_RECOVERY"
	CodeNoticeShortfall           = "NOTICE_SHORTFALL"
	CodeReceivableLoan            = "RECEIVABLE_LOAN"
	CodeAssetRecovery             = "ASSET_RECOVERY"   // UX-E-110 (D-78 (5)): HR's recovery for an asset not returned
	CodeReceivableAsset           = "RECEIVABLE_ASSET" // what the cap leaves of it
	CodeReceivableNotice          = "RECEIVABLE_NOTICE"
	CodeReceivableDeficit         = "RECEIVABLE_DEFICIT"
	// CodeReceivableAdjust: late unpaid leave charged and a back-dated decrease that half the final
	// month's net could not take (Z-23f).
	CodeReceivableAdjust = "RECEIVABLE_ADJUST"
	CodeFinalMonthPaid   = "FINAL_MONTH_PAID"
)

const noticePayID = "settlement:notice_pay"

// ErrInput reports inputs or settings that cannot be computed.
var ErrInput = errors.New("settlement: invalid input")

// Value is a setting's value and where it comes from.
type Value[T any] struct {
	Value  T
	Source string
}

// Settings are the company's settlement settings. Each is a versioned company setting in the
// product; here it is the value in force and its source.
type Settings struct {
	NoticeDaysProbation      Value[int]          // notice an employee on probation owes, calendar days
	NoticeDaysConfirmed      Value[int]          // notice a confirmed employee owes
	NoticeRecoveryTypes      Value[[]string]     // separation types a notice shortfall is recovered on
	ShortfallDivisor         Value[int64]        // shortfall per day = fixed gross ÷ this
	NoticeInLieuDivisor      Value[int64]        // notice pay in lieu per day = fixed gross ÷ this
	NoticeInLieuClass        Value[string]       // the payroll class of notice pay in lieu: payrun.ClassWages, ClassExcluded or ClassNone
	NoticeInLieuIsWage       Value[bool]         // notice pay in lieu is a wage line (not set off against, in the wage-lines cap base)
	EncashmentDivisor        Value[int64]        // leave encashment per day = fixed gross ÷ this
	EncashmentMode           Value[string]       // EncashWholeBalance or EncashStatutoryFloor
	EncashmentRate           Value[string]       // EncashHigherOfBoth or EncashGross26 (IMP-154, F2)
	DeductionCapBP           Value[statutory.BP] // deductions from wages at most this share of the cap base
	CapBase                  Value[string]       // CapBaseCodeWages or CapBaseWageLines
	StatutoryInsideCap       Value[bool]         // PF, ESI, PT, LWF and TDS use up the cap first
	SetOffAgainstClaims      Value[bool]         // the shortfall may be set off against unpaid claims
	ShortfallInsideCap       Value[bool]         // the shortfall set-off uses what is left of the 50% cap after statutory deductions and loans
	GratuityWaiveMinService  Value[[]string]     // separation types gratuity is paid on without the minimum service
	FifthYearRule            Value[bool]         // BR-GRT-001 Q4: enough days worked in a final fifth year completes five years
	FifthYearDaysSixDay      Value[int]          // days needed where the establishment works six days a week
	FifthYearDaysShorterWeek Value[int]          // days needed where it works fewer
	SettlementDueWorkingDays Value[int]          // the settlement is due this many working days after the trigger
	DueTrigger               Value[string]       // DueFromLWD or DueFromAcceptance
	GratuityDueDays          Value[int]          // gratuity is due this many calendar days after the LWD
	GratuityCovered          Value[bool]         // Chapter V covers the company (Z-22b); off: gratuity is a note, not paid
	GratuityInterestBP       Value[statutory.BP] // s.56(4) simple interest a year on gratuity paid after its due date (Z-22a)
	LettersDueDays           Value[int]          // service certificate and relieving letter, calendar days after the LWD
	EarnedLeaveCode          Value[string]       // the leave type whose balance is encashed (IMP-125)
	TaxExemptLeaveEncashment Value[Paise]        // leave encashment taxed only above this, for TDS (IMP-125)
	TaxExemptGratuity        Value[Paise]        // gratuity taxed only above this, for TDS (IMP-125)
	TaxExemptRetrenchment    Value[Paise]        // retrenchment compensation taxed only above this, for TDS (Z-27c)
}

const (
	brExt    = "Provisional default, BR-EXT-001 (owner directives 2026-12-13 and 2026-12-15), not owner-approved; "
	research = "research EXIT_SETTLEMENT_RESEARCH_2026-12-15 "
	q4Source = "Provisional default (BR-GRT-001 Q4, 2026-12-15); STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md section 4 and Q4"
)

// DefaultSettings are the provisional defaults of BR-EXT-001.
func DefaultSettings() Settings {
	return Settings{
		NoticeDaysProbation: Value[int]{30, brExt + research + "8.2: policy, agent default, not a statute; point 9.2"},
		NoticeDaysConfirmed: Value[int]{60, brExt + research + "8.2: policy, agent default; the appointment letter prevails (handbook 6.1); point 9.2"},
		NoticeRecoveryTypes: Value[[]string]{[]string{Resignation}, brExt + research + "8.3 (shortfall on the employee's notice); " +
			"implementation default IMP-125a: only a resignation owes notice, so no recovery on death or employer-initiated exits; absconding open (point 9.16)"},
		ShortfallDivisor:    Value[int64]{30, brExt + research + "8.3: fixed gross ÷ 30, the design's sample; point 9.3"},
		NoticeInLieuDivisor: Value[int64]{30, brExt + research + "8.3: notice pay in lieu on the same per-day basis as the shortfall"},
		NoticeInLieuClass: Value[string]{payrun.ClassNone, "Provisional implementation default IMP-125a: notice pay in lieu is not PF wages " +
			"(PF on it is unresolved, " + research + "section 5 and point 9.14); it is in gross for ESI and PT"},
		NoticeInLieuIsWage: Value[bool]{true, "Provisional implementation default IMP-125a: wages in lieu of notice (TN s.41, KA s.39, TG s.47, MSO para 23, " +
			research + "8.5 line 3) are treated as wages, so the shortfall is never set off against them"},
		EncashmentDivisor: Value[int64]{26, brExt + research + "8.4: monthly fixed gross ÷ 26; point 9.5"},
		EncashmentMode: Value[string]{EncashWholeBalance, brExt + research + "8.4: whole earned-leave balance on every separation; " +
			"conflicts with handbook 7.11, owner decision required (point 9.5)"},
		EncashmentRate: Value[string]{EncashHigherOfBoth, "Owner decision 2026-12-16 (F2): the higher of fixed gross ÷ 26 and the statutory daily " +
			"average of the previous month's earnings (Karnataka S&CE s.16, as read in KARNATAKA_POLICY_RESEARCH_2026-12-16); provisional, legal adviser to confirm"},
		DeductionCapBP: Value[statutory.BP]{5000, brExt + "Code on Wages s.18(3), Wages (Central) Rules r.13; " + research + "section 7 and 8.5"},
		CapBase:        Value[string]{CapBaseCodeWages, brExt + research + "8.5: the cap base is s.2(y) wages paid in the settlement; FAQ Q37 open (point 9.9)"},
		StatutoryInsideCap: Value[bool]{true, brExt + research + "8.5 ordering under the cap: statutory deductions first, then advances and loans; " +
			"whether TDS sits outside the cap is open (section 5, point 9.9)"},
		SetOffAgainstClaims: Value[bool]{false, "Provisional implementation default IMP-125a: " + research +
			"8.3 names leave encashment (and Telangana service compensation) as the non-wage dues to set off against, not reimbursements"},
		ShortfallInsideCap: Value[bool]{true, brExt + research + "8.3, 8.5 and point 9.9: whether a set-off against non-wage dues " +
			"is a deduction from wages under Code on Wages s.18 is unsettled; the safer reading counts it inside the same 50% cap, " +
			"after statutory deductions and loans (8.5 ordering). The other reading (outside the cap, as a set-off against non-wage dues) " +
			"awaits the owner or a legal adviser"},
		GratuityWaiveMinService: Value[[]string]{[]string{Death}, "Provisional default BR-GRT-001: SS Code s.53(1) waives the minimum service on death or disablement (" +
			research + "section 4); disablement is not a separation type, and whether medical separation counts is open"},
		FifthYearRule:            Value[bool]{true, q4Source + ": on by default at settlement; the liability report keeps strict completed years"},
		FifthYearDaysSixDay:      Value[int]{240, q4Source + ": 240 days actually worked in the 12 months before exit (SS Code s.54(B)(a))"},
		FifthYearDaysShorterWeek: Value[int]{190, q4Source + ": 190 days where the establishment works fewer than six days a week (SS Code s.54(B)(a))"},
		SettlementDueWorkingDays: Value[int]{2, brExt + "Code on Wages s.17(2); " + research + "1.2 and 8.6; point 9.1"},
		DueTrigger:               Value[string]{DueFromLWD, brExt + research + "8.6: the LWD (practice); the literal s.17(2) reading is the acceptance date (point 9.1)"},
		GratuityDueDays:          Value[int]{30, brExt + "SS Code s.56(3); " + research + "section 4 and 8.6"},
		GratuityCovered: Value[bool]{true, "Provisional default (gratuity defaults of 2026-12-15, Q5; owner decision D-10): covered unless payroll " +
			"settings record otherwise with a reason; never switched off automatically (SS Code s.1(8))"},
		GratuityInterestBP: Value[statutory.BP]{1000, "Provisional default (D-10, for the adviser): SS Code s.56(4), at most the Central Government's " +
			"rate for long-term deposits; 10% from the 1987 notification under the 1972 Act that courts apply (S.O. 847(E) or 873(E), " +
			"gazette not read), carried by s.164(2)(a); STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md section 7"},
		LettersDueDays: Value[int]{10, brExt + "Model Standing Orders 2026 para 14(1)(ii); " + research + "section 6 and 8.6; point 9.15"},
		EarnedLeaveCode: Value[string]{"EL", "Provisional implementation default IMP-125: the leave type coded EL is earned leave (" + research +
			"8.4: earned or privilege leave only); leave types carry no such marker yet"},
		TaxExemptLeaveEncashment: Value[Paise]{statutory.Rupees(2500000), brExt + research + "8.4 tax: exempt up to the least of four limits, " +
			"Income-tax Act 2025 s.19 Table Sl. 14; only the Rs 25 lakh limit is applied for TDS, for this employer only; " +
			"the other three limits and earlier employers' exemptions are not (point 9.13, CA to confirm)"},
		TaxExemptGratuity: Value[Paise]{statutory.Rupees(2000000), brExt + research + "section 4 and point 9.13: gratuity under the SS Code " +
			"formula is exempt up to Rs 20 lakh; CA to confirm the section and its availability under the new regime"},
		TaxExemptRetrenchment: Value[Paise]{statutory.Rupees(500000), "Provisional default (Z-27c, D-10): retrenchment compensation exempt up to Rs 5,00,000 " +
			"(old s.10(10B)); its carry-over into the Income-tax Act 2025 s.19 is unverified, CA to confirm; the exit_compensation rule's limit replaces it"},
	}
}

func (s Settings) validate() error {
	bad := func(what string) error { return fmt.Errorf("%w: setting %s", ErrInput, what) }
	switch {
	case s.NoticeDaysProbation.Value < 0 || s.NoticeDaysConfirmed.Value < 0:
		return bad("notice days")
	case s.ShortfallDivisor.Value <= 0 || s.NoticeInLieuDivisor.Value <= 0 || s.EncashmentDivisor.Value <= 0:
		return bad("divisor")
	case s.DeductionCapBP.Value < 0 || s.DeductionCapBP.Value > 10000:
		return bad("deduction cap")
	case s.EncashmentMode.Value != EncashWholeBalance && s.EncashmentMode.Value != EncashStatutoryFloor:
		return bad("encashment mode")
	case s.EncashmentRate.Value != EncashHigherOfBoth && s.EncashmentRate.Value != EncashGross26:
		return bad("encashment rate")
	case s.CapBase.Value != CapBaseCodeWages && s.CapBase.Value != CapBaseWageLines:
		return bad("cap base")
	case s.DueTrigger.Value != DueFromLWD && s.DueTrigger.Value != DueFromAcceptance:
		return bad("due trigger")
	case s.FifthYearDaysSixDay.Value < 0 || s.FifthYearDaysShorterWeek.Value < 0:
		return bad("fifth-year days")
	case s.SettlementDueWorkingDays.Value < 0 || s.GratuityDueDays.Value < 0 || s.LettersDueDays.Value < 0:
		return bad("due days")
	case s.EarnedLeaveCode.Value == "" || s.TaxExemptLeaveEncashment.Value < 0 || s.TaxExemptGratuity.Value < 0:
		return bad("earned leave code or tax exemption")
	}
	seen := map[string]bool{}
	for _, t := range s.NoticeRecoveryTypes.Value {
		if !slices.Contains(separationTypes, t) || seen[t] {
			return bad(fmt.Sprintf("notice recovery type %q", t))
		}
		seen[t] = true
	}
	switch s.NoticeInLieuClass.Value {
	case payrun.ClassWages, payrun.ClassExcluded, payrun.ClassNone:
	default:
		return bad("notice pay class")
	}
	return nil
}

// Notice is the notice owed and served, in calendar days.
type Notice struct {
	Required      *int // the case's notice; nil takes the tier's default from Settings
	Served        int
	Waived        int  // waived by HR with a reason
	ReleasedEarly bool // the employer released the employee early and pays notice in lieu
	InLieuDays    int  // days paid in lieu; zero with ReleasedEarly pays all the notice left
}

// Loan is an approved loan or advance with a balance left to recover.
type Loan struct {
	ID      string
	Kind    string // payrun.LoanKindAdvance or payrun.LoanKindLoan
	Balance Paise  // outstanding principal and interest due (IMP-108 "settle early")
}

// Forfeiture is a manual forfeiture of gratuity under SS Code s.53(6): the amount, its ground
// (ForfeitDamage, ForfeitMisconduct or ForfeitMoralTurpitude) and the reason payroll gives.
type Forfeiture struct {
	Amount Paise
	Ground string
	Reason string
}

// The s.53(6) grounds.
const (
	ForfeitDamage         = "damage"          // (a): an act, wilful omission or negligence causing damage or loss: to the extent of the loss
	ForfeitMisconduct     = "misconduct"      // (b): riotous or disorderly conduct or violence
	ForfeitMoralTurpitude = "moral_turpitude" // (b): an offence involving moral turpitude in the course of employment
)

// ErrForfeitAboveGratuity: a forfeiture larger than the gratuity worked out.
var ErrForfeitAboveGratuity = errors.New("settlement: the forfeiture is above the gratuity")

// Input is everything the settlement needs about one leaver.
type Input struct {
	Type       string // a separation type
	Probation  bool   // on probation at the LWD: the notice tier
	Joined     time.Time
	LWD        time.Time // the final last working day
	AcceptedOn time.Time // the resignation's acceptance, when DueTrigger is DueFromAcceptance

	// The final month, for the payroll engine.
	Payroll   payrun.Settings
	Salary    []payrun.Pay // the revision in force on the LWD, monthly amounts: its earnings are the fixed gross
	LOPTenths int64        // loss of pay in the LWD's month, tenths of a day, LOPDays included
	LOPDays   []payrun.DatedLOP
	Arrears   []payrun.Arrear // arrears owed (IMP-093: leavers wait for the settlement); below zero, a decrease to recover (Z-23f)
	// LeaveAdjust is late unpaid leave of earlier months: refunds above zero, charges below (Z-23f).
	LeaveAdjust []payrun.LeaveAdjustment
	Born        *time.Time
	Female      bool
	PTClass     statutory.PTClass
	PTHalfGross Paise // gross so far in a half-yearly professional-tax half-year
	// EPSNotMember: HR recorded the leaver as outside the pension scheme (IMP-191, E1); the EPS age
	// limit is in Payroll.
	EPSNotMember bool
	// PFOption and EPSDeferred: the leaver's PF options (Z-21c), as Payroll records them.
	PFOption    statutory.PFOption
	EPSDeferred bool

	Notice          Notice
	RecoveryConsent bool // the employee consented to the shortfall being set off against non-wage dues

	EarnedLeave Hundredths // the earned-leave balance at the LWD
	// LeaveNote says how the balance was reached (Z-27b): the accrual to the LWD and the days carried
	// from the year before, or that the year before is not closed. Empty when payroll entered the days.
	LeaveNote  string
	FloorLeave *Hundredths // the days the law forces to be paid, for EncashStatutoryFloor

	// The previous month's earnings and the days worked in it, for the statutory daily average
	// (IMP-154, F2); PrevDaysWorked 0 when unknown, and then only fixed gross ÷ the divisor applies.
	PrevEarnings   Paise
	PrevDaysWorked Hundredths
	// SickLeave is the sick leave due to someone the employer discharges while on sick leave
	// (IMP-154, F2; Karnataka S&CE s.15(5)), paid at the encashment rate; the caller decides it.
	SickLeave Hundredths
	// YearEndLeave is the days closed years encashed under the OSH Code that no monthly run has paid
	// (Z-27g, KL-122; F2), paid here at the encashment rate.
	YearEndLeave []YearEndLeave

	FixedTerm bool // a fixed-term employee: gratuity's shorter minimum service
	// Days actually worked in the 12 calendar months before the exit, as attendance shows them
	// (SS Code s.54(B) Explanation, plus paid weekly offs and holidays); nil when it cannot show them.
	FifthYearDaysWorked *int
	SixDayWeek          bool // the establishment works six days a week (240 days) rather than fewer (190)
	// Forfeiture is payroll's manual, audited forfeiture of gratuity on a termination (SS Code
	// s.53(6), Z-22a); nil for none. It comes off the gratuity the engine works out.
	Forfeiture *Forfeiture
	// PayDate is the settlement's pay date: gratuity paid after its due date earns interest (s.56(4),
	// Z-22a). Zero charges none.
	PayDate time.Time

	Claims Paise  // verified reimbursement claims not yet paid
	Loans  []Loan // in recovery order
	// AssetRecoveries are HR's recoveries for assets not returned (UX-E-110; D-78 (5)), entered by hand
	// with a note, never worked out here; recovered after the loans within what is left of the cap.
	AssetRecoveries []AssetRecovery
	TDS             Paise // the settlement's TDS by the off-cycle method (IMP-092), from the caller

	WorkingDay func(time.Time) bool // the company's working calendar: weekly offs and published holidays

	// MonthPaid is the approved monthly run's line for the LWD's month, when that run already paid
	// the person (it prorates someone on notice to their exit date). The settlement then pays only
	// what that line did not (IMP-125, the double-payment rule).
	MonthPaid *payrun.Line
	// Z-27c: the statutory heads. ExitRule is the exit_compensation rule in force on the LWD; nil
	// computes none of them. Retrenchment and Misconduct are payroll's record of a termination: a
	// retrenchment (IR Code s.2(zh)) or a dismissal for misconduct (no bonus, Code on Wages s.29; no
	// Telangana compensation, s.47(1)). Telangana: the establishment is in Telangana. PersonsEmployed is
	// the most persons employed on a day of the accounting year (s.41(2)).
	ExitRule        *statutory.ExitCompensationRule
	Retrenchment    bool
	Misconduct      bool
	Telangana       bool
	PersonsEmployed int

	// PFCharged is the PF that the final month's other approved runs (off-cycle runs; not the monthly run
	// in MonthPaid) charged, each figure summed (IMP-193, M1): the ceiling is per member per wage month, so
	// the final month charges only what one computation on all the month's PF wages would, less them.
	PFCharged statutory.PFResult
}

// codeEPF is the payroll engine's employee provident fund item.
const codeEPF = "EPF"

// addPF adds two PF results figure by figure (IMP-193).
func addPF(a, b statutory.PFResult) statutory.PFResult {
	return statutory.PFResult{Wages: a.Wages + b.Wages, EPSWages: a.EPSWages + b.EPSWages, EDLIWages: a.EDLIWages + b.EDLIWages,
		EPSGovtWages: a.EPSGovtWages + b.EPSGovtWages, Employee: a.Employee + b.Employee, EmployerEPF: a.EmployerEPF + b.EmployerEPF,
		EPS: a.EPS + b.EPS, EDLI: a.EDLI + b.EDLI, Admin: a.Admin + b.Admin}
}

// AssetRecovery is HR's amount for an asset the leaver has not returned, with their note.
type AssetRecovery struct {
	ID     string // the recovery's ID, as Ref on its lines
	Asset  string // the asset, as the statement names it
	Amount Paise
	Note   string
}

// Line is one line of the settlement statement.
type Line struct {
	Code   string
	Label  string
	Kind   Kind
	Amount Paise
	Wage   bool   // a wage line: never set off against, and in the wage-lines cap base
	Basis  string // how the amount was worked out
	Ref    string // the loan's ID on loan lines
}

// Dues are the due dates.
type Dues struct {
	Settlement time.Time // wages and the settlement, by the working-day rule
	Gratuity   time.Time
	Letters    time.Time // service certificate and relieving letter
}

// Result is the computed settlement.
type Result struct {
	Lines      []Line
	Gross      Paise // the earnings
	Deductions Paise // statutory deductions and recoveries
	Net        Paise // Gross − Deductions, never below zero
	Receivable Paise // still owed by the employee: shortfall not set off, loans above the cap, any deficit

	FixedGross      Paise
	ShortfallDays   int
	ShortfallAmount Paise
	NoticePayDays   int
	CapBase         Paise
	Cap             Paise
	Due             Dues

	// GratuityManualReview: gratuity turns on BR-GRT-001 Q4 but attendance cannot show the days,
	// so strict five years was applied; GratuityReviewReason says why.
	GratuityManualReview bool
	GratuityReviewReason string

	// The payroll engine's figures for the final month, as the settlement pays them (net of a
	// monthly run that already paid the month): for the run line the settlement is stored as.
	PeriodDays                            int
	PaidTenths, LOPTenths, LOPLeaveTenths int64
	PF                                    statutory.PFResult
	PFParts                               []statutory.PFPart // a month split where its ceiling changed (IMP-187); nil otherwise
	ESIEmployee, ESIEmployer, PT          Paise
	LWFEmployee, LWFEmployer              Paise
	ArrearsEarnings                       Paise
	MonthPaidGross                        Paise // the salary earnings the monthly run already paid
	// The late unpaid leave adjustments and decreases recovered as applied, and their totals (Z-23f).
	LeaveAdjust                []payrun.LeaveAdjustment
	Recoveries                 []payrun.Arrear
	LeaveAdjustment, Recovered Paise
}

// YearEndLeave is one closed year's encashed days of one leave type (Ref, the closing line).
type YearEndLeave struct {
	Ref, Type string
	Year      int
	Days      Hundredths
	Request   bool // Z-92c (D-43): an approved request to encash leave; Ref is the request
}

// EncashAt prices leave days at the encashment rate (IMP-154, F2): fixed gross ÷ the divisor, or
// the previous month's daily average when that is higher and the setting asks for the higher of
// both. The monthly run prices year-end encashment with it too (Z-27g).
func EncashAt(s Settings, fixedGross, prevEarnings Paise, prevWorked, d Hundredths, what string) (Paise, string) {
	amt := perDay(fixedGross, int64(d), s.EncashmentDivisor.Value*100)
	basis := fmt.Sprintf("Fixed gross %s ÷ %d × %s days of %s", fixedGross, s.EncashmentDivisor.Value, days(d), what)
	if s.EncashmentRate.Value == EncashHigherOfBoth && prevWorked > 0 {
		if avg := perDay(prevEarnings, int64(d), int64(prevWorked)); avg > amt {
			amt = avg
			basis = fmt.Sprintf("Previous month's earnings %s ÷ %s days worked × %s days of %s (higher than fixed gross ÷ %d)",
				prevEarnings, days(prevWorked), days(d), what, s.EncashmentDivisor.Value)
		}
	}
	return amt, basis
}

// perDay is monthly × num ÷ den, rounded half up to the rupee, in one division (mirrors
// payrun.prorate). All values are non-negative.
func perDay(monthly Paise, num, den int64) Paise {
	r := (int64(monthly)*num + den*50) / (den * 100)
	return Paise(r * 100)
}

func days(h Hundredths) string {
	if h%100 == 0 {
		return fmt.Sprintf("%d", h/100)
	}
	return fmt.Sprintf("%d.%02d", h/100, h%100)
}

// Compute works out the settlement.
func Compute(rules *statutory.Rules, in Input, s Settings) (Result, error) {
	if err := s.validate(); err != nil {
		return Result{}, err
	}
	if err := check(in, s); err != nil {
		return Result{}, err
	}
	var res Result
	for _, p := range in.Salary {
		if p.Kind == payrun.Earning {
			res.FixedGross += p.Amount
		}
	}

	// Notice: what is owed, waived, paid in lieu and short.
	required := s.NoticeDaysConfirmed.Value
	if in.Probation {
		required = s.NoticeDaysProbation.Value
	}
	if in.Notice.Required != nil {
		required = *in.Notice.Required
	}
	left := max(0, required-in.Notice.Served-in.Notice.Waived)
	if in.Notice.ReleasedEarly {
		res.NoticePayDays = in.Notice.InLieuDays
		if res.NoticePayDays == 0 {
			res.NoticePayDays = left
		}
		if res.NoticePayDays > left {
			return Result{}, fmt.Errorf("%w: %d days in lieu, but only %d days of notice are left", ErrInput, res.NoticePayDays, left)
		}
	}
	if slices.Contains(s.NoticeRecoveryTypes.Value, in.Type) {
		res.ShortfallDays = left - res.NoticePayDays
	}
	noticePay := perDay(res.FixedGross, int64(res.NoticePayDays), s.NoticeInLieuDivisor.Value)

	// The final month from the payroll engine: salary, arrears, notice pay in lieu, and PF, ESI,
	// PT and LWF on them. Its TDS is not used, so any regime will do.
	ps := in.Payroll
	if ps.Regime == "" {
		ps.Regime = statutory.RegimeNew
	}
	lwd := in.LWD
	e := payrun.Employee{
		ID: "settlement", Joined: in.Joined, Exited: &lwd, Born: in.Born, Female: in.Female, PTClass: in.PTClass, EPSNotMember: in.EPSNotMember,
		PFOption: in.PFOption, EPSDeferred: in.EPSDeferred,
		Salary: in.Salary, LOPTenths: in.LOPTenths, LOPDays: in.LOPDays, Arrears: in.Arrears, LeaveAdjust: in.LeaveAdjust,
		HasBank: true, YTD: payrun.YTD{HalfGross: in.PTHalfGross},
	}
	if noticePay > 0 {
		e.Variable = []payrun.Pay{{Component: payrun.Component{
			ID: noticePayID, Code: CodeNoticePay, Name: "Notice pay in lieu", Kind: payrun.Earning, Class: s.NoticeInLieuClass.Value, Taxable: true,
		}, Amount: noticePay}}
	}
	period := time.Date(lwd.Year(), lwd.Month(), 1, 0, 0, 0, 0, time.UTC)
	month, err := payrun.Compute(rules, period, ps, e)
	if errors.Is(err, payrun.ErrInput) {
		return Result{}, fmt.Errorf("%w: %v", ErrInput, err)
	}
	if err != nil {
		return Result{}, err
	}
	if month.Error == payrun.ErrNoSalary {
		return Result{}, fmt.Errorf("%w: no salary in force on the LWD", ErrInput)
	}

	class := map[string]string{}
	for _, p := range in.Salary {
		class[p.ID] = p.Class
	}
	class[noticePayID] = s.NoticeInLieuClass.Value
	paidDays := fmt.Sprintf("%s of %d days paid", days(Hundredths(month.PaidTenths*10)), month.PeriodDays)
	if in.MonthPaid != nil {
		paidDays += ", less what the approved monthly run paid"
	}

	// The double-payment rule (IMP-125): what an approved monthly run already paid for this month,
	// by kind and code, is taken off the same items here, never below zero. Arrears are left out:
	// the arrears engine already counts what every approved run paid. IMP-193 (M1): the PF ceiling is per
	// member per wage month, so the month's PF is worked out on its wages together with those the month's
	// approved off-cycle runs charged (PFCharged), and what they and the monthly run charged is taken off.
	res.PeriodDays, res.PaidTenths, res.LOPTenths, res.LOPLeaveTenths = month.PeriodDays, month.PaidTenths, month.LOPTenths, month.LOPLeaveTenths
	res.PF, res.PFParts, res.ESIEmployee, res.ESIEmployer, res.PT = month.PF, month.PFParts, month.ESIEmployee, month.ESIEmployer, month.PT
	res.LWFEmployee, res.LWFEmployer, res.ArrearsEarnings = month.LWFEmployee, month.LWFEmployer, month.ArrearsEarnings
	less := func(a, b Paise) Paise { return max(0, a-b) }
	charged := in.PFCharged
	if mp := in.MonthPaid; mp != nil {
		charged = addPF(charged, mp.PF)
	}
	if in.MonthPaid != nil || charged != (statutory.PFResult{}) {
		end := period.AddDate(0, 1, -1)
		whole, wholeParts := month.PF, month.PFParts
		if ps.PF && in.PFCharged.Wages > 0 {
			// IMP-187: the runs kept capped PF wages; the month's are worked out on the wages before the
			// ceiling, split where it changed in the month.
			// The off-cycle runs charged headroom above what was charged before them: with the monthly
			// run approved (taken to come first, as runs are approved in month order), their wages are what
			// the month's whole charge needs beyond the monthly run's; else they started from nothing.
			// Z-21c: the capped wages are the EDLI wages (the PF wages but for a higher-wage option).
			offCycle, err := rules.UncappedPFWages(in.PFCharged.EDLIWages, end)
			if err != nil {
				return Result{}, err
			}
			if mp := in.MonthPaid; mp != nil && mp.PF.EDLIWages > 0 {
				all, err := rules.UncappedPFWages(mp.PF.EDLIWages+in.PFCharged.EDLIWages, end)
				if err != nil {
					return Result{}, err
				}
				monthly, err := rules.UncappedPFWages(mp.PF.EDLIWages, end)
				if err != nil {
					return Result{}, err
				}
				offCycle = max(0, all-monthly)
			}
			eps := statutory.EPSApplies(in.Born, period, rules.EPSAgeLimitFor(ps.EPSAgeLimit, in.EPSDeferred, end), in.EPSNotMember)
			if whole, wholeParts, err = rules.PFMonth(month.PFBase+offCycle, end, eps); err != nil {
				return Result{}, err
			}
			// Z-21c: the leaver's option on the month's full wages (the off-cycle runs' in full).
			if whole, err = rules.HigherWagesPF(whole, 0, month.PFBase+in.PFCharged.Wages, end, in.PFOption, eps); err != nil {
				return Result{}, err
			}
		}
		res.PF = statutory.PFResult{Wages: less(whole.Wages, charged.Wages), EPSWages: less(whole.EPSWages, charged.EPSWages),
			EDLIWages: less(whole.EDLIWages, charged.EDLIWages), EPSGovtWages: less(whole.EPSGovtWages, charged.EPSGovtWages),
			Employee: less(whole.Employee, charged.Employee), EmployerEPF: less(whole.EmployerEPF, charged.EmployerEPF), EPS: less(whole.EPS, charged.EPS),
			EDLI: less(whole.EDLI, charged.EDLI), Admin: less(whole.Admin, charged.Admin)}
		// IMP-191: EPS and EDLI wages never above the PF wages (a membership changed since the month was paid);
		// IMP-187: nor the government's EPS base above the EPS wages.
		res.PF.EPSWages, res.PF.EDLIWages = min(res.PF.EPSWages, res.PF.Wages), min(res.PF.EDLIWages, res.PF.Wages)
		res.PF.EPSGovtWages = min(res.PF.EPSGovtWages, res.PF.EPSWages)
		res.PFParts = nil
		if wholeParts != nil && res.PF.Wages > 0 {
			before, err := rules.UncappedPFWages(charged.EDLIWages, end)
			if err != nil {
				return Result{}, err
			}
			_, chargedParts, err := rules.PFMonth(before, end, true)
			if err != nil {
				return Result{}, err
			}
			res.PFParts = statutory.LessParts(wholeParts, chargedParts)
		}
		// IMP-193: nor the employer's share over the month above its 12% when the membership changed within
		// the month: EPS and EPF are netted as one total, EPS first. Unchanged when it did not.
		employer := less(whole.EPS+whole.EmployerEPF, charged.EPS+charged.EmployerEPF)
		res.PF.EPS = min(res.PF.EPS, employer)
		res.PF.EmployerEPF = employer - res.PF.EPS
	}
	paid := map[string]Paise{}
	if mp := in.MonthPaid; mp != nil {
		for _, it := range mp.Items {
			if it.Code != CodeTDS && !(it.Code == CodeArrears && it.ComponentID == "") && !adjustment(it) {
				paid[it.Kind+"/"+it.Code] += it.Amount
			}
		}
		res.PaidTenths = 0
		res.ESIEmployee, res.ESIEmployer = less(month.ESIEmployee, mp.ESIEmployee), less(month.ESIEmployer, mp.ESIEmployer)
		res.PT, res.LWFEmployee, res.LWFEmployer = less(month.PT, mp.PT), less(month.LWFEmployee, mp.LWFEmployee), less(month.LWFEmployer, mp.LWFEmployer)
	}
	unpaid := func(it payrun.Item) Paise {
		if it.Code == CodeArrears && it.ComponentID == "" || adjustment(it) {
			return it.Amount
		}
		k := it.Kind + "/" + it.Code
		a := min(it.Amount, paid[k])
		paid[k] -= a
		if it.Kind == payrun.Earning {
			res.MonthPaidGross += a
		}
		return it.Amount - a
	}
	var salaryLines, statutoryLines []Line
	var noticeLine *Line
	var wages, excluded, wageLines, statutoryTotal Paise
	for _, it := range month.Items {
		// Z-23f: late unpaid leave and recoveries, below zero when charged, are wage lines as the
		// payroll engine applied them (each named for its month).
		if adjustment(it) {
			salaryLines = append(salaryLines, Line{Code: it.Code, Label: it.Name, Kind: Earning, Amount: it.Amount, Wage: true,
				Basis: "Worked out by the payroll engine for an earlier month, within half the final month's net pay (D-16)"})
			continue
		}
		if it.Amount <= 0 || it.Code == CodeTDS {
			continue
		}
		if it.Amount = unpaid(it); it.Kind == payrun.Deduction && it.Code == codeEPF {
			it.Amount = res.PF.Employee // IMP-193: net of what the month's approved runs charged, as res.PF
		}
		if it.Amount <= 0 {
			continue
		}
		if it.Kind == payrun.Deduction {
			statutoryLines = append(statutoryLines, Line{Code: it.Code, Label: it.Name, Kind: Deduction, Amount: it.Amount,
				Basis: "Payroll engine on the final month's wage lines, statutory rules for " + period.Format("January 2006")})
			statutoryTotal += it.Amount
			continue
		}
		switch class[it.ComponentID] {
		case payrun.ClassWages:
			wages += it.Amount
		case payrun.ClassExcluded:
			excluded += it.Amount
		}
		switch {
		case it.ComponentID == noticePayID:
			l := Line{Code: CodeNoticePay, Label: "Notice pay in lieu", Kind: Earning, Amount: it.Amount, Wage: s.NoticeInLieuIsWage.Value,
				Basis: fmt.Sprintf("Fixed gross %s ÷ %d × %d days released early", res.FixedGross, s.NoticeInLieuDivisor.Value, res.NoticePayDays)}
			noticeLine = &l
		case it.Code == CodeArrears && it.ComponentID == "":
			// Added after the salary below, from the arrears themselves.
		default:
			salaryLines = append(salaryLines, Line{Code: it.Code, Label: it.Name, Kind: Earning, Amount: it.Amount, Wage: true,
				Basis: "Salary for days worked to the LWD: " + paidDays + " (payroll engine proration)"})
		}
	}
	res.LeaveAdjust, res.Recoveries, res.LeaveAdjustment, res.Recovered = month.LeaveAdjust, month.Recoveries, month.LeaveAdjustment, month.Recovered
	for _, a := range month.LeaveAdjust {
		wages, excluded = wages+a.Wages, excluded+a.Excluded
	}
	for _, a := range month.Recoveries {
		wages, excluded = wages+a.Wages, excluded+a.Excluded
	}
	wages, excluded = max(wages, 0), max(excluded, 0)
	// What half the final month's net could not take is receivable: no run follows (DEFAULT, D-10).
	var due, taken Paise
	for _, a := range in.LeaveAdjust {
		due += min(a.Amount, 0)
	}
	for _, a := range in.Arrears {
		due += min(a.Amount, 0)
	}
	for _, a := range month.LeaveAdjust {
		taken += min(a.Amount, 0)
	}
	taken += month.Recovered
	var adjustRest Paise
	if rest := taken - due; rest > 0 {
		adjustRest = rest
	}
	if month.ArrearsEarnings > 0 {
		var w, x Paise
		for _, a := range in.Arrears {
			if a.Amount > 0 {
				w, x = w+a.Wages, x+a.Excluded
			}
		}
		wages, excluded = wages+w, excluded+x
		// Z-23d (D-16 (4)): one line a month, named with its tax year, for relief on arrears.
		for _, a := range in.Arrears {
			if a.Amount > 0 {
				salaryLines = append(salaryLines, Line{Code: CodeArrears, Label: payrun.ArrearsName(a.Period), Kind: Earning, Amount: a.Amount, Wage: true,
					Basis: "Arrears owed for " + a.Period.Format("January 2006") + " (arrears engine)"})
			}
		}
	}
	if noticeLine != nil {
		salaryLines = append(salaryLines, *noticeLine)
	}
	for _, l := range salaryLines {
		if l.Wage {
			wageLines += l.Amount
		}
	}
	res.Lines = append(res.Lines, salaryLines...)

	// Non-wage earnings.
	var pool Paise
	encashDays := in.EarnedLeave
	if s.EncashmentMode.Value == EncashStatutoryFloor {
		encashDays = min(encashDays, *in.FloorLeave)
	}
	// The rate (IMP-154, F2): fixed gross ÷ the divisor, or the previous month's daily average
	// when that is higher and the setting asks for the higher of both.
	atRate := func(d Hundredths, what string) (Paise, string) {
		return EncashAt(s, res.FixedGross, in.PrevEarnings, in.PrevDaysWorked, d, what)
	}
	if enc, basis := atRate(encashDays, "earned leave"); enc > 0 {
		res.Lines = append(res.Lines, Line{Code: CodeLeaveEncashment, Label: "Leave encashment", Kind: Earning, Amount: enc,
			Basis: basis + " (" + s.EncashmentMode.Value + ")" + noteOf(in.LeaveNote)})
		pool += enc
	}
	if sick, basis := atRate(in.SickLeave, "sick leave due"); in.SickLeave > 0 && sick > 0 {
		res.Lines = append(res.Lines, Line{Code: CodeSickLeavePay, Label: "Sick leave due on discharge", Kind: Earning, Amount: sick,
			Basis: basis + ": discharged while on sick leave (Karnataka S&CE s.15(5); owner decision 2026-12-16, F2)"})
		pool += sick
	}
	// Z-27g: days closed years encashed under the OSH Code and not yet paid; non-wage dues, as the
	// balance's encashment is.
	for _, y := range in.YearEndLeave {
		if y.Days <= 0 {
			continue
		}
		what := fmt.Sprintf("leave encashed at the %d year end", y.Year)
		label := fmt.Sprintf("Leave encashed at the %d year end: %s", y.Year, y.Type)
		why := ": days above the carry-forward cap when the year closed under the OSH Code, not paid by a monthly run (owner decision 2026-12-16, F2)"
		if y.Request {
			what = fmt.Sprintf("leave encashed on request in %d", y.Year)
			label = fmt.Sprintf("Leave encashed on request in %d: %s", y.Year, y.Type)
			why = ": an approved request to encash leave, not paid by a monthly run (owner decision D-43, provisional)"
		}
		if amt, basis := atRate(y.Days, what); amt > 0 {
			res.Lines = append(res.Lines, Line{Code: CodeYearEndLeave, Label: label, Kind: Earning, Amount: amt, Ref: y.Ref, Basis: basis + why})
			pool += amt
		}
	}
	grat, err := gratuityAmount(rules, in, s)
	if err != nil {
		return Result{}, err
	}
	var notCovered *Line
	if f := in.Forfeiture; f != nil {
		if f.Amount > grat.amount {
			return Result{}, fmt.Errorf("%w: %s forfeited of %s", ErrForfeitAboveGratuity, f.Amount, grat.amount)
		}
		grat.amount -= f.Amount
		grat.basis += fmt.Sprintf("; %s forfeited under SS Code s.53(6), %s: %s (entered by payroll)", f.Amount, f.Ground, strings.TrimSpace(f.Reason))
	}
	if !s.GratuityCovered.Value && grat.amount > 0 {
		notCovered = &Line{Code: CodeGratuityNotCovered, Label: "Gratuity not paid: the company is not covered", Kind: Info, Amount: grat.amount,
			Basis: "The company is not covered by Chapter V of the Code on Social Security (payroll settings), so gratuity is contractual or voluntary only and not paid here. As worked out: " + grat.basis}
		grat.amount = 0
	}
	if grat.amount > 0 {
		// Gratuity is never in the set-off pool. This is a hard rule, not a setting: gratuity is
		// protected and may be reduced only by s.53(6) forfeiture (SS Code; BR-EXT-001; research
		// EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 4 and point 9.12).
		res.Lines = append(res.Lines, Line{Code: CodeGratuity, Label: "Gratuity", Kind: Earning, Amount: grat.amount, Basis: grat.basis})
		// s.56(4): simple interest from the due date to the pay date, at the company's rate.
		if due := in.LWD.AddDate(0, 0, s.GratuityDueDays.Value); !in.PayDate.IsZero() && in.PayDate.After(due) && s.GratuityInterestBP.Value > 0 {
			late := int64(in.PayDate.Sub(due).Hours()/24 + 0.5)
			bp := int64(s.GratuityInterestBP.Value)
			if interest := perDay(grat.amount, bp*late, 10000*365); interest > 0 {
				res.Lines = append(res.Lines, Line{Code: CodeGratuityInterest, Label: "Interest on gratuity paid late", Kind: Earning, Amount: interest,
					Basis: fmt.Sprintf("Gratuity %s × %d.%02d%% × %d days ÷ 365, from the due date %s to the pay date %s (SS Code s.56(4))",
						grat.amount, bp/100, bp%100, late, due.Format("2 Jan 2006"),
						in.PayDate.Format("2 Jan 2006"))})
			}
		}
	}
	heads, notes, setOff, err := exitHeads(rules, in, res.FixedGross, grat.amount > 0)
	if err != nil {
		return Result{}, err
	}
	res.Lines = append(res.Lines, heads...)
	pool += setOff
	var info []Line
	info = append(info, notes...)
	if adjustRest > 0 {
		info = append(info, Line{Code: CodeReceivableAdjust, Label: "Receivable: late unpaid leave and excess salary not recovered", Kind: Info,
			Amount: adjustRest, Basis: "More than half the final month's net pay, and no later run follows (D-16; DEFAULT for the adviser)"})
		res.Receivable += adjustRest
	}
	if res.MonthPaidGross > 0 {
		info = append(info, Line{Code: CodeFinalMonthPaid, Label: "Final month's salary paid by the monthly payroll run", Kind: Info,
			Amount: res.MonthPaidGross, Basis: "The approved monthly run for " + period.Format("January 2006") +
				" already paid this; the settlement pays only what it did not (IMP-125)"})
	}
	if notCovered != nil {
		info = append(info, *notCovered)
	}
	if grat.review != nil {
		res.GratuityManualReview, res.GratuityReviewReason = true, grat.review.Basis
		info = append(info, *grat.review)
	}
	if in.Claims > 0 {
		res.Lines = append(res.Lines, Line{Code: CodeClaims, Label: "Verified claims not yet paid", Kind: Earning, Amount: in.Claims,
			Basis: "Verified reimbursement claims (IMP-111, IMP-112)"})
		if s.SetOffAgainstClaims.Value {
			pool += in.Claims
		}
	}
	for _, l := range res.Lines {
		res.Gross += l.Amount
	}

	// Statutory deductions, then the caller's TDS.
	res.Lines = append(res.Lines, statutoryLines...)
	if in.TDS > 0 {
		res.Lines = append(res.Lines, Line{Code: CodeTDS, Label: "Income tax (TDS)", Kind: Deduction, Amount: in.TDS,
			Basis: "TDS by the off-cycle method (IMP-092), supplied by payroll"})
		statutoryTotal += in.TDS
	}
	res.Deductions = statutoryTotal
	available := max(0, res.Gross-res.Deductions)

	// Loans and advances within the cap on wages; the rest is receivable.
	switch s.CapBase.Value {
	case CapBaseCodeWages:
		res.CapBase = statutory.CodeWages(wages, excluded, payrun.ExcludedShare)
	case CapBaseWageLines:
		res.CapBase = wageLines
	}
	res.Cap = Paise(int64(res.CapBase) * int64(s.DeductionCapBP.Value) / 10000)
	room := res.Cap
	if s.StatutoryInsideCap.Value {
		room = max(0, room-statutoryTotal)
	}
	for _, loan := range in.Loans {
		amount := max(0, min(loan.Balance, room, available))
		room, available = room-amount, available-amount
		code, label := payrun.LoanCode, "Loan recovery"
		if loan.Kind == payrun.LoanKindAdvance {
			code, label = payrun.AdvanceCode, "Salary advance recovery"
		}
		if amount > 0 {
			res.Lines = append(res.Lines, Line{Code: code, Label: label, Kind: Recovery, Amount: amount, Ref: loan.ID,
				Basis: fmt.Sprintf("Within %s%% of %s (%s): %s", bpText(s.DeductionCapBP.Value), res.CapBase, s.CapBase.Value, res.Cap)})
			res.Deductions += amount
		}
		if rest := loan.Balance - amount; rest > 0 {
			info = append(info, Line{Code: CodeReceivableLoan, Label: "Receivable: " + label, Kind: Info, Amount: rest, Ref: loan.ID,
				Basis: fmt.Sprintf("Balance %s less %s recovered within the cap", loan.Balance, amount)})
			res.Receivable += rest
		}
	}

	// UX-E-110 (D-78 (5)): assets not returned, as HR entered them: a deduction for the loss of goods
	// entrusted to the employee (an authorised deduction under the cap), after the loans.
	for _, a := range in.AssetRecoveries {
		label := []rune("Recovery: " + a.Asset) // run-line items are named in at most 80 characters
		label = label[:min(len(label), 80)]
		amount := max(0, min(a.Amount, room, available))
		room, available = room-amount, available-amount
		if amount > 0 {
			res.Lines = append(res.Lines, Line{Code: CodeAssetRecovery, Label: string(label), Kind: Recovery, Amount: amount, Ref: a.ID,
				Basis: fmt.Sprintf("Entered by HR: %s. Within %s%% of %s (%s): %s", a.Note, bpText(s.DeductionCapBP.Value), res.CapBase, s.CapBase.Value, res.Cap)})
			res.Deductions += amount
		}
		if rest := a.Amount - amount; rest > 0 {
			info = append(info, Line{Code: CodeReceivableAsset, Label: "Receivable: " + string(label[len("Recovery: "):]), Kind: Info, Amount: rest, Ref: a.ID,
				Basis: fmt.Sprintf("%s entered by HR less %s recovered within the cap", a.Amount, amount)})
			res.Receivable += rest
		}
	}

	// The notice shortfall, set off only against non-wage dues and only with consent. It comes
	// after the loans (research 8.5 orders statutory deductions, then advances and loans, under the
	// cap; the shortfall is not in that list) and, with ShortfallInsideCap, uses only what is left
	// of the cap.
	if res.ShortfallDays > 0 {
		res.ShortfallAmount = perDay(res.FixedGross, int64(res.ShortfallDays), s.ShortfallDivisor.Value)
		var setOff Paise
		if in.RecoveryConsent {
			setOff = max(0, min(res.ShortfallAmount, pool, available))
			if s.ShortfallInsideCap.Value {
				setOff = max(0, min(setOff, room))
			}
		}
		if setOff > 0 {
			basis := "Set off against non-wage dues with the employee's consent"
			if s.ShortfallInsideCap.Value {
				basis += fmt.Sprintf(", within what is left of %s%% of %s (%s): %s", bpText(s.DeductionCapBP.Value), res.CapBase, s.CapBase.Value, res.Cap)
			}
			res.Lines = append(res.Lines, Line{Code: CodeNoticeRecovery, Label: "Notice shortfall recovery", Kind: Recovery, Amount: setOff, Basis: basis})
			res.Deductions += setOff
		}
		res.Lines = append(res.Lines, Line{Code: CodeNoticeShortfall, Label: "Notice shortfall", Kind: Info, Amount: res.ShortfallAmount,
			Basis: fmt.Sprintf("Fixed gross %s ÷ %d × %d days (%d required − %d served − %d waived − %d paid in lieu)",
				res.FixedGross, s.ShortfallDivisor.Value, res.ShortfallDays, required, in.Notice.Served, in.Notice.Waived, res.NoticePayDays)})
		if rest := res.ShortfallAmount - setOff; rest > 0 {
			why := "No consent to set it off"
			if in.RecoveryConsent {
				why = "More than the non-wage dues it may be set off against"
				if s.ShortfallInsideCap.Value {
					why += ", or than what is left of the 50% cap"
				}
			}
			info = append(info, Line{Code: CodeReceivableNotice, Label: "Receivable: notice shortfall", Kind: Info, Amount: rest, Basis: why})
			res.Receivable += rest
		}
	}

	res.Net = res.Gross - res.Deductions
	if res.Net < 0 {
		info = append(info, Line{Code: CodeReceivableDeficit, Label: "Receivable: deductions above the earnings", Kind: Info, Amount: -res.Net,
			Basis: "Net payable is never below zero"})
		res.Receivable += -res.Net
		res.Net = 0
	}
	res.Lines = append(res.Lines, info...)

	res.Due, err = dues(in, s)
	return res, err
}

func bpText(b statutory.BP) string {
	if b%100 == 0 {
		return fmt.Sprintf("%d", b/100)
	}
	return fmt.Sprintf("%d.%02d", b/100, b%100)
}

// TaxableIncome is the settlement's income for TDS by the off-cycle method (IMP-092): each salary
// line by its component's taxable flag (componentTaxable, by code), arrears and notice pay in
// full, leave encashment and gratuity above their exemption settings, and claimsTaxed, the part of
// the claims the caller taxes by their treatment. Deductions, recoveries and info lines are not
// income.
func TaxableIncome(r Result, s Settings, componentTaxable map[string]bool, claimsTaxed Paise) Paise {
	var t Paise
	for _, l := range r.Lines {
		if l.Kind != Earning {
			continue
		}
		switch l.Code {
		case CodeArrears, CodeNoticePay, CodeSickLeavePay, CodeYearEndLeave:
			t += l.Amount
		case CodeLeaveEncashment:
			t += max(0, l.Amount-s.TaxExemptLeaveEncashment.Value)
		case CodeGratuity:
			t += max(0, l.Amount-s.TaxExemptGratuity.Value)
		case CodeStatutoryBonus, CodeServiceCompensation:
			t += l.Amount
		case CodeRetrenchment:
			t += max(0, l.Amount-s.TaxExemptRetrenchment.Value)
		case CodeClaims:
			t += min(l.Amount, claimsTaxed)
		default:
			if componentTaxable[l.Code] {
				t += l.Amount
			}
		}
	}
	// Z-23f: late unpaid leave and recoveries by their taxable parts (their lines have no component).
	for _, a := range r.LeaveAdjust {
		t += a.Taxable
	}
	for _, a := range r.Recoveries {
		t += a.Taxable
	}
	return max(t, 0)
}

// gratuity is the gratuity worked out for the settlement: the amount payable and its basis, or,
// when eligibility turns on BR-GRT-001 Q4 and attendance cannot show the days, a review line.
type gratuity struct {
	amount Paise
	basis  string
	review *Line
}

const q4Note = "BR-GRT-001 Q4 (SS Code s.54(B); High Court view: Madras 1996 and 2011, Kerala 2015, Delhi 2024; no Supreme Court ruling found)"

// gratuityAmount works out the gratuity.
//
// BR-GRT-001 Q4 (STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md, Q4): when strict service is one
// year short of the minimum (4 completed years) and the employee actually worked the threshold
// days in the 12 months before exit, the fifth year is completed; "a year once completed counts as
// one year", so the amount is on the minimum years too. Fixed-term staff have their own one-year
// minimum and are left to the strict rule. When attendance cannot show the days, strict five
// years applies and the case is flagged for manual review.
func gratuityAmount(rules *statutory.Rules, in Input, s Settings) (gratuity, error) {
	monthly := codeWagesOf(in)
	years, months := statutory.CompletedService(in.Joined, in.LWD)
	g, err := rules.Gratuity(monthly, years, months, in.FixedTerm, in.LWD)
	if err != nil {
		return gratuity{}, err
	}
	text := func(g statutory.GratuityResult, why string) string {
		return fmt.Sprintf("Code wages %s × %d years counted (%dy %dm), BR-GRT-001 rule: %s%s",
			monthly, g.Years, years, months, g.Version.Source.Ref, why)
	}
	switch {
	case g.Eligible:
		return gratuity{amount: g.Amount, basis: text(g, "")}, nil
	case slices.Contains(s.GratuityWaiveMinService.Value, in.Type):
		return gratuity{amount: g.Accrued, basis: text(g, "; minimum service waived on "+in.Type)}, nil
	}
	rule, err := rules.GratuityRuleOn(in.LWD)
	if err != nil {
		return gratuity{}, err
	}
	if !s.FifthYearRule.Value || in.FixedTerm || years != rule.MinYears-1 {
		return gratuity{}, nil
	}
	need, week := s.FifthYearDaysShorterWeek.Value, "fewer than six days a week"
	if in.SixDayWeek {
		need, week = s.FifthYearDaysSixDay.Value, "six days a week"
	}
	deemed, err := rules.Gratuity(monthly, rule.MinYears, 0, false, in.LWD)
	if err != nil {
		return gratuity{}, err
	}
	if in.FifthYearDaysWorked == nil {
		reason := fmt.Sprintf("%dy %dm of service: gratuity is due only if %d days were actually worked (%s) in the 12 months before exit, "+
			"and attendance cannot show them; strict %d years applied, manual review needed under %s",
			years, months, need, week, rule.MinYears, q4Note)
		return gratuity{review: &Line{Code: CodeGratuityReview, Label: "Gratuity awaiting manual review", Kind: Info,
			Amount: deemed.Amount, Basis: reason + ". Amount if the days are confirmed: " + text(deemed, "")}}, nil
	}
	if worked := *in.FifthYearDaysWorked; worked >= need {
		return gratuity{amount: deemed.Amount, basis: text(deemed, fmt.Sprintf(
			"; fifth year completed by %d days worked in the 12 months before exit (at least %d, %s) under %s",
			worked, need, week, q4Note))}, nil
	}
	return gratuity{}, nil
}

// dues works out the due dates.
func dues(in Input, s Settings) (Dues, error) {
	from := in.LWD
	if s.DueTrigger.Value == DueFromAcceptance {
		from = in.AcceptedOn
	}
	d := from
	for n, tries := 0, 0; n < s.SettlementDueWorkingDays.Value; {
		d = d.AddDate(0, 0, 1)
		if in.WorkingDay(d) {
			n++
		}
		if tries++; tries > 366 {
			return Dues{}, fmt.Errorf("%w: the working calendar has no working days after %s", ErrInput, from.Format(time.DateOnly))
		}
	}
	return Dues{
		Settlement: d,
		Gratuity:   in.LWD.AddDate(0, 0, s.GratuityDueDays.Value),
		Letters:    in.LWD.AddDate(0, 0, s.LettersDueDays.Value),
	}, nil
}

// check refuses inputs that cannot be computed.
func check(in Input, s Settings) error {
	bad := func(format string, a ...any) error {
		return fmt.Errorf("%w: "+format, append([]any{ErrInput}, a...)...)
	}
	switch {
	case !slices.Contains(separationTypes, in.Type):
		return bad("unknown separation type %q", in.Type)
	case in.LWD.IsZero() || in.LWD.Before(in.Joined):
		return bad("the LWD is before joining")
	case in.WorkingDay == nil:
		return bad("no working calendar")
	case in.Notice.Served < 0 || in.Notice.Waived < 0 || in.Notice.InLieuDays < 0 || (in.Notice.Required != nil && *in.Notice.Required < 0):
		return bad("negative notice days")
	case in.Notice.InLieuDays > 0 && !in.Notice.ReleasedEarly:
		return bad("days in lieu without an early release")
	case in.EarnedLeave < 0:
		return bad("negative leave balance")
	case s.EncashmentMode.Value == EncashStatutoryFloor && (in.FloorLeave == nil || *in.FloorLeave < 0):
		return bad("the statutory-floor mode needs the floor days")
	case in.Claims < 0 || in.TDS < 0:
		return bad("negative amount")
	case in.Forfeiture != nil && in.Type != Termination:
		return bad("gratuity is forfeited on a termination only (SS Code s.53(6))")
	case in.Forfeiture != nil && (in.Forfeiture.Amount < 0 || !slices.Contains([]string{ForfeitDamage, ForfeitMisconduct, ForfeitMoralTurpitude}, in.Forfeiture.Ground) ||
		len(strings.TrimSpace(in.Forfeiture.Reason)) < 3):
		return bad("a forfeiture needs an amount, its s.53(6) ground and a reason")
	case (in.Retrenchment || in.Misconduct) && in.Type != Termination:
		return bad("a retrenchment or a dismissal for misconduct is a termination")
	case in.Retrenchment && in.Misconduct:
		return bad("a termination is a retrenchment or a dismissal for misconduct, not both")
	case in.FifthYearDaysWorked != nil && (*in.FifthYearDaysWorked < 0 || *in.FifthYearDaysWorked > 366):
		return bad("days worked in the 12 months before exit")
	case s.DueTrigger.Value == DueFromAcceptance && in.AcceptedOn.IsZero():
		return bad("no acceptance date for the due date")
	}
	for _, l := range in.Loans {
		if l.Balance < 0 || (l.Kind != payrun.LoanKindAdvance && l.Kind != payrun.LoanKindLoan) {
			return bad("loan %s", l.ID)
		}
	}
	return nil
}

// adjustment reports whether a payroll engine item is late unpaid leave or a decrease recovered (Z-23f).
func adjustment(it payrun.Item) bool {
	return it.ComponentID == "" && (it.Code == payrun.LeaveAdjustCode || it.Code == payrun.RecoveryCode)
}

// noteOf appends a basis note after a semicolon, or nothing.
func noteOf(note string) string {
	if note == "" {
		return ""
	}
	return "; " + note
}

// codeWagesOf is the monthly wages of the salary in force on the LWD (Code on Wages s.2(y)).
func codeWagesOf(in Input) Paise {
	var wages, excluded Paise
	for _, p := range in.Salary {
		switch p.Class {
		case payrun.ClassWages:
			wages += p.Amount
		case payrun.ClassExcluded:
			excluded += p.Amount
		}
	}
	return statutory.CodeWages(wages, excluded, payrun.ExcludedShare)
}

// exitHeads works out the statutory heads of Z-27c (owner decisions D-14 and D-10) from the rule in
// force on the LWD: the earning lines, the notes, and what may be set off against (Telangana's
// compensation, a non-wage due like leave encashment). gratuityPaid: the settlement pays gratuity.
func exitHeads(rules *statutory.Rules, in Input, fixedGross Paise, gratuityPaid bool) ([]Line, []Line, Paise, error) {
	r := in.ExitRule
	if r == nil {
		return nil, nil, 0, nil
	}
	var lines, notes []Line
	var setOff Paise
	years, months := statutory.CompletedService(in.Joined, in.LWD)
	service := fmt.Sprintf("%dy %dm", years, months)
	code := codeWagesOf(in)
	source := r.Version.Source.Ref

	// Retrenchment compensation (IR Code s.70(b)); continuous service of a year, or 240 days worked in
	// the twelve months before (s.66).
	if in.Retrenchment {
		counted := years
		if months > r.PartYearMonths {
			counted++
		}
		deemed := years < r.RetrenchmentMinYears && in.FifthYearDaysWorked != nil && *in.FifthYearDaysWorked >= 240
		if years >= r.RetrenchmentMinYears || deemed {
			counted = max(counted, 1)
			why := ""
			if deemed {
				why = fmt.Sprintf("; %d days worked in the twelve months before is a year (s.66)", *in.FifthYearDaysWorked)
			}
			amount := perDay(code, int64(r.RetrenchmentDaysPerYear*counted), int64(r.RetrenchmentDivisor))
			lines = append(lines, Line{Code: CodeRetrenchment, Label: "Retrenchment compensation", Kind: Earning, Amount: amount,
				Basis: fmt.Sprintf("Code wages %s ÷ %d × %d days × %d years counted (%s; a part above %d months counts%s), IR Code s.70(b); "+
					"average pay is the code wages of the salary in force (s.2(d) averages three months, adviser to confirm). Rule: %s",
					code, r.RetrenchmentDivisor, r.RetrenchmentDaysPerYear, counted, service, r.PartYearMonths, why, source)})
		} else {
			notes = append(notes, Line{Code: CodeRetrenchmentNotDue, Label: "No retrenchment compensation: under a year's service", Kind: Info,
				Basis: fmt.Sprintf("Service %s, under %d year and fewer than 240 days worked in the twelve months before (IR Code s.70, s.66)", service, r.RetrenchmentMinYears)})
		}
		if r.ReskillingDays > 0 {
			notes = append(notes, Line{Code: CodeReskillingFund, Label: "Worker Re-skilling Fund: paid by the employer, not in this settlement", Kind: Info,
				Amount: perDay(code, int64(r.ReskillingDays), int64(r.RetrenchmentDivisor)),
				Basis: fmt.Sprintf("Code wages %s ÷ %d × %d days' wages last drawn, paid by the employer into the fund, which credits the worker within 45 days (IR Code s.83)",
					code, r.RetrenchmentDivisor, r.ReskillingDays)})
		}
	}

	// The statutory bonus of the accounting year to the LWD (Code on Wages ss.26, 27, 41(2)).
	if in.PersonsEmployed >= r.BonusMinEmployees && r.BonusMinEmployees >= 0 {
		yearStart := time.Date(in.LWD.Year(), time.April, 1, 0, 0, 0, 0, time.UTC)
		if in.LWD.Before(yearStart) {
			yearStart = yearStart.AddDate(-1, 0, 0)
		}
		from := yearStart
		if in.Joined.After(from) {
			from = in.Joined
		}
		worked := int64(in.LWD.Sub(from).Hours()/24+0.5) + 1
		yearDays := int64(yearStart.AddDate(1, 0, 0).Sub(yearStart).Hours()/24 + 0.5)
		if worked >= int64(r.BonusMinDays) {
			rule, err := rules.BonusRuleOn(in.LWD)
			if err != nil && !errors.Is(err, statutory.ErrNoRule) {
				return nil, nil, 0, err
			}
			if err == nil {
				b, err := rules.Bonus(code, 0, rule.MinBP, 12, in.LWD)
				if err != nil {
					return nil, nil, 0, err
				}
				switch {
				case !b.Eligible:
				case in.Misconduct:
					notes = append(notes, Line{Code: CodeBonusWithheld, Label: "Statutory bonus withheld: dismissed for misconduct", Kind: Info,
						Amount: perDay(b.Amount, worked, yearDays), Basis: "Payroll recorded a dismissal for misconduct: disqualified under the Code on Wages s.29"})
				default:
					amount := perDay(b.Amount, worked, yearDays)
					lines = append(lines, Line{Code: CodeStatutoryBonus, Label: "Statutory bonus (proportionate)", Kind: Earning, Amount: amount,
						Basis: fmt.Sprintf("Calculation base %s × 12 × %s%% = %s a year, for %d of %d days of the accounting year from %s; code wages %s, within the %s limit "+
							"(Code on Wages ss.26, 27; the minimum rate, and the base as the calculation floor: the minimum wage is not recorded). Rule: %s",
							rule.CalculationFloor, bpText(rule.MinBP), b.Amount, worked, yearDays, yearStart.Format("2 Jan 2006"), code, rule.EligibleWageLimit, b.Version.Source.Ref)})
				}
			}
		}
	}

	// Telangana's service compensation (S&E Act s.47).
	eligible := (in.Type == Termination && !in.Misconduct) || slices.Contains([]string{Resignation, Retirement, Medical, Death}, in.Type)
	if in.Telangana && eligible && (years >= r.TelanganaMinYears || in.Type == Death) {
		counted := years
		if months >= 6 {
			counted++
		}
		if counted > 0 {
			n := int64(r.TelanganaDaysPerYear * counted)
			amount := perDay(fixedGross, n, 26)
			rate := fmt.Sprintf("fixed gross %s ÷ 26 (the previous month's days worked are not known)", fixedGross)
			if in.PrevDaysWorked > 0 {
				amount = perDay(in.PrevEarnings, n*100, int64(in.PrevDaysWorked))
				rate = fmt.Sprintf("the previous month's earnings %s ÷ %s days worked", in.PrevEarnings, days(in.PrevDaysWorked))
			}
			basis := fmt.Sprintf("Average wages a day, %s, × %d days × %d years counted (%s; half a year or more counts), Telangana Shops and Establishments Act s.47. Rule: %s",
				rate, r.TelanganaDaysPerYear, counted, service, source)
			if gratuityPaid && !r.TelanganaWithGratuity {
				notes = append(notes, Line{Code: CodeServiceCompensationNotDue, Label: "Telangana service compensation not paid: gratuity is paid", Kind: Info,
					Amount: amount, Basis: "Not payable where gratuity is paid (s.47(5)). As worked out: " + basis})
			} else {
				lines = append(lines, Line{Code: CodeServiceCompensation, Label: "Service compensation (Telangana)", Kind: Earning, Amount: amount, Basis: basis})
				setOff += amount
			}
		}
	}
	return lines, notes, setOff, nil
}
