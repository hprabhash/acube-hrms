package payroll

// Full-and-final settlements (HR-011; IMP-125). A settlement is a payroll run of kind settlement
// for one exit (migration 00058). Its lines come from the settlement package (research table
// 8.5), with the inputs loaded here as a monthly run loads them, and its TDS by the off-cycle
// method (IMP-092): the tax at the margin of what approved runs paid this tax year. It is stored
// twice: as the run's one line (so the bank advice, the register and the statutory reports see it)
// and as the statement (settlements, settlement_lines), each line with how it was worked out.
//
// The double-payment rule (IMP-125): the settlement pays the final month unless an approved
// monthly run already paid the leaver for it; then it pays only what that line did not
// (settlement.Input.MonthPaid). A monthly run is not approved while it still pays a leaver whose
// settlement pays that month (409 settled_leaver here; a trigger backs it), and computing it
// again leaves them out.
//
// IMP-193 (M1): the PF ceiling is per member per wage month. The PF that the month's approved off-cycle
// runs charged (chargedPF) is taken off too, so the month's runs together charge PF once.

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/loanplan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/settlement"
	"github.com/hprabhash/acube-hrms/apps/api/internal/settlementdoc"
)

// employerInitiated are the separation types on which payroll may pay notice in lieu: the
// employer ends the employment (provisional implementation default IMP-125).
var employerInitiated = []string{settlement.Termination, settlement.EndOfContract, settlement.Retirement}

// companyToday is the company's business date, as app.company_today computes it (not executable
// by the application).
const companyToday = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

func businessDate(ctx context.Context, tx db.Tx) (time.Time, error) {
	var d time.Time
	err := tx.QueryRow(ctx, `SELECT `+companyToday).Scan(&d)
	return d, err
}

func (x problem) VisitListSettlementsResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCreateSettlementResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetSettlementResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitComputeSettlementResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitApproveSettlementResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetSettlementStatementPdfResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// entries are what payroll entered for a settlement: notice pay in lieu, the earned-leave
// balance in place of the leave records', the days worked in the 12 months before exit in place
// of attendance's, and a forfeiture of gratuity (Z-22a). nil fields are none.
type entries struct {
	inLieu  *int
	leave   *string
	days    *int
	forfeit *api.GratuityForfeiture
	// Z-27c: payroll's record of a termination: a retrenchment, or a dismissal for misconduct.
	retrenchment, misconduct bool
}

func isTrue(b *bool) bool { return b != nil && *b }

func validEntries(sepType string, in entries, pointer string) error {
	if in.days != nil && (*in.days < 0 || *in.days > 366) {
		return module.Invalid(pointer+"gratuityDaysWorked", "range", "Enter the days worked, from 0 to 366.")
	}
	if f := in.forfeit; f != nil {
		at := pointer + "gratuityForfeiture"
		if sepType != settlement.Termination {
			return module.Invalid(at, "termination_only", "Gratuity is forfeited on a termination only (SS Code s.53(6)).")
		}
		if v, err := ParseDecimal(f.Forfeited); err != nil || v < 0 {
			return module.Invalid(at+"/forfeited", "format", "Enter the amount forfeited in rupees.")
		}
		if !slices.Contains([]api.GratuityForfeitureGround{api.Damage, api.Misconduct, api.MoralTurpitude}, f.Ground) {
			return module.Invalid(at+"/ground", "enum", "Choose the ground under s.53(6).")
		}
		if n := utf8.RuneCountInString(strings.TrimSpace(f.Reason)); n < 3 || n > 500 {
			return module.Invalid(at+"/reason", "length", "Give the reason in 3 to 500 characters.")
		}
	}
	if (in.retrenchment || in.misconduct) && sepType != settlement.Termination {
		at := "misconduct"
		if in.retrenchment {
			at = "retrenchment"
		}
		return module.Invalid(pointer+at, "termination_only", "A retrenchment or a dismissal for misconduct is recorded on a termination only.")
	}
	if in.retrenchment && in.misconduct {
		return module.Invalid(pointer+"misconduct", "both", "A termination is a retrenchment or a dismissal for misconduct, not both.")
	}
	if in.inLieu != nil && *in.inLieu > 0 && !slices.Contains(employerInitiated, sepType) {
		return module.Invalid(pointer+"noticePayInLieuDays", "employer_only", "Notice pay in lieu is paid on a termination, end of contract or retirement only.")
	}
	if in.leave != nil {
		if _, err := ParseDecimal(*in.leave); err != nil {
			return module.Invalid(pointer+"earnedLeaveDays", "format", "Enter the days as a number.")
		}
	}
	return nil
}

// work is a settlement worked out, ready to store or to compare.
type work struct {
	run, exit, employee openapi_types.UUID
	period, lwd         time.Time
	in                  entries
	earnedLeave         settlement.Hundredths
	res                 settlement.Result
	line                payrun.Line
	salaryID, pan       string
	arrears             arrearArrays
	monthPaid           *openapi_types.UUID
	employment          string
	daysCounted         *int
}

