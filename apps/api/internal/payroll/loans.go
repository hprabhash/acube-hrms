package payroll

// Loans and advances (IMP-108, LOAN-001, LOAN-002; BR-LOAN-001): an employee requests a salary
// advance or a personal loan within the company's loan settings in force (IMP-164, loansettings.go:
// owner decision 2026-12-16 item 12, advances only by default, personal loans off and switchable;
// arithmetic in package loanplan); payroll (salary managers) approves or rejects it, never their
// own, and may mark an active loan to be settled in the next regular run. Regular runs recover
// it after tax, never below zero net pay (payrun). Recovered and outstanding amounts count
// recoveries in approved or paid runs. The cheap-loan perquisite is not computed (KL-105).

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/loanplan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// loanSelect reads loans with what approved or paid runs have recovered (app.employee_loan_recovered,
// migration 00048: an employee does not see an approved run before it is paid).
const loanSelect = `SELECT o.id, o.number, o.kind, o.principal::text, o.months, o.annual_rate_bp, o.instalment::text,
	o.total_repayable::text, o.purpose, o.status, o.requested_at, o.decided_at, o.decision_reason, o.start_period, o.settle_reason,
	coalesce(r.recovered, 0)::text, coalesce(r.recoveries, 0), r.last_period, e.id, e.employee_code, ` + personName + `,
	t.medical, t.insurance_reimbursed::text, t.reason, t.set_at
	FROM employee_loans o JOIN employees e ON e.tenant_id = o.tenant_id AND e.id = o.employee_id
	LEFT JOIN LATERAL app.employee_loan_recovered(o.id) r ON true
	LEFT JOIN loan_perquisite_terms t ON t.tenant_id = o.tenant_id AND t.loan_id = o.id `

// loanRow is one loan as read, before its status and months are worked out.
type loanRow struct {
	loan      api.Loan
	employee  api.RunPeople
	plan      loanplan.Plan
	recovered statutory.Paise
	last      *time.Time // the latest month recovered
	stored    string     // the stored status
	start     *time.Time
}

func scanLoans(rows pgx.Rows) ([]loanRow, error) {
	defer rows.Close()
	out := []loanRow{}
	for rows.Next() {
		var x loanRow
		l := &x.loan
		var principal, instalment, total, recovered string
		var medical *bool
		var insured, reason *string
		var setAt *time.Time
		if err := rows.Scan(&l.Id, &l.Number, &l.Kind, &principal, &l.Months, &l.AnnualRateBp, &instalment, &total, &l.Purpose,
			&x.stored, &l.RequestedAt, &l.DecidedAt, &l.DecisionReason, &x.start, &l.SettleReason, &recovered, &l.Recoveries,
			&x.last, &x.employee.Id, &x.employee.Code, &x.employee.Name, &medical, &insured, &reason, &setAt); err != nil {
			return nil, err
		}
		// Z-25d: the loan's perquisite terms, once payroll sets them.
		if medical != nil && insured != nil && reason != nil && setAt != nil {
			l.PerquisiteTerms = &api.LoanPerquisiteTerms{Medical: *medical, InsuranceReimbursed: *insured, Reason: *reason, SetAt: *setAt}
		}
		var errs [4]error
		x.plan.Principal, errs[0] = paise(principal)
		x.plan.Instalment, errs[1] = paise(instalment)
		x.plan.Total, errs[2] = paise(total)
		x.recovered, errs[3] = paise(recovered)
		if err := errors.Join(errs[:]...); err != nil {
			return nil, err
		}
		x.plan.Months, x.plan.RateBP = l.Months, statutory.BP(l.AnnualRateBp)
		x.plan.Interest = x.plan.Total - x.plan.Principal
		out = append(out, x)
	}
	return out, rows.Err()
}

func month(t time.Time) string { return t.Format("2006-01") }