// workOut computes a settlement run from today's records. in nil takes what was last entered.
func workOut(ctx context.Context, tx db.Tx, run openapi_types.UUID, in *entries) (*work, error) {
	w := &work{run: run}
	var sepType string
	var policy time.Time
	var prior *string
	var accepted *time.Time
	var payDate time.Time
	e := &payrun.Employee{}
	err := tx.QueryRow(ctx, `SELECT r.period, r.exit_case_id, c.employee_id, c.separation_type, c.final_lwd, c.policy_lwd, c.prior_status,
		c.accepted_at, e.joining_date, e.birth_date, e.gender IS NOT DISTINCT FROM 'female', e.employment_type, r.pay_date
		FROM payroll_runs r JOIN exit_cases c ON c.tenant_id = r.tenant_id AND c.id = r.exit_case_id
		JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
		WHERE r.id = $1 AND r.kind = 'settlement'`, run).Scan(&w.period, &w.exit, &w.employee, &sepType, &w.lwd, &policy, &prior,
		&accepted, &e.Joined, &e.Born, &e.Female, &w.employment, &payDate)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, module.NotFound()
	}
	if err != nil {
		return nil, err
	}
	var shortfall, waived int
	var consent bool
	err = tx.QueryRow(ctx, `SELECT shortfall_days, waived_days, recovery_consent FROM app.exit_case_settlement_terms($1)`, w.exit).
		Scan(&shortfall, &waived, &consent)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, module.Refuse(httpx.Forbidden())
	}
	if err != nil {
		return nil, err
	}
	if in == nil {
		in = &entries{}
		var amount, ground, reason *string
		err := tx.QueryRow(ctx, `SELECT notice_pay_in_lieu_days, trim_scale(earned_leave_entered)::text, gratuity_days_entered,
			gratuity_forfeited::text, gratuity_forfeit_ground, gratuity_forfeit_reason, retrenchment, misconduct FROM settlements WHERE run_id = $1`, run).
			Scan(&in.inLieu, &in.leave, &in.days, &amount, &ground, &reason, &in.retrenchment, &in.misconduct)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if amount != nil && ground != nil && reason != nil {
			in.forfeit = &api.GratuityForfeiture{Forfeited: *amount, Ground: api.GratuityForfeitureGround(*ground), Reason: *reason}
		}
	}
	if err := validEntries(sepType, *in, "/"); err != nil {
		return nil, err
	}
	w.in = *in

	ps, err := loadSettings(ctx, tx, w.period)
	if err != nil {
		return nil, err
	}
	id := w.employee.String()
	e.ID, e.Exited = id, &w.lwd
	people, order := map[string]*payrun.Employee{id: e}, []string{id}
	refs, err := loadInputs(ctx, tx, run, w.period, people, order)
	if err != nil {
		return nil, err
	}
	if len(e.Salary) == 0 {
		return nil, module.Conflict("no_salary", "No salary is in force on the last working day. Record it, then compute the settlement.")
	}
	if r := refs[id]; len(r) > 0 {
		w.salaryID = r[len(r)-1].id
	}
	w.pan = e.PANLast5
	if err := addUnpaidLeave(ctx, tx, w.period, people, order); err != nil {
		return nil, err
	}
	sources, err := loadArrears(ctx, tx, run, w.period, people, order)
	if err != nil {
		return nil, err
	}
	// Z-23f: late unpaid leave of earlier months, settled with the leaver's decreases (D-16 (1), (3)).
	if err := loadLeaveAdjustments(ctx, tx, run, w.period, people, order); err != nil {
		return nil, err
	}
	if err := addClaims(ctx, tx, run, w.period, people); err != nil {
		return nil, err
	}
	var perquisite statutory.Paise // the loans' perquisite to the last working day (Z-25d)
	loans, balances, share, err := settlementLoans(ctx, tx, run, w.employee, w.lwd)
	if err != nil {
		return nil, err
	}
	assetRecoveries, err := settlementAssetRecoveries(ctx, tx, w.exit)
	if err != nil {
		return nil, err
	}
	if err := settlementYTD(ctx, tx, run, w.period, e); err != nil {
		return nil, err
	}
	// Z-43e (IMP-356): and what the earlier system paid this tax year, before ACUBE.
	if err := addOpeningYTD(ctx, tx, w.period, map[string]*payrun.Employee{e.ID: e}, []string{e.ID}); err != nil {
		return nil, err
	}
	// IMP-187: the statutory rules with the company's PF wage ceiling.
	rules, err := payrollRules(ctx, tx)
	if err == nil {
		// Z-25d (D-17 (7)): the loans' perquisite for the part of the month to the last working day.
		var rule statutory.LoanPerquisiteRule
		if rule, err = rules.LoanPerquisite(w.period); err == nil {
			perquisite = loanplan.PartOf(loanplan.Perquisite(rule, balances), share)
		} else if errors.Is(err, statutory.ErrNoRule) {
			err = nil
		}
	}
	if err != nil {
		return nil, err
	}
	monthPaid, err := paidMonth(ctx, tx, rules, w.period, w.employee)
	if err != nil {
		return nil, err
	}
	if monthPaid != nil {
		w.monthPaid = &monthPaid.run
	}
	pfCharged, err := chargedPF(ctx, tx, rules, run, w.period, w.employee)
	if err != nil {
		return nil, err
	}

	s := settlement.DefaultSettings()
	var tiers [2]int
	var recovery []string
	err = tx.QueryRow(ctx, `SELECT notice_days_probation, notice_days_confirmed, notice_recovery_types FROM exit_settings`).Scan(&tiers[0], &tiers[1], &recovery)
	switch {
	case err == nil:
		s.NoticeDaysProbation.Value, s.NoticeDaysConfirmed.Value, s.NoticeRecoveryTypes.Value = tiers[0], tiers[1], recovery
		s.NoticeDaysProbation.Source, s.NoticeDaysConfirmed.Source, s.NoticeRecoveryTypes.Source = "Company setting", "Company setting", "Company setting"
	case !errors.Is(err, pgx.ErrNoRows):
		return nil, err
	}
	// Gratuity's company settings (Z-22b): coverage, the fifth-year rule and the interest rate.
	var covered, fifth bool
	var interest string
	err = tx.QueryRow(ctx, `SELECT gratuity_covered, gratuity_fifth_year_rule, gratuity_interest_percent::text FROM payroll_settings`).Scan(&covered, &fifth, &interest)
	switch {
	case err == nil:
		bp, err := ParseDecimal(interest)
		if err != nil {
			return nil, err
		}
		s.GratuityCovered.Value, s.FifthYearRule.Value, s.GratuityInterestBP.Value = covered, fifth, statutory.BP(bp)
		s.GratuityCovered.Source, s.FifthYearRule.Source, s.GratuityInterestBP.Source = "Company setting", "Company setting", "Company setting"
	case !errors.Is(err, pgx.ErrNoRows):
		return nil, err
	}
	// The legal due dates (Z-27a; D-14 (2), D-10): the settlement rule family in force on the LWD,
	// the company's version or the researched default, confirmed by the adviser like the others.
	due, err := rules.Settlement(w.lwd)
	if err != nil {
		return nil, err
	}
	s.SettlementDueWorkingDays = settlement.Value[int]{Value: due.WageDueWorkingDays, Source: due.Source.Ref}
	s.DueTrigger = settlement.Value[string]{Value: due.DueFrom, Source: due.Source.Ref}
	s.GratuityDueDays = settlement.Value[int]{Value: due.GratuityDueDays, Source: due.Source.Ref}
	s.LettersDueDays = settlement.Value[int]{Value: due.LettersDueDays, Source: due.Source.Ref}
	// Z-27c (D-14, D-10): the statutory heads, from the exit_compensation rule in force on the LWD.
	var exitRule *statutory.ExitCompensationRule
	var persons int
	switch x, err := rules.ExitCompensation(w.lwd); {
	case err == nil:
		exitRule = &x
		s.TaxExemptRetrenchment = settlement.Value[statutory.Paise]{Value: x.RetrenchmentTaxFree, Source: x.Source.Ref}
		yearStart := time.Date(w.lwd.Year(), time.April, 1, 0, 0, 0, 0, time.UTC)
		if w.lwd.Before(yearStart) {
			yearStart = yearStart.AddDate(-1, 0, 0)
		}
		if err := tx.QueryRow(ctx, `SELECT app.persons_employed_max($1, $2)`, yearStart, w.lwd).Scan(&persons); err != nil {
			return nil, err
		}
	case !errors.Is(err, statutory.ErrNoRule):
		return nil, err
	}
	// The days worked in the 12 months before exit: what payroll entered, or attendance's count.
	if err := tx.QueryRow(ctx, `SELECT app.gratuity_days_worked($1, $2)`, w.employee, w.lwd).Scan(&w.daysCounted); err != nil {
		return nil, err
	}
	daysWorked := w.daysCounted
	if in.days != nil {
		daysWorked = in.days
	}
	var forfeiture *settlement.Forfeiture
	if f := in.forfeit; f != nil {
		v, _ := ParseDecimal(f.Forfeited)
		forfeiture = &settlement.Forfeiture{Amount: statutory.Paise(v), Ground: string(f.Ground), Reason: strings.TrimSpace(f.Reason)}
	}

	// The notice: the shortfall HR confirmed (it applied the company's recovery types) less any
	// waiver; otherwise the days between the final and the policy LWD, which notice pay in lieu
	// may pay on an employer-initiated exit.
	notice := settlement.Notice{Waived: waived}
	if shortfall > 0 {
		s.NoticeRecoveryTypes.Value = []string{sepType}
		notice.Required = &shortfall
	} else {
		s.NoticeRecoveryTypes.Value = nil
		gap := max(0, int(policy.Sub(w.lwd).Hours()/24+0.5))
		notice.Required = &gap
		if in.inLieu != nil && *in.inLieu > 0 {
			if *in.inLieu > max(0, gap-waived) {
				return nil, module.Invalid("/noticePayInLieuDays", "range", fmt.Sprintf("At most the %d days of notice not served.", max(0, gap-waived)))
			}
			notice.ReleasedEarly, notice.InLieuDays = true, *in.inLieu
		}
	}

	// The earned-leave balance: what payroll entered, or the leave records' for the LWD's year.
	var leaveNote string
	if in.leave != nil {
		v, _ := ParseDecimal(*in.leave)
		w.earnedLeave = settlement.Hundredths(v)
	} else {
		var bal *string
		if err := tx.QueryRow(ctx, `SELECT app.settlement_earned_leave($1, $2, $3)::text`, w.employee, s.EarnedLeaveCode.Value, w.lwd.Year()).Scan(&bal); err != nil {
			return nil, err
		}
		if bal != nil && !strings.HasPrefix(*bal, "-") {
			v, err := ParseDecimal(*bal)
			if err != nil {
				return nil, err
			}
			w.earnedLeave = settlement.Hundredths(v)
		}
		// Z-27b (owner decision D-14 (1)): the balance is the allowance accrued to the LWD plus the days
		// carried from the year before; the line says so, or that the year before is not closed.
		if bal != nil {
			var carried *string
			if err := tx.QueryRow(ctx, `SELECT app.settlement_leave_carried($1, $2, $3)::text`, w.employee, s.EarnedLeaveCode.Value, w.lwd.Year()).Scan(&carried); err != nil {
				return nil, err
			}
			leaveNote = leaveBalanceNote(carried, w.lwd.Year())
		}
	}

	// The leave policy (IMP-154, F2): the encashment rate, and sick leave paid on discharge.
	prevEarnings, prevWorked, sickDue, err := leavePolicyInputs(ctx, tx, w, sepType, &s)
	if err != nil {
		return nil, err
	}
	// Z-27g (KL-122): the leaver's year-end leave encashment no monthly run has paid.
	var yearEnd []settlement.YearEndLeave
	yearEndDays := map[string]string{}
	yearEndRequests := map[string]bool{} // Z-92c (D-43): approved requests to encash leave
	if due, err := yearEndLeaveDue(ctx, tx, w.period); err != nil {
		return nil, err
	} else {
		for _, d := range due[w.employee.String()] {
			yearEnd = append(yearEnd, settlement.YearEndLeave{Ref: d.ref, Type: d.typ, Year: d.year, Days: d.hundredths, Request: d.request})
			yearEndDays[d.ref] = d.days
			yearEndRequests[d.ref] = d.request
		}
	}

	// The company's working calendar, for the due date.
	var offs []int16
	var holidays []time.Time
	if err := tx.QueryRow(ctx, `SELECT weekly_off, holidays FROM app.settlement_calendar($1, $2, $3)`, w.employee, w.lwd, w.lwd.AddDate(0, 3, 0)).
		Scan(&offs, &holidays); err != nil {
		return nil, err
	}
	off := map[time.Time]bool{}
	for _, h := range holidays {
		off[time.Date(h.Year(), h.Month(), h.Day(), 0, 0, 0, 0, time.UTC)] = true
	}
	working := func(t time.Time) bool {
		iso := int16(t.Weekday())
		if iso == 0 {
			iso = 7
		}
		return !slices.Contains(offs, iso) && !off[time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)]
	}

	var claims, claimsTaxed statutory.Paise
	regime := ps.Regime
	if e.Declaration != nil {
		regime = e.Declaration.Regime
	}
	taxed := func(c payrun.ClaimDue) bool {
		return c.Treatment == payrun.ClaimTaxable || (c.Treatment == payrun.ClaimOldRegime && regime != statutory.RegimeOld)
	}
	for _, c := range e.Claims {
		claims += c.Amount
		if taxed(c) {
			claimsTaxed += c.Amount
		}
	}
	acceptedOn := w.lwd
	if accepted != nil {
		acceptedOn = *accepted
	}
	input := settlement.Input{
		Type: sepType, Probation: prior != nil && *prior == "probation", Joined: e.Joined, LWD: w.lwd, AcceptedOn: acceptedOn,
		Payroll: ps, Salary: e.Salary, LOPTenths: e.LOPTenths, LOPDays: e.LOPDays, Arrears: e.Arrears, LeaveAdjust: e.LeaveAdjust, Born: e.Born, Female: e.Female,
		PTClass: e.PTClass, PTHalfGross: e.YTD.HalfGross, EPSNotMember: e.EPSNotMember, PFOption: e.PFOption, EPSDeferred: e.EPSDeferred, PFCharged: pfCharged,
		Notice: notice, RecoveryConsent: consent, EarnedLeave: w.earnedLeave, LeaveNote: leaveNote,
		SixDayWeek: len(offs) <= 1, Claims: claims, Loans: loans, AssetRecoveries: assetRecoveries, WorkingDay: working,
		PrevEarnings: prevEarnings, PrevDaysWorked: prevWorked, SickLeave: sickDue, YearEndLeave: yearEnd,
		FixedTerm: w.employment == string(api.FixedTerm), FifthYearDaysWorked: daysWorked, Forfeiture: forfeiture, PayDate: payDate,
		ExitRule: exitRule, Retrenchment: in.retrenchment, Misconduct: in.misconduct, PersonsEmployed: persons,
		Telangana: ps.PTCode == "TS" || ps.LWFState == "TS",
	}
	if monthPaid != nil {
		input.MonthPaid = &monthPaid.line
	}
	first, err := settlement.Compute(rules, input, s)
	if errors.Is(err, settlement.ErrForfeitAboveGratuity) {
		return nil, module.Invalid("/gratuityForfeiture/forfeited", "above_gratuity", "The amount forfeited is more than the gratuity worked out.")
	}
	if errors.Is(err, settlement.ErrInput) {
		return nil, module.Conflict("invalid_inputs", "The settlement cannot be worked out from these records: "+err.Error())
	}
	if err != nil {
		return nil, err
	}
	taxable := map[string]bool{}
	for _, p := range e.Salary {
		taxable[p.Code] = p.Taxable
	}
	income := settlement.TaxableIncome(first, s, taxable, claimsTaxed) + perquisite
	var tds, projected statutory.Paise
	if income > 0 {
		x := *e
		x.Variable = []payrun.Pay{{Component: payrun.Component{ID: "settlement", Code: "SETTLEMENT", Name: "Settlement", Kind: payrun.Earning,
			Class: payrun.ClassNone, Taxable: true}, Amount: income}}
		x.LOPTenths, x.LOPDays, x.Loans, x.Claims, x.Arrears, x.LeaveAdjust = 0, nil, nil, nil, nil, nil
		// IMP-191 (F1): the settlement's own professional tax counts with the year's under the old regime.
		x.YTD.PT += first.PT
		off := ps
		off.PF = false
		l, err := payrun.ComputeOffCycle(rules, w.period, off, x, payrun.OffCycleProjection(w.period, x, true), true)
		if err != nil {
			return nil, err
		}
		tds, projected = l.TDS, l.ProjectedTaxable
	}
	input.TDS = tds
	if w.res, err = settlement.Compute(rules, input, s); err != nil {
		return nil, err
	}

	// The run's line.
	r := w.res
	l := payrun.Line{EmployeeID: id, PeriodDays: r.PeriodDays, PaidTenths: r.PaidTenths, LOPTenths: r.LOPTenths, LOPLeaveTenths: r.LOPLeaveTenths,
		Gross: r.Gross, Taxable: income, ProjectedTaxable: projected, PF: r.PF, PFParts: r.PFParts, ESIEmployee: r.ESIEmployee, ESIEmployer: r.ESIEmployer,
		PT: r.PT, LWFEmployee: r.LWFEmployee, LWFEmployer: r.LWFEmployer, TDS: tds, ArrearsEarnings: r.ArrearsEarnings,
		LoanPerquisite: perquisite, LeaveAdjustment: r.LeaveAdjustment, LeaveAdjust: r.LeaveAdjust, Recovered: r.Recovered, Recoveries: r.Recoveries,
		Deductions: r.Deductions, Net: r.Gross - r.Deductions, Flags: []string{payrun.FlagLeaver}}
	component := map[string]string{}
	for _, p := range e.Salary {
		component[p.Code] = p.ID
	}
	for _, x := range r.Lines {
		switch x.Kind {
		case settlement.Earning:
			if x.Code == settlement.CodeClaims {
				at := map[string]int{}
				for _, c := range e.Claims {
					l.Claims = append(l.Claims, payrun.ClaimPayment{ID: c.ID, Amount: c.Amount, Taxed: taxed(c)})
					l.Reimbursed += c.Amount
					if i, ok := at[c.Code]; ok {
						l.Items[i].Amount += c.Amount
						continue
					}
					at[c.Code] = len(l.Items)
					name := []rune("Reimbursement: " + c.Name)
					l.Items = append(l.Items, payrun.Item{Code: payrun.ClaimCodePrefix + c.Code, Name: string(name[:min(len(name), 80)]), Kind: payrun.Earning, Amount: c.Amount})
				}
				continue
			}
			cid := component[x.Code]
			if cid != "" {
				l.MonthlyEarnings += x.Amount
			} else if x.Code != settlement.CodeArrears && x.Code != payrun.LeaveAdjustCode && x.Code != payrun.RecoveryCode {
				l.VariableEarnings += x.Amount
			}
			l.Items = append(l.Items, payrun.Item{ComponentID: cid, Code: x.Code, Name: x.Label, Kind: payrun.Earning, Amount: x.Amount})
			if x.Code == settlement.CodeYearEndLeave {
				l.LeaveEncash = append(l.LeaveEncash, payrun.LeaveEncash{Ref: x.Ref, Days: yearEndDays[x.Ref], Name: x.Label, Amount: x.Amount, Request: yearEndRequests[x.Ref]})
			}
		case settlement.Deduction, settlement.Recovery:
			l.Items = append(l.Items, payrun.Item{Code: x.Code, Name: x.Label, Kind: payrun.Deduction, Amount: x.Amount})
			// Only loan and advance lines name a loan; an asset recovery's Ref is its own (UX-E-110).
			if x.Ref != "" && (x.Code == payrun.LoanCode || x.Code == payrun.AdvanceCode) {
				l.Loans = append(l.Loans, payrun.LoanRecovery{ID: x.Ref, Amount: x.Amount})
			}
		}
	}
	switch {
	case l.Net < 0:
		l.Error = payrun.ErrNegativeNet
	case !e.HasBank:
		l.Error = payrun.ErrNoBank
	}
	w.line = l
	// Arrears owed are paid in full; a decrease is stored as far as it was recovered (Z-23f).
	for _, x := range e.Arrears {
		if x.Amount > 0 {
			w.arrears.add(id, sources[id][x.Period], x)
		}
	}
	for _, x := range r.Recoveries {
		w.arrears.add(id, sources[id][x.Period], x)
	}
	return w, nil
}

// settlementLoans are the leaver's approved loans and advances with what is left to recover,
// settled early (IMP-108): the balance on the reducing-balance schedule and the month's interest up
// to the last working day (Z-25a, owner decision D-17 (4)).
//
// Z-25d: with each loan's balance at the month's start and its perquisite terms, for the part month's
// perquisite, and the share of the month to the last working day.
// settlementAssetRecoveries are HR's recoveries in force for devices not returned (UX-E-110; D-78
// (5)), as entered, oldest first.
func settlementAssetRecoveries(ctx context.Context, tx db.Tx, exit openapi_types.UUID) ([]settlement.AssetRecovery, error) {
	rows, err := tx.Query(ctx, `SELECT id::text, asset_label, amount::text, note FROM exit_asset_recoveries
		WHERE exit_case_id = $1 AND status = 'active' ORDER BY added_at, id`, exit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []settlement.AssetRecovery
	for rows.Next() {
		var a settlement.AssetRecovery
		var amount string
		if err := rows.Scan(&a.ID, &a.Asset, &amount, &a.Note); err != nil {
			return nil, err
		}
		p, err := paise(amount)
		if err != nil {
			return nil, err
		}
		a.Amount = p
		out = append(out, a)
	}
	return out, rows.Err()
}

func settlementLoans(ctx context.Context, tx db.Tx, run, employee openapi_types.UUID, lwd time.Time) ([]settlement.Loan, []loanplan.Balance, *big.Rat, error) {
	days := time.Date(lwd.Year(), lwd.Month()+1, 0, 0, 0, 0, 0, time.UTC).Day()
	share := big.NewRat(int64(lwd.Day()), int64(days))
	rows, err := tx.Query(ctx, `SELECT o.id, o.kind, o.principal::text, o.months, o.annual_rate_bp, o.instalment::text, o.total_repayable::text,
		coalesce((SELECT sum(x.amount) FROM payroll_run_loan_recoveries x JOIN payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
		   WHERE x.tenant_id = o.tenant_id AND x.loan_id = o.id AND x.run_id <> $1 AND p.status IN ('approved', 'disbursed')), 0)::text,
		coalesce(t.medical, false), coalesce(t.insurance_reimbursed, 0)::text
		FROM employee_loans o LEFT JOIN loan_perquisite_terms t ON t.tenant_id = o.tenant_id AND t.loan_id = o.id
		WHERE o.status = 'approved' AND o.employee_id = $2 ORDER BY o.number`, run, employee)
	if err != nil {
		return nil, nil, nil, err
	}
	defer rows.Close()
	var out []settlement.Loan
	var balances []loanplan.Balance
	for rows.Next() {
		var id openapi_types.UUID
		var kind, principal, instalment, total, recovered, insured string
		var months, rate int
		var medical bool
		if err := rows.Scan(&id, &kind, &principal, &months, &rate, &instalment, &total, &recovered, &medical, &insured); err != nil {
			return nil, nil, nil, err
		}
		p := loanplan.Plan{Months: months, RateBP: statutory.BP(rate)}
		var errs [5]error
		p.Principal, errs[0] = paise(principal)
		p.Instalment, errs[1] = paise(instalment)
		p.Total, errs[2] = paise(total)
		done, err3 := paise(recovered)
		errs[3] = err3
		cover, err4 := paise(insured)
		errs[4] = err4
		if err := errors.Join(errs[:]...); err != nil {
			return nil, nil, nil, err
		}
		if due := loanplan.DueBy(p, done, share); due > 0 {
			out = append(out, settlement.Loan{ID: id.String(), Kind: kind, Balance: due})
		}
		if owed := loanplan.Opening(p, done); owed > 0 {
			balances = append(balances, loanplan.Balance{Principal: owed, RateBP: p.RateBP, Medical: medical, Insured: cover})
		}
	}
	return out, balances, share, rows.Err()
}

// settlementYTD is what approved runs of the tax year paid the leaver up to the settlement's
// month (this run aside), for TDS at the margin, and the professional-tax half-year's gross
// before the month.
func settlementYTD(ctx context.Context, tx db.Tx, run openapi_types.UUID, period time.Time, e *payrun.Employee) error {
	var taxable, tds, half, pt string
	err := tx.QueryRow(ctx, `SELECT coalesce(sum(l.taxable), 0)::text, coalesce(sum(l.tds), 0)::text,
		coalesce(sum(l.gross - l.reimbursed) FILTER (WHERE p.period >= $3 AND p.period < $2), 0)::text, coalesce(sum(l.pt), 0)::text
		FROM payroll_run_lines l JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		WHERE p.status IN ('approved', 'disbursed') AND p.period >= $1 AND p.period <= $2 AND p.id <> $4 AND l.employee_id = $5`,
		taxYearStart(period), period, halfYearStart(period), run, e.ID).Scan(&taxable, &tds, &half, &pt)
	if err != nil {
		return err
	}
	var errs [4]error
	e.YTD.Taxable, errs[0] = paise(taxable)
	e.YTD.TDS, errs[1] = paise(tds)
	e.YTD.HalfGross, errs[2] = paise(half)
	e.YTD.PT, errs[3] = paise(pt) // IMP-191 (F1): professional tax so far, deducted from income under the old regime
	return errors.Join(errs[:]...)
}

// chargedPF is the PF that the settlement month's other approved runs charged the leaver, each figure
// summed, the monthly run aside (the double-payment rule nets its line, paidMonth): IMP-193 (M1), the
// ceiling is per member per wage month. A line approved before 00087 has no EPS or EDLI wages; they were
// the PF wages, EPS wages only where EPS was charged (IMP-191).
func chargedPF(ctx context.Context, tx db.Tx, rules *statutory.Rules, run openapi_types.UUID, period time.Time, employee openapi_types.UUID) (statutory.PFResult, error) {
	var v [9]string
	var older bool
	// IMP-187: and the government EPS base; a line computed before 00090 kept none, so it is the EPS
	// wages up to its ceiling (GovtEPSWagesOf).
	err := tx.QueryRow(ctx, `SELECT coalesce(sum(l.pf_wages), 0)::text,
		coalesce(sum(coalesce(l.pf_eps_wages, CASE WHEN l.pf_eps > 0 THEN l.pf_wages ELSE 0 END)), 0)::text,
		coalesce(sum(coalesce(l.pf_edli_wages, l.pf_wages)), 0)::text, coalesce(sum(l.pf_employee), 0)::text,
		coalesce(sum(l.pf_employer_epf), 0)::text, coalesce(sum(l.pf_eps), 0)::text, coalesce(sum(l.pf_edli), 0)::text,
		coalesce(sum(l.pf_admin), 0)::text, coalesce(sum(l.pf_eps_govt_wages), 0)::text, coalesce(bool_or(l.pf_eps_govt_wages IS NULL), false)
		FROM payroll_run_lines l JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		WHERE p.status IN ('approved', 'disbursed') AND p.period = $1 AND p.kind <> 'regular' AND p.id <> $2 AND l.employee_id = $3`,
		period, run, employee).Scan(&v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6], &v[7], &v[8], &older)
	if err != nil {
		return statutory.PFResult{}, err
	}
	var p [9]statutory.Paise
	var errs [9]error
	for i := range v {
		p[i], errs[i] = paise(v[i])
	}
	if err := errors.Join(errs[:]...); err != nil {
		return statutory.PFResult{}, err
	}
	out := statutory.PFResult{Wages: p[0], EPSWages: p[1], EDLIWages: p[2], Employee: p[3], EmployerEPF: p[4], EPS: p[5], EDLI: p[6], Admin: p[7],
		EPSGovtWages: p[8]}
	if older {
		if out.EPSGovtWages, err = rules.GovtEPSWagesOf(out.EPSWages, period); err != nil {
			return statutory.PFResult{}, err
		}
	}
	return out, nil
}