// finish works out the loan's status, balance and months.
func (x *loanRow) finish() api.Loan {
	l := x.loan
	l.Principal, l.Instalment, l.TotalRepayable = x.plan.Principal.String(), x.plan.Instalment.String(), x.plan.Total.String()
	l.Interest = x.plan.Interest.String()
	l.Recovered = x.recovered.String()
	// Z-25a (D-17 (4)): the schedule on the reducing balance, dated from the first month recovered.
	l.Schedule = []api.LoanScheduleRow{}
	for _, r := range loanplan.Schedule(x.plan) {
		row := api.LoanScheduleRow{Month: r.Month, Opening: r.Opening.String(), Interest: r.Interest.String(), Principal: r.Principal.String(),
			Instalment: r.Instalment.String(), Closing: r.Closing.String()}
		if x.start != nil && x.stored == "approved" {
			row.Period = module.Ptr(month(x.start.AddDate(0, r.Month-1, 0)))
		}
		l.Schedule = append(l.Schedule, row)
	}
	left := max(0, x.plan.Total-x.recovered)
	l.Outstanding = statutory.Paise(0).String()
	l.Status = api.LoanStatus(x.stored)
	if x.stored != "approved" {
		return l
	}
	l.StartPeriod = module.Ptr(month(*x.start))
	if left == 0 {
		l.Status = api.LoanStatusClosed
		if x.last != nil {
			l.EndPeriod = module.Ptr(month(*x.last))
		}
		return l
	}
	l.Status = api.LoanStatusActive
	l.Outstanding = left.String()
	next := *x.start
	if x.last != nil && !x.last.Before(next) {
		next = x.last.AddDate(0, 1, 0)
	}
	months := 1
	if l.SettleReason == nil {
		months = int((left + x.plan.Instalment - 1) / x.plan.Instalment)
	}
	l.EndPeriod = module.Ptr(month(next.AddDate(0, months-1, 0)))
	return l
}

func (x *loanRow) open() bool {
	return x.stored == "pending" || (x.stored == "approved" && x.recovered < x.plan.Total)
}

// loanContext is the rule a new request follows (the company's loan settings, IMP-164) and the
// company's today.
func loanContext(ctx context.Context, tx db.Tx) (loanplan.Rule, time.Time, error) {
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return loanplan.Rule{}, today, err
	}
	r, err := loanRule(ctx, tx, today)
	return r, today, err
}

func apiRule(r loanplan.Rule) api.LoanRule {
	return api.LoanRule{
		Version: r.SettingsVersion, AdvanceNetPercent: r.AdvanceNetPercent,
		EffectiveFrom: openapi_types.Date{Time: r.EffectiveFrom}, Source: r.Source.Ref,
		AdvanceMonths: api.MonthRange{Min: r.AdvanceMinMonths, Max: r.AdvanceMaxMonths},
		LoanMonths:    api.MonthRange{Min: r.LoanMinMonths, Max: r.LoanMaxMonths},
		LoanLimit:     r.LoanLimit.String(), LoanMinServiceYears: r.LoanMinServiceYears,
		InterestFreeUpTo: r.InterestFreeUpTo.String(), AnnualRateBp: int(r.AnnualRate),
		ShareGuidelinePct: r.ShareGuidelinePct, PerquisiteThreshold: r.PerquisiteThreshold.String(),
	}
}

// borrower is what the caller's requests are checked against.
type borrower struct {
	id      openapi_types.UUID
	net     *statutory.Paise // the latest paid monthly payslip's net pay
	service int              // whole months since joining
	loans   []loanRow
}