type monthLine struct {
	run  openapi_types.UUID
	line payrun.Line
}

// paidMonth is the approved monthly run's line that paid the leaver for the settlement's month,
// or nil.
func paidMonth(ctx context.Context, tx db.Tx, rules *statutory.Rules, period time.Time, employee openapi_types.UUID) (*monthLine, error) {
	var m monthLine
	var line openapi_types.UUID
	var v [13]string
	var govt *string
	// IMP-191: a line approved before 00087 has no EPS or EDLI wages; they were the PF wages, EPS
	// wages only where EPS was charged. IMP-187: one computed before 00090 has no government EPS base.
	err := tx.QueryRow(ctx, `SELECT p.id, l.id, l.pf_wages::text, l.pf_employee::text, l.pf_employer_epf::text, l.pf_eps::text, l.pf_edli::text,
		l.pf_admin::text, l.esi_employee::text, l.esi_employer::text, l.pt::text, l.lwf_employee::text, l.lwf_employer::text,
		coalesce(l.pf_eps_wages, CASE WHEN l.pf_eps > 0 THEN l.pf_wages ELSE 0 END)::text, coalesce(l.pf_edli_wages, l.pf_wages)::text,
		l.pf_eps_govt_wages::text
		FROM payroll_runs p JOIN payroll_run_lines l ON l.tenant_id = p.tenant_id AND l.run_id = p.id
		WHERE p.kind = 'regular' AND p.period = $1 AND p.status IN ('approved', 'disbursed') AND l.employee_id = $2
		  AND l.error IS DISTINCT FROM 'no_salary'`, period, employee).
		Scan(&m.run, &line, &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6], &v[7], &v[8], &v[9], &v[10], &v[11], &v[12], &govt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var p [13]statutory.Paise
	var errs [13]error
	for i := range v {
		p[i], errs[i] = paise(v[i])
	}
	if err := errors.Join(errs[:]...); err != nil {
		return nil, err
	}
	m.line.PF = statutory.PFResult{Wages: p[0], Employee: p[1], EmployerEPF: p[2], EPS: p[3], EDLI: p[4], Admin: p[5], EPSWages: p[11], EDLIWages: p[12]}
	if govt != nil {
		m.line.PF.EPSGovtWages, err = paise(*govt)
	} else {
		m.line.PF.EPSGovtWages, err = rules.GovtEPSWagesOf(m.line.PF.EPSWages, period)
	}
	if err != nil {
		return nil, err
	}
	m.line.ESIEmployee, m.line.ESIEmployer, m.line.PT, m.line.LWFEmployee, m.line.LWFEmployer = p[6], p[7], p[8], p[9], p[10]
	rows, err := tx.Query(ctx, `SELECT coalesce(component_id::text, ''), code, name, kind, amount::text FROM payroll_run_line_items
		WHERE line_id = $1 ORDER BY position`, line)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var it payrun.Item
		var amount string
		if err := rows.Scan(&it.ComponentID, &it.Code, &it.Name, &it.Kind, &amount); err != nil {
			return nil, err
		}
		if it.Amount, err = paise(amount); err != nil {
			return nil, err
		}
		m.line.Items = append(m.line.Items, it)
	}
	return &m, rows.Err()
}

// settle works out a settlement run and stores it, computed.
func settle(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, in *entries) error {
	var marks []byte
	if err := tx.QueryRow(ctx, `SELECT app.payroll_input_marks($1)`, run).Scan(&marks); err != nil {
		return err
	}
	w, err := workOut(ctx, tx, run, in)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM settlements WHERE run_id = $1`, run); err != nil {
		return err
	}
	r := w.res
	var review *string
	if r.GratuityManualReview {
		review = module.Ptr(clip(r.GratuityReviewReason, 300))
	}
	var leaveEntered *string
	if w.in.leave != nil {
		leaveEntered = w.in.leave
	}
	var forfeited, ground, reason *string
	if f := w.in.forfeit; f != nil {
		v, _ := ParseDecimal(f.Forfeited)
		forfeited, ground, reason = module.Ptr(statutory.Paise(v).String()), module.Ptr(string(f.Ground)), module.Ptr(strings.TrimSpace(f.Reason))
	}
	var interest statutory.Paise
	for _, l := range r.Lines {
		if l.Code == settlement.CodeGratuityInterest {
			interest += l.Amount
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO settlements (tenant_id, run_id, exit_case_id, last_working_day, fixed_gross, gross, deductions, net,
		receivable, shortfall_days, shortfall_value, notice_pay_days, notice_pay_in_lieu_days, earned_leave_days, earned_leave_entered, cap_base, cap,
		settlement_due, gratuity_due, letters_due, gratuity_review, gratuity_review_reason, month_paid_run,
		gratuity_days_entered, gratuity_days_counted, gratuity_forfeited, gratuity_forfeit_ground, gratuity_forfeit_reason, gratuity_interest,
		retrenchment, misconduct)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23,
		$24, $25, $26::numeric, $27, $28, $29::numeric, $30, $31)`,
		b.TenantID, run, w.exit, w.lwd, r.FixedGross.String(), r.Gross.String(), r.Deductions.String(), r.Net.String(), r.Receivable.String(),
		r.ShortfallDays, r.ShortfallAmount.String(), r.NoticePayDays, w.in.inLieu, hundredths(w.earnedLeave), leaveEntered,
		r.CapBase.String(), r.Cap.String(), r.Due.Settlement, r.Due.Gratuity, r.Due.Letters, r.GratuityManualReview, review, w.monthPaid,
		w.in.days, w.daysCounted, forfeited, ground, reason, interest.String(), w.in.retrenchment, w.in.misconduct); err != nil {
		return err
	}
	// A forfeiture is audited with its ground each time the settlement is worked out with it.
	if ground != nil {
		if err := db.RecordAuditDetails(ctx, tx, b, "settlement.gratuity_forfeited", "payroll_run", run.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"ground": *ground}); err != nil {
			return err
		}
	}
	var pos []int32
	var code, label, kind, value, basis []string
	var wage []bool
	for i, l := range r.Lines {
		pos, code, label, kind = append(pos, int32(i+1)), append(code, l.Code), append(label, clip(l.Label, 120)), append(kind, string(l.Kind))
		value, wage, basis = append(value, l.Amount.String()), append(wage, l.Wage), append(basis, clip(l.Basis, 500))
	}
	if len(pos) > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO settlement_lines (tenant_id, run_id, position, code, label, kind, value, wage, basis)
			SELECT $1, $2, u.p, u.c, u.l, u.k, u.v, u.w, u.b FROM unnest($3::int[], $4::text[], $5::text[], $6::text[], $7::numeric[], $8::bool[], $9::text[])
			AS u(p, c, l, k, v, w, b)`, b.TenantID, run, pos, code, label, kind, value, wage, basis); err != nil {
			return err
		}
	}
	lineID, err := uuid.NewV7()
	if err != nil {
		return err
	}
	var la lineArrays
	var it itemArrays
	la.add(lineID.String(), w.salaryID, w.line, w.pan)
	for i, x := range w.line.Items {
		it.add(lineID.String(), x, i+1)
	}
	if err := storeLines(ctx, tx, b, run, la, it, w.arrears, partArrays{}); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE payroll_runs SET input_marks = $2 WHERE id = $1`, run, marks)
	return err
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n-1]) + "…"
}