func readBorrower(ctx context.Context, tx db.Tx, b db.Binding, today time.Time) (borrower, error) {
	var out borrower
	me, err := leave.OwnEmployee(ctx, tx, b)
	if err != nil {
		return out, err
	}
	out.id = me
	var joined time.Time
	if err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1`, me).Scan(&joined); err != nil {
		return out, err
	}
	out.service = (today.Year()-joined.Year())*12 + int(today.Month()-joined.Month())
	if today.Day() < joined.Day() {
		out.service--
	}
	out.service = max(0, out.service)
	var net *string
	err = tx.QueryRow(ctx, `SELECT l.net::text FROM payroll_run_lines l JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		WHERE l.employee_id = $1 AND p.kind = 'regular' AND p.status = 'disbursed' AND l.error IS NULL
		ORDER BY p.period DESC LIMIT 1`, me).Scan(&net)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	if net != nil {
		v, err := paise(*net)
		if err != nil {
			return out, err
		}
		out.net = &v
	}
	rows, err := tx.Query(ctx, loanSelect+`WHERE o.employee_id = $1 ORDER BY o.requested_at DESC, o.number DESC`, me)
	if err != nil {
		return out, err
	}
	out.loans, err = scanLoans(rows)
	return out, err
}

func (w borrower) openOf(k loanplan.Kind) bool {
	for i := range w.loans {
		if string(w.loans[i].loan.Kind) == string(k) && w.loans[i].open() {
			return true
		}
	}
	return false
}

func reasonOf(r api.LoanProductReason) *api.LoanProductReason { return &r }

// products says which products the company offers (IMP-164) and whether the caller can ask for
// each now.
func (w borrower) products(r loanplan.Rule) (api.LoanProduct, api.LoanProduct) {
	adv := api.LoanProduct{Limit: "0.00", Available: true, Offered: r.Offered(loanplan.Advance)}
	switch {
	case !adv.Offered:
		adv.Available, adv.Reason = false, reasonOf(api.LoanProductReasonOff)
	case w.net == nil:
		adv.Available, adv.Reason = false, reasonOf(api.LoanProductReasonNoPay)
	case w.openOf(loanplan.Advance):
		adv.Available, adv.Reason = false, reasonOf(api.LoanProductReasonOpen)
	}
	if w.net != nil {
		adv.Limit = r.AdvanceLimit(*w.net).String()
	}
	loan := api.LoanProduct{Limit: r.LoanLimit.String(), Available: true, Offered: r.Offered(loanplan.Loan)}
	switch {
	case !loan.Offered:
		loan.Available, loan.Reason = false, reasonOf(api.LoanProductReasonOff)
	case w.service < r.LoanMinServiceYears*12:
		loan.Available, loan.Reason = false, reasonOf(api.LoanProductReasonService)
	case w.openOf(loanplan.Loan):
		loan.Available, loan.Reason = false, reasonOf(api.LoanProductReasonOpen)
	}
	return adv, loan
}

func (h *Handlers) GetMyLoans(ctx context.Context, _ api.GetMyLoansRequestObject) (api.GetMyLoansResponseObject, error) {
	var out api.MyLoans
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		rule, today, err := loanContext(ctx, tx)
		if err != nil {
			return err
		}
		w, err := readBorrower(ctx, tx, b, today)
		if err != nil {
			return err
		}
		out = api.MyLoans{Rule: apiRule(rule), ServiceMonths: w.service, Loans: []api.Loan{}}
		if w.net != nil {
			out.NetPay = module.Ptr(w.net.String())
		}
		out.Advance, out.Loan = w.products(rule)
		for i := range w.loans {
			out.Loans = append(out.Loans, w.loans[i].finish())
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyLoans200JSONResponse{Body: out}, nil
}

// planOf checks a request's kind, amount and tenure against the rule.
func planOf(rule loanplan.Rule, kind api.LoanKind, principal string, months int) (loanplan.Plan, error) {
	p, err := paise(principal)
	if err != nil || p <= 0 {
		return loanplan.Plan{}, module.Invalid("/principal", "positive", "Enter an amount more than zero.")
	}
	plan, err := rule.Plan(loanplan.Kind(kind), p, months)
	switch {
	case errors.Is(err, loanplan.ErrOff):
		return plan, productOff(loanplan.Kind(kind))
	case errors.Is(err, loanplan.ErrTenure):
		lo, hi, _ := rule.Tenure(loanplan.Kind(kind))
		return plan, module.Invalid("/months", "range", fmt.Sprintf("Choose %d to %d months.", lo, hi))
	case errors.Is(err, loanplan.ErrLimit):
		return plan, module.Invalid("/principal", "limit", "Loans are limited to "+money(rule.LoanLimit)+".")
	case errors.Is(err, loanplan.ErrKind):
		return plan, module.Invalid("/kind", "enum", "Choose a salary advance or a personal loan.")
	}
	return plan, err
}

// money is an amount in Indian rupees for a message, like ₹3,00,000 (whole rupees shown as such).
func money(p statutory.Paise) string {
	r := int64(p) / 100
	s := fmt.Sprint(r)
	if len(s) > 3 {
		head, tail := s[:len(s)-3], s[len(s)-3:]
		var parts []string
		for len(head) > 2 {
			parts = append([]string{head[len(head)-2:]}, parts...)
			head = head[:len(head)-2]
		}
		if head != "" {
			parts = append([]string{head}, parts...)
		}
		s = strings.Join(parts, ",") + "," + tail
	}
	if p%100 != 0 {
		s += fmt.Sprintf(".%02d", int64(p)%100)
	}
	return "₹" + s
}

func (h *Handlers) QuoteMyLoan(ctx context.Context, req api.QuoteMyLoanRequestObject) (api.QuoteMyLoanResponseObject, error) {
	var out api.LoanQuote
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		rule, today, err := loanContext(ctx, tx)
		if err != nil {
			return err
		}
		w, err := readBorrower(ctx, tx, b, today)
		if err != nil {
			return err
		}
		plan, err := planOf(rule, req.Params.Kind, req.Params.Principal, req.Params.Months)
		if err != nil {
			return err
		}
		out = quote(req.Params.Kind, plan, w.net, today)
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.QuoteMyLoan200JSONResponse{Body: out}, nil
}

func quote(kind api.LoanKind, p loanplan.Plan, net *statutory.Paise, today time.Time) api.LoanQuote {
	start := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)
	q := api.LoanQuote{Kind: kind, Principal: p.Principal.String(), Months: p.Months, AnnualRateBp: int(p.RateBP),
		Instalment: p.Instalment.String(), Interest: p.Interest.String(), TotalRepayable: p.Total.String(),
		StartPeriod: month(start), EndPeriod: month(start.AddDate(0, p.Months-1, 0))}
	if net != nil && *net > 0 {
		share := new(big.Rat).SetFrac64(int64(p.Instalment)*100, int64(*net))
		v := int((share.Num().Int64()*2 + share.Denom().Int64()) / (share.Denom().Int64() * 2))
		q.SharePct = &v
	}
	return q
}

func (h *Handlers) RequestMyLoan(ctx context.Context, req api.RequestMyLoanRequestObject) (api.RequestMyLoanResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.Loan
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		rule, today, err := loanContext(ctx, tx)
		if err != nil {
			return err
		}
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// One request at a time per person, so that "one open of each kind" holds.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('employee-loan:' || $1::text, 0))`, me); err != nil {
			return err
		}
		w, err := readBorrower(ctx, tx, b, today)
		if err != nil {
			return err
		}
		plan, err := planOf(rule, in.Kind, in.Principal, in.Months)
		if err != nil {
			return err
		}
		purpose := strings.TrimSpace(in.Purpose)
		if n := len([]rune(purpose)); n < 3 || n > 300 {
			return module.Invalid("/purpose", "length", "Say what it is for, in 3 to 300 characters.")
		}
		switch loanplan.Kind(in.Kind) {
		case loanplan.Advance:
			if w.net == nil {
				return module.Conflict("not_eligible", "An advance needs a paid payslip first.")
			}
			if limit := rule.AdvanceLimit(*w.net); plan.Principal > limit {
				share := "one month's net pay"
				if rule.AdvanceNetPercent != 100 {
					share = fmt.Sprintf("%d%% of a month's net pay", rule.AdvanceNetPercent)
				}
				return module.Invalid("/principal", "limit", "Advances are limited to "+share+" ("+money(limit)+").")
			}
		case loanplan.Loan:
			if w.service < rule.LoanMinServiceYears*12 {
				return module.Conflict("not_eligible", fmt.Sprintf("A personal loan needs %d year(s) of service.", rule.LoanMinServiceYears))
			}
		}
		if w.openOf(loanplan.Kind(in.Kind)) {
			return module.Conflict("loan_open", "You already have one open. Close it before asking for another.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO employee_loans (tenant_id, employee_id, kind, principal, months, annual_rate_bp, instalment,
			total_repayable, purpose, rule_from) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
			b.TenantID, me, string(in.Kind), plan.Principal.String(), plan.Months, int(plan.RateBP), plan.Instalment.String(),
			plan.Total.String(), purpose, rule.EffectiveFrom).Scan(&id); err != nil {
			return err
		}
		x, err := readLoan(ctx, tx, id)
		if err != nil {
			return err
		}
		out = x.finish()
		return audit(ctx, tx, b, "loan.requested", "loan", id.String())
	})
	// The database refuses a product switched off since the rule was read (ACB13, 00077).
	if db.SQLState(err) == "ACB13" {
		err = productOff(loanplan.Kind(in.Kind))
	}
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RequestMyLoan201JSONResponse{Body: out, Headers: api.RequestMyLoan201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/me/loans")}}, nil
}