func hundredths(h settlement.Hundredths) string { return fmt.Sprintf("%d.%02d", h/100, h%100) }

// ---- Handlers ----

func settlementRun(ctx context.Context, tx db.Tx, run openapi_types.UUID) (exit, employee openapi_types.UUID, err error) {
	err = tx.QueryRow(ctx, `SELECT r.exit_case_id, c.employee_id FROM payroll_runs r JOIN exit_cases c ON c.tenant_id = r.tenant_id AND c.id = r.exit_case_id
		WHERE r.id = $1 AND r.kind = 'settlement'`, run).Scan(&exit, &employee)
	if errors.Is(err, pgx.ErrNoRows) {
		err = module.NotFound()
	}
	return exit, employee, err
}

// notOwn refuses the leaver: nobody settles, approves or reads their own settlement here.
func notOwn(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	var own bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, employee).Scan(&own); err != nil {
		return err
	}
	if own {
		return module.Refuse(httpx.Refused("own_settlement", "This is your own settlement: someone else handles it."))
	}
	return nil
}

func settlementDetail(ctx context.Context, tx db.Tx, run openapi_types.UUID) (api.SettlementDetail, error) {
	var out api.SettlementDetail
	today, err := businessDate(ctx, tx)
	if err != nil {
		return out, err
	}
	s, ok, err := settlementdoc.Read(ctx, tx, settlementdoc.ByRun, run, today)
	if err != nil {
		return out, err
	}
	if !ok {
		return out, module.NotFound()
	}
	r, err := readRun(ctx, tx, run)
	if err != nil {
		return out, err
	}
	out = api.SettlementDetail{RunId: s.RunId, ExitId: s.ExitId, Employee: s.Employee, SeparationType: s.SeparationType, Status: s.Status,
		LastWorkingDay: s.LastWorkingDay, FixedGross: s.FixedGross, Gross: s.Gross, Deductions: s.Deductions, Net: s.Net, Receivable: s.Receivable,
		ShortfallDays: s.ShortfallDays, ShortfallValue: s.ShortfallValue, NoticePayDays: s.NoticePayDays, NoticePayInLieuDays: s.NoticePayInLieuDays,
		EarnedLeaveDays: s.EarnedLeaveDays, EarnedLeaveEntered: s.EarnedLeaveEntered, CapBase: s.CapBase, Cap: s.Cap, Due: s.Due,
		GratuityReview: s.GratuityReview, GratuityReviewReason: s.GratuityReviewReason, MonthPaidByRun: s.MonthPaidByRun, Lines: s.Lines,
		EmploymentType: s.EmploymentType, GratuityDaysEntered: s.GratuityDaysEntered, GratuityDaysCounted: s.GratuityDaysCounted,
		GratuityForfeiture: s.GratuityForfeiture, GratuityInterest: s.GratuityInterest, GratuityNominees: s.GratuityNominees,
		LettersAvailable: s.LettersAvailable, Retrenchment: s.Retrenchment, Misconduct: s.Misconduct, OpenClaims: s.OpenClaims, RunStatus: r.Status, PayDate: r.PayDate, YouComputed: r.YouComputed, ComputedAt: r.ComputedAt,
		ApprovedAt: r.ApprovedAt, DisbursedAt: r.DisbursedAt, Problems: []api.SettlementDetailProblems{}}
	var lineErr *string
	if err := tx.QueryRow(ctx, `SELECT error FROM payroll_run_lines WHERE run_id = $1 LIMIT 1`, run).Scan(&lineErr); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	if lineErr != nil && *lineErr == payrun.ErrNoBank {
		out.Problems = append(out.Problems, api.SettlementDetailProblemsNoBank)
	}
	return out, nil
}

func (h *Handlers) ListSettlements(ctx context.Context, _ api.ListSettlementsRequestObject) (api.ListSettlementsResponseObject, error) {
	out := api.SettlementList{Data: []api.SettlementSummary{}, ToSettle: []api.SettlementCandidate{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsView, codeRunsManage, codeRunsApprove); err != nil {
			return err
		}
		today, err := businessDate(ctx, tx)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT r.id, c.id, e.id, e.employee_code, `+personName+`, c.status, r.status, c.final_lwd,
			s.net::text, s.receivable::text, s.settlement_due, s.gratuity_due, s.letters_due,
			EXISTS (SELECT 1 FROM settlement_lines g WHERE g.tenant_id = s.tenant_id AND g.run_id = s.run_id AND g.code = 'GRATUITY' AND g.value > 0)
			FROM payroll_runs r JOIN exit_cases c ON c.tenant_id = r.tenant_id AND c.id = r.exit_case_id
			JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
			LEFT JOIN settlements s ON s.tenant_id = r.tenant_id AND s.run_id = r.id
			WHERE r.kind = 'settlement' AND NOT app.bound_user_is_employee(c.employee_id)
			ORDER BY c.final_lwd DESC, e.employee_code`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var x api.SettlementSummary
			var status, runStatus string
			var lwd time.Time
			var dueS, dueG, dueL *time.Time
			var gratuity bool
			if err := rows.Scan(&x.RunId, &x.ExitId, &x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName, &status, &runStatus, &lwd,
				&x.Net, &x.Receivable, &dueS, &dueG, &dueL, &gratuity); err != nil {
				rows.Close()
				return err
			}
			x.Status, x.RunStatus, x.LastWorkingDay = api.ExitStatus(status), api.PayrollRunStatus(runStatus), openapi_types.Date{Time: lwd}
			if dueS != nil && dueG != nil && dueL != nil {
				paid := runStatus == "disbursed"
				x.Due = &api.SettlementDue{Settlement: openapi_types.Date{Time: *dueS}, Gratuity: openapi_types.Date{Time: *dueG},
					Letters: openapi_types.Date{Time: *dueL}, SettlementOverdue: !paid && today.After(*dueS), GratuityOverdue: gratuity && !paid && today.After(*dueG)}
			}
			out.Data = append(out.Data, x)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		rows, err = tx.Query(ctx, `SELECT c.id, e.id, e.employee_code, `+personName+`, c.separation_type, c.status, c.final_lwd
			FROM exit_cases c JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
			WHERE c.status IN ('confirmed', 'clearing') AND c.final_lwd < `+companyToday+`
			  AND NOT app.bound_user_is_employee(c.employee_id)
			  AND NOT EXISTS (SELECT 1 FROM payroll_runs r WHERE r.tenant_id = c.tenant_id AND r.exit_case_id = c.id)
			ORDER BY c.final_lwd, e.employee_code`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.SettlementCandidate
			var sepType, status string
			var lwd time.Time
			if err := rows.Scan(&x.ExitId, &x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName, &sepType, &status, &lwd); err != nil {
				return err
			}
			x.SeparationType, x.Status, x.LastWorkingDay = api.ExitSeparationType(sepType), api.ExitStatus(status), openapi_types.Date{Time: lwd}
			out.ToSettle = append(out.ToSettle, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListSettlements200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateSettlement(ctx context.Context, req api.CreateSettlementRequestObject) (api.CreateSettlementResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.SettlementDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payroll-run:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		var status, sepType, code string
		var lwd *time.Time
		var employee openapi_types.UUID
		err := tx.QueryRow(ctx, `SELECT c.status, c.separation_type, c.final_lwd, c.employee_id, e.employee_code
			FROM exit_cases c JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id WHERE c.id = $1`, in.ExitId).
			Scan(&status, &sepType, &lwd, &employee, &code)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if err := notOwn(ctx, tx, employee); err != nil {
			return err
		}
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_runs WHERE exit_case_id = $1)`, in.ExitId).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return module.Conflict("settlement_exists", "This exit already has a settlement.")
		}
		if (status != "confirmed" && status != "clearing") || lwd == nil {
			return module.Conflict("not_confirmed", "HR confirms the exit before it is settled.")
		}
		today, err := businessDate(ctx, tx)
		if err != nil {
			return err
		}
		if !lwd.Before(today) {
			return module.Conflict("not_due", "The settlement is opened after the last working day.")
		}
		period := time.Date(lwd.Year(), lwd.Month(), 1, 0, 0, 0, 0, time.UTC)
		if in.PayDate.Before(period) {
			return module.Invalid("/payDate", "range", "The pay date is on or after the first of the last working day's month.")
		}
		e := entries{inLieu: in.NoticePayInLieuDays, leave: in.EarnedLeaveDays, days: in.GratuityDaysWorked, forfeit: in.GratuityForfeiture,
			retrenchment: isTrue(in.Retrenchment), misconduct: isTrue(in.Misconduct)}
		if err := validEntries(sepType, e, "/"); err != nil {
			return err
		}
		if _, err := loadSettings(ctx, tx, period); err != nil {
			return err
		}
		var run openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO payroll_runs (tenant_id, period, pay_date, kind, label, exit_case_id)
			VALUES ($1, $2, $3, 'settlement', $4, $5) RETURNING id`, b.TenantID, period, in.PayDate.Time, "Settlement "+code, in.ExitId).Scan(&run); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "payroll_run.created", "payroll_run", run.String()); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "exit.settling", "exit_case", in.ExitId.String()); err != nil {
			return err
		}
		if err := settle(ctx, tx, b, run, &e); err != nil {
			return err
		}
		if out, err = settlementDetail(ctx, tx, run); err != nil {
			return err
		}
		return audit(ctx, tx, b, "settlement.computed", "payroll_run", run.String())
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateSettlement201JSONResponse{Body: out, Headers: api.CreateSettlement201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.RunId)), Location: module.Location("/payroll/settlements/%s", out.RunId)}}, nil
}

func (h *Handlers) GetSettlement(ctx context.Context, req api.GetSettlementRequestObject) (api.GetSettlementResponseObject, error) {
	var out api.SettlementDetail
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsView, codeRunsManage, codeRunsApprove); err != nil {
			return err
		}
		_, employee, err := settlementRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if err := notOwn(ctx, tx, employee); err != nil {
			return err
		}
		if out, err = settlementDetail(ctx, tx, req.RunId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "settlement.viewed", "payroll_run", req.RunId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetSettlement200JSONResponse{Body: out}, nil
}

func (h *Handlers) ComputeSettlement(ctx context.Context, req api.ComputeSettlementRequestObject) (api.ComputeSettlementResponseObject, error) {
	var out api.SettlementDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, err := editableRun(ctx, tx, req.RunId); err != nil {
			return err
		}
		_, employee, err := settlementRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if err := notOwn(ctx, tx, employee); err != nil {
			return err
		}
		var in *entries
		// Any input given replaces all of them; none keeps what was entered.
		if x := req.Body; x != nil && (x.NoticePayInLieuDays != nil || x.EarnedLeaveDays != nil || x.GratuityDaysWorked != nil || x.GratuityForfeiture != nil ||
			x.Retrenchment != nil || x.Misconduct != nil) {
			in = &entries{inLieu: x.NoticePayInLieuDays, leave: x.EarnedLeaveDays, days: x.GratuityDaysWorked, forfeit: x.GratuityForfeiture,
				retrenchment: isTrue(x.Retrenchment), misconduct: isTrue(x.Misconduct)}
		}
		if err := settle(ctx, tx, b, req.RunId, in); err != nil {
			return err
		}
		if out, err = settlementDetail(ctx, tx, req.RunId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "settlement.computed", "payroll_run", req.RunId.String())
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ComputeSettlement200JSONResponse{Body: out}, nil
}

func (h *Handlers) ApproveSettlement(ctx context.Context, req api.ApproveSettlementRequestObject) (api.ApproveSettlementResponseObject, error) {
	var out api.SettlementDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsApprove); err != nil {
			return err
		}
		if err := lifecycleLock(ctx, tx, b); err != nil {
			return err
		}
		_, status, err := openRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		exit, employee, err := settlementRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if err := notOwn(ctx, tx, employee); err != nil {
			return err
		}
		switch status {
		case "draft":
			return module.Conflict("not_computed", "Compute the settlement before approving it.")
		case "approved", "disbursed":
			return errLocked()
		}
		r, err := readRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if r.YouComputed {
			return module.Refuse(httpx.Refused("maker_checker", "You computed this settlement, so someone else approves it."))
		}
		d, err := detail(ctx, tx, r)
		if err != nil {
			return err
		}
		if len(d.InputsChanged) > 0 {
			return module.Conflict("inputs_changed", "The records this settlement reads changed since it was computed. Compute it again, then approve.")
		}
		if changed, err := arrearsChanged(ctx, tx, b, req.RunId); err != nil {
			return err
		} else if changed {
			return module.Conflict("arrears_changed", "Another run has paid some of these arrears since this settlement was computed. Compute it again, then approve.")
		}
		if changed, err := leaveAdjustmentsChanged(ctx, tx, b, req.RunId); err != nil {
			return err
		} else if changed {
			return module.Conflict("leave_adjusted", "Another run has charged or refunded some of this late unpaid leave since this settlement was computed. Compute it again, then approve.")
		}
		if paid, err := leaveEncashmentsPaid(ctx, tx, b, req.RunId); err != nil {
			return err
		} else if paid {
			return module.Conflict("leave_encashed", "Another run has paid some of this year-end leave encashment since this settlement was computed. Compute it again, then approve.")
		}
		// Z-26f (D-18 (4)): the leaver's claims are decided first (migration 00158 refuses it too).
		var open int
		if err := tx.QueryRow(ctx, `SELECT coalesce(app.open_claims($1), 0)`, employee).Scan(&open); err != nil {
			return err
		}
		if open > 0 {
			return module.Conflict("claims_open", fmt.Sprintf("%d of the leaver's expense claims still wait for a decision. Verify, send back or reject each, then approve.", open))
		}
		if changed, err := earlierRunUnlocked(ctx, tx, req.RunId); err != nil {
			return err
		} else if changed {
			return module.Conflict("earlier_run_unlocked", "An earlier payroll run of this tax year was unlocked since this settlement was computed. Compute it again, then approve.")
		}
		if len(d.Problems) > 0 {
			return module.Conflict("run_problems", "Record the employee's bank account, compute the settlement again, then approve.")
		}
		if _, err := tx.Exec(ctx, `UPDATE payroll_runs SET status = 'approved' WHERE id = $1`, req.RunId); err != nil {
			return err
		}
		if out, err = settlementDetail(ctx, tx, req.RunId); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "payroll_run.approved", "payroll_run", req.RunId.String()); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "exit.settled", "exit_case", exit.String()); err != nil {
			return err
		}
		// Z-25b (owner decision D-17 (3)): a loan or advance the final pay did not cover is recorded as
		// owed (the receivable line) and those who manage exits are alerted to recover it.
		for _, l := range out.Lines {
			if l.Code == settlement.CodeReceivableLoan {
				hr, err := module.Holders(ctx, tx, "exits.manage", nil)
				if err != nil {
					return err
				}
				return module.Notify(ctx, tx, module.Notice{Type: "settlement.loan_owed", Users: module.Without(hr, b.UserID), Email: true})
			}
		}
		return nil
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ApproveSettlement200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetSettlementStatementPdf(ctx context.Context, req api.GetSettlementStatementPdfRequestObject) (api.GetSettlementStatementPdfResponseObject, error) {
	var body []byte
	var name string
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsView, codeRunsManage, codeRunsApprove); err != nil {
			return err
		}
		_, employee, err := settlementRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if err := notOwn(ctx, tx, employee); err != nil {
			return err
		}
		today, err := businessDate(ctx, tx)
		if err != nil {
			return err
		}
		s, ok, err := settlementdoc.Read(ctx, tx, settlementdoc.ByRun, req.RunId, today)
		if err != nil {
			return err
		}
		if !ok {
			return module.NotFound()
		}
		if s.Status != api.ExitStatusSettled && s.Status != api.ExitStatusClosed {
			return module.Conflict("not_approved", "The statement is issued once the settlement is approved.")
		}
		company, err := settlementdoc.Company(ctx, tx, b)
		if err != nil {
			return err
		}
		// KL-150: the legal details the settlement run's approval recorded.
		legal, err := legaldetails.ForRun(ctx, tx, s.RunId.String())
		if err != nil {
			return err
		}
		// Z-28b (D-28 (4)): the leaver's branch's own registrations, on the last working day.
		if legal, err = legal.ForEmployee(ctx, tx, s.Employee.Id.String(), s.LastWorkingDay.Time); err != nil {
			return err
		}
		// Z-27e: the logo of the legal details the approval recorded.
		logo, err := legaldetails.Image(ctx, tx, h.Store, legal.LogoFileID)
		if err != nil {
			return err
		}
		body, name = settlementdoc.StatementOn(logo, company, s, legal, time.Now())
		return audit(ctx, tx, b, "settlement.statement_downloaded", "payroll_run", req.RunId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetSettlementStatementPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetSettlementStatementPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// settledLeaver says whether a monthly run still pays someone whose settlement pays that month
// or an earlier one (and was not worked out on this run's pay): the double-payment rule.
func settledLeaver(ctx context.Context, tx db.Tx, run openapi_types.UUID) (bool, error) {
	var found bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_runs m
		JOIN payroll_run_lines l ON l.tenant_id = m.tenant_id AND l.run_id = m.id
		JOIN exit_cases c ON c.tenant_id = l.tenant_id AND c.employee_id = l.employee_id
		JOIN payroll_runs s ON s.tenant_id = c.tenant_id AND s.exit_case_id = c.id AND s.kind = 'settlement'
		LEFT JOIN settlements t ON t.tenant_id = s.tenant_id AND t.run_id = s.id
		WHERE m.id = $1 AND m.kind = 'regular' AND s.period <= m.period AND t.month_paid_run IS DISTINCT FROM m.id)`, run).Scan(&found)
	return found, err
}

// leaveBalanceNote explains the encashed balance (Z-27b): the accrual to the LWD and the days carried
// from the year before; nil carried means that year is not closed, so none were counted.
func leaveBalanceNote(carried *string, year int) string {
	switch {
	case carried == nil:
		return fmt.Sprintf("the balance on the LWD: the allowance accrued to it less leave taken; the %d leave year is not closed, so no days are carried from it", year-1)
	case *carried == "0" || *carried == "0.00" || *carried == "0.0":
		return "the balance on the LWD: the allowance accrued to it less leave taken"
	default:
		return fmt.Sprintf("the balance on the LWD: the allowance accrued to it, %s days carried from %d, less leave taken", strings.TrimSuffix(strings.TrimSuffix(*carried, ".00"), ".0"), year-1)
	}
}