func readLoan(ctx context.Context, tx db.Tx, id openapi_types.UUID) (loanRow, error) {
	rows, err := tx.Query(ctx, loanSelect+`WHERE o.id = $1`, id)
	if err != nil {
		return loanRow{}, err
	}
	list, err := scanLoans(rows)
	if err != nil {
		return loanRow{}, err
	}
	if len(list) == 0 {
		return loanRow{}, module.NotFound()
	}
	return list[0], nil
}

func (h *Handlers) CancelMyLoan(ctx context.Context, req api.CancelMyLoanRequestObject) (api.CancelMyLoanResponseObject, error) {
	var out api.Loan
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		x, err := readLoan(ctx, tx, req.LoanId)
		if err != nil {
			return err
		}
		if x.employee.Id != me {
			return module.NotFound()
		}
		if x.stored != "pending" {
			return module.Conflict("not_pending", "Only a request payroll has not decided can be cancelled.")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_loans SET status = 'cancelled' WHERE id = $1`, req.LoanId); err != nil {
			return err
		}
		if x, err = readLoan(ctx, tx, req.LoanId); err != nil {
			return err
		}
		out = x.finish()
		return audit(ctx, tx, b, "loan.cancelled", "loan", req.LoanId.String())
	})
	if pr, ok, err := loanAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CancelMyLoan200JSONResponse{Body: out}, nil
}

// loanAnswer is answer, with the database's refusal of a decided loan (55000) as 409.
func loanAnswer(ctx context.Context, err error) (problem, bool, error) {
	if db.SQLState(err) == "55000" {
		err = module.Conflict("not_pending", "This loan has been decided since.")
	}
	return answer(ctx, err)
}

// ---- Payroll ----

func (h *Handlers) ListPayrollLoans(ctx context.Context, _ api.ListPayrollLoansRequestObject) (api.ListPayrollLoansResponseObject, error) {
	var out api.PayrollLoans
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = payrollLoans(ctx, tx); err != nil {
			return err
		}
		return audit(ctx, tx, b, "loan.list_viewed", "loan", "")
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollLoans200JSONResponse{Body: out}, nil
}

// payrollLoans is the payroll loan list as ListPayrollLoans returns it, its read check included;
// the loan recovery export reads it too (D-75).
func payrollLoans(ctx context.Context, tx db.Tx) (api.PayrollLoans, error) {
	out := api.PayrollLoans{Requests: []api.PayrollLoan{}, Active: []api.PayrollLoan{}}
	if err := needDeclarationRead(ctx, tx); err != nil {
		return out, err
	}
	rows, err := tx.Query(ctx, loanSelect+`WHERE o.status IN ('pending', 'approved') ORDER BY o.requested_at, o.number`)
	if err != nil {
		return out, err
	}
	list, err := scanLoans(rows)
	if err != nil {
		return out, err
	}
	var outstanding statutory.Paise
	for i := range list {
		l := list[i].finish()
		switch l.Status {
		case api.LoanStatusPending:
			out.Requests = append(out.Requests, api.PayrollLoan{Employee: list[i].employee, Loan: l})
		case api.LoanStatusActive:
			out.Active = append(out.Active, api.PayrollLoan{Employee: list[i].employee, Loan: l})
			outstanding += list[i].plan.Total - list[i].recovered
		}
	}
	out.Counts.Pending, out.Counts.Active = len(out.Requests), len(out.Active)
	out.Outstanding = outstanding.String()
	var period *time.Time
	var recovered string
	err = tx.QueryRow(ctx, `SELECT p.period, coalesce(sum(x.amount), 0)::text FROM payroll_runs p
		LEFT JOIN payroll_run_loan_recoveries x ON x.tenant_id = p.tenant_id AND x.run_id = p.id
		WHERE p.kind = 'regular' AND p.status IN ('approved', 'disbursed')
		GROUP BY p.id, p.period ORDER BY p.period DESC LIMIT 1`).Scan(&period, &recovered)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		out.RecoveredLast.Recovered = "0.00"
	case err != nil:
		return out, err
	default:
		out.RecoveredLast.Period = module.Ptr(month(*period))
		out.RecoveredLast.Recovered = recovered
	}
	return out, nil
}

// decide changes someone else's loan: payroll (salary managers) only, never their own.
func (h *Handlers) decide(ctx context.Context, id openapi_types.UUID, act func(ctx context.Context, tx db.Tx, b db.Binding, x loanRow) (string, error)) (api.PayrollLoan, error) {
	var out api.PayrollLoan
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		x, err := readLoan(ctx, tx, id)
		if err != nil {
			return err
		}
		var self bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, x.employee.Id).Scan(&self); err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Forbidden())
		}
		action, err := act(ctx, tx, b, x)
		if err != nil {
			return err
		}
		if action == "loan.approved" || action == "loan.rejected" {
			if err := module.Notify(ctx, tx, module.Notice{Type: action, Employees: []string{x.employee.Id.String()}, Email: true}); err != nil {
				return err
			}
		}
		if x, err = readLoan(ctx, tx, id); err != nil {
			return err
		}
		out = api.PayrollLoan{Employee: x.employee, Loan: x.finish()}
		return audit(ctx, tx, b, action, "loan", id.String())
	})
	return out, err
}

func reasonText(r string) (string, error) {
	r = strings.TrimSpace(r)
	if n := len([]rune(r)); n < 3 || n > 300 {
		return r, module.Invalid("/reason", "length", "Give a reason, in 3 to 300 characters.")
	}
	return r, nil
}

func (h *Handlers) ApprovePayrollLoan(ctx context.Context, req api.ApprovePayrollLoanRequestObject) (api.ApprovePayrollLoanResponseObject, error) {
	out, err := h.decide(ctx, req.LoanId, func(ctx context.Context, tx db.Tx, _ db.Binding, x loanRow) (string, error) {
		if x.stored != "pending" {
			return "", module.Conflict("not_pending", "This request has already been decided.")
		}
		_, err := tx.Exec(ctx, `UPDATE employee_loans SET status = 'approved' WHERE id = $1`, req.LoanId)
		return "loan.approved", err
	})
	if pr, ok, err := loanAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ApprovePayrollLoan200JSONResponse{Body: out}, nil
}

func (h *Handlers) RejectPayrollLoan(ctx context.Context, req api.RejectPayrollLoanRequestObject) (api.RejectPayrollLoanResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	out, err := h.decide(ctx, req.LoanId, func(ctx context.Context, tx db.Tx, _ db.Binding, x loanRow) (string, error) {
		reason, err := reasonText(req.Body.Reason)
		if err != nil {
			return "", err
		}
		if x.stored != "pending" {
			return "", module.Conflict("not_pending", "This request has already been decided.")
		}
		_, err = tx.Exec(ctx, `UPDATE employee_loans SET status = 'rejected', decision_reason = $2 WHERE id = $1`, req.LoanId, reason)
		return "loan.rejected", err
	})
	if pr, ok, err := loanAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RejectPayrollLoan200JSONResponse{Body: out}, nil
}

func (h *Handlers) SettlePayrollLoan(ctx context.Context, req api.SettlePayrollLoanRequestObject) (api.SettlePayrollLoanResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	out, err := h.decide(ctx, req.LoanId, func(ctx context.Context, tx db.Tx, _ db.Binding, x loanRow) (string, error) {
		reason, err := reasonText(req.Body.Reason)
		if err != nil {
			return "", err
		}
		if x.finish().Status != api.LoanStatusActive {
			return "", module.Conflict("not_active", "Only a loan being recovered can be settled early.")
		}
		if x.loan.SettleReason != nil {
			return "", module.Conflict("settling", "This loan is already marked to be settled in the next run.")
		}
		_, err = tx.Exec(ctx, `UPDATE employee_loans SET settle_reason = $2 WHERE id = $1`, req.LoanId, reason)
		return "loan.settlement_set", err
	})
	if pr, ok, err := loanAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SettlePayrollLoan200JSONResponse{Body: out}, nil
}

// SetLoanPerquisiteTerms records a loan's perquisite terms (Z-25d; owner decision D-17 (7)): whether
// it is for the medical treatment of a specified disease, and what insurance reimbursed of it.
func (h *Handlers) SetLoanPerquisiteTerms(ctx context.Context, req api.SetLoanPerquisiteTermsRequestObject) (api.SetLoanPerquisiteTermsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	out, err := h.decide(ctx, req.LoanId, func(ctx context.Context, tx db.Tx, b db.Binding, x loanRow) (string, error) {
		reason, err := reasonText(req.Body.Reason)
		if err != nil {
			return "", err
		}
		insured, err := paise(req.Body.InsuranceReimbursed)
		if err != nil || insured < 0 {
			return "", module.Invalid("/insuranceReimbursed", "format", "Enter rupees, like 40000.00.")
		}
		if insured > 0 && !req.Body.Medical {
			return "", module.Invalid("/insuranceReimbursed", "not_medical", "Insurance is recorded only on a loan for medical treatment.")
		}
		if insured > x.plan.Principal {
			return "", module.Invalid("/insuranceReimbursed", "above_principal", "Insurance reimbursed cannot be more than the loan.")
		}
		if x.stored != "pending" && x.stored != "approved" {
			return "", module.Conflict("not_open", "A rejected or cancelled request has no perquisite.")
		}
		_, err = tx.Exec(ctx, `INSERT INTO loan_perquisite_terms (tenant_id, loan_id, medical, insurance_reimbursed, reason, set_by)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (tenant_id, loan_id) DO UPDATE SET medical = EXCLUDED.medical, insurance_reimbursed = EXCLUDED.insurance_reimbursed,
			  reason = EXCLUDED.reason, set_by = EXCLUDED.set_by`,
			b.TenantID, req.LoanId, req.Body.Medical, insured.String(), reason, b.UserID)
		return "loan.perquisite_terms_set", err
	})
	if pr, ok, err := loanAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SetLoanPerquisiteTerms200JSONResponse{Body: out}, nil
}

// ---- Runs ----

// addLoans gives each person the approved loans due in the month: from the month of approval,
// what is left after recoveries in every other approved or paid run, the instalment or, when
// settling, the principal still owed. Counting later months approved first too is deliberate:
// the balance is what matters, and settling then waives the interest their recoveries did not
// cover (Codex review, IMP-108). In loan-number order.
//
// Z-25c (owner decision D-17 (7)): with each person's perquisite on their loans for the month, from
// the principal each owes at the month's start under the company's loan perquisite rule for the
// month (none before the rule's first version). Advances count with loans: each is a loan.
func addLoans(ctx context.Context, tx db.Tx, run openapi_types.UUID, period time.Time, people map[string]*payrun.Employee, rules *statutory.Rules) error {
	rows, err := tx.Query(ctx, `SELECT o.id, o.employee_id, o.kind, o.principal::text, o.months, o.annual_rate_bp, o.instalment::text,
		o.total_repayable::text, o.settle_reason IS NOT NULL,
		coalesce((SELECT sum(x.amount) FROM payroll_run_loan_recoveries x JOIN payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
		   WHERE x.tenant_id = o.tenant_id AND x.loan_id = o.id AND x.run_id <> $1 AND p.status IN ('approved', 'disbursed')), 0)::text,
		coalesce(t.medical, false), coalesce(t.insurance_reimbursed, 0)::text
		FROM employee_loans o LEFT JOIN loan_perquisite_terms t ON t.tenant_id = o.tenant_id AND t.loan_id = o.id
		WHERE o.status = 'approved' AND o.start_period <= $2 ORDER BY o.number`, run, period)
	if err != nil {
		return err
	}
	defer rows.Close()
	balances := map[*payrun.Employee][]loanplan.Balance{}
	for rows.Next() {
		var id, emp openapi_types.UUID
		var kind, principal, instalment, total, recovered, insured string
		var months, rate int
		var settle, medical bool
		if err := rows.Scan(&id, &emp, &kind, &principal, &months, &rate, &instalment, &total, &settle, &recovered, &medical, &insured); err != nil {
			return err
		}
		e := people[emp.String()]
		if e == nil {
			continue
		}
		p := loanplan.Plan{Months: months, RateBP: statutory.BP(rate)}
		var errs [4]error
		p.Principal, errs[0] = paise(principal)
		p.Instalment, errs[1] = paise(instalment)
		p.Total, errs[2] = paise(total)
		done, err3 := paise(recovered)
		errs[3] = err3
		cover, err4 := paise(insured)
		if err := errors.Join(append(errs[:], err4)...); err != nil {
			return err
		}
		if due := loanplan.Due(p, done, settle); due > 0 {
			e.Loans = append(e.Loans, payrun.LoanDue{ID: id.String(), Kind: kind, Due: due})
		}
		if owed := loanplan.Opening(p, done); owed > 0 {
			balances[e] = append(balances[e], loanplan.Balance{Principal: owed, RateBP: p.RateBP, Medical: medical, Insured: cover})
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rule, err := rules.LoanPerquisite(period)
	if errors.Is(err, statutory.ErrNoRule) {
		return nil
	}
	if err != nil {
		return err
	}
	for e, list := range balances {
		e.LoanPerquisite = loanplan.Perquisite(rule, list)
	}
	return nil
}
