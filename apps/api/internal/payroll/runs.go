package payroll

// Monthly payroll runs (PAY-005, WF-19; IMP-079) on provisional rules. Payroll opens a month,
// records its inputs (never their own), computes every employee's line with package payrun,
// and someone other than whoever computed it approves, which locks the month (migration
// 00030 enforces the lifecycle). Marking the run paid releases payslips to employees. Salary
// amounts are never logged; reading the lines is audited.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	codeRunsView    = "payroll.runs.view"
	codeRunsManage  = "payroll.runs.manage"
	codeRunsApprove = "payroll.runs.approve"
)

func needRunRead(ctx context.Context, tx db.Tx) error {
	return needAll(ctx, tx, codeRunsView, codeRunsManage, codeRunsApprove)
}

// runAnswer is answer, with the database's lifecycle refusal (55000, a race the handlers'
// own checks did not see) as 409.
func runAnswer(ctx context.Context, err error) (problem, bool, error) {
	if db.SQLState(err) == "55000" {
		err = module.Conflict("run_locked", "This payroll run is locked: it has been approved.")
	}
	return answer(ctx, err)
}

func errLocked() error {
	return module.Conflict("run_locked", "This payroll run is locked: it has been approved.")
}

const personName = `concat_ws(' ', coalesce(nullif(e.preferred_name, ''), e.first_name), e.last_name)`

// ---- Reading ----

const runSelect = `SELECT r.id, r.reference, to_char(r.period, 'YYYY-MM'), r.pay_date, r.status, r.kind, r.label,
	r.computed_at, cu.display_name, coalesce(r.computed_by = app.current_user_id(), false),
	r.approved_at, au.display_name, r.disbursed_at, du.display_name,
	coalesce(t.employees, 0), coalesce(t.gross, 0.00)::text, coalesce(t.deductions, 0.00)::text,
	coalesce(t.net, 0.00)::text, coalesce(t.employer, 0.00)::text, coalesce(t.held, 0), coalesce(t.held_net, 0.00)::text,
	coalesce(t.released, 0), coalesce(t.released_net, 0.00)::text,
	un.id, un.reason, un.requester, un.requested_at, coalesce(un.mine, false)
	FROM payroll_runs r
	LEFT JOIN users cu ON cu.tenant_id = r.tenant_id AND cu.id = r.computed_by
	LEFT JOIN users au ON au.tenant_id = r.tenant_id AND au.id = r.approved_by
	LEFT JOIN users du ON du.tenant_id = r.tenant_id AND du.id = r.disbursed_by
	LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE l.error IS DISTINCT FROM 'no_salary')::int AS employees,
	    sum(l.gross) AS gross, sum(l.deductions) AS deductions, sum(l.net) AS net,
	    sum(l.pf_employer_epf + l.pf_eps + l.pf_edli + l.pf_admin + l.esi_employer + l.lwf_employer) AS employer,
	    count(*) FILTER (WHERE l.held)::int AS held, sum(l.net) FILTER (WHERE l.held) AS held_net,
	    count(x.employee_id)::int AS released, sum(l.net) FILTER (WHERE x.employee_id IS NOT NULL) AS released_net
	  FROM payroll_run_lines l
	  LEFT JOIN payroll_hold_releases x ON x.tenant_id = l.tenant_id AND x.run_id = l.run_id AND x.employee_id = l.employee_id
	  WHERE l.tenant_id = r.tenant_id AND l.run_id = r.id) t ON true
	LEFT JOIN LATERAL (SELECT u.id, u.reason, uu.display_name AS requester, u.requested_at,
	    u.requested_by = app.current_user_id() AS mine
	  FROM payroll_run_unlocks u JOIN users uu ON uu.tenant_id = u.tenant_id AND uu.id = u.requested_by
	  WHERE u.tenant_id = r.tenant_id AND u.run_id = r.id AND u.status = 'pending') un ON true`

func scanRun(row pgx.Row) (api.PayrollRun, error) {
	var r api.PayrollRun
	var pay time.Time
	var status, kind string
	var unlockID *openapi_types.UUID
	var reason, requester *string
	var requestedAt *time.Time
	var mine bool
	err := row.Scan(&r.Id, &r.Reference, &r.Period, &pay, &status, &kind, &r.Label, &r.ComputedAt, &r.ComputedBy, &r.YouComputed,
		&r.ApprovedAt, &r.ApprovedBy, &r.DisbursedAt, &r.DisbursedBy,
		&r.Totals.Employees, &r.Totals.Gross, &r.Totals.Deductions, &r.Totals.Net, &r.Totals.EmployerContributions,
		&r.Totals.Held, &r.Totals.HeldNet, &r.Totals.Released, &r.Totals.ReleasedNet,
		&unlockID, &reason, &requester, &requestedAt, &mine)
	if err == nil && unlockID != nil && reason != nil && requester != nil && requestedAt != nil {
		r.Unlock = &api.PayrollRunUnlock{Id: *unlockID, Reason: *reason, RequestedBy: *requester, RequestedAt: *requestedAt, YouRequested: mine}
	}
	r.PayDate = openapi_types.Date{Time: pay}
	r.Status = api.PayrollRunStatus(status)
	r.Kind = api.PayrollRunKind(kind)
	return r, err
}

func readRun(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.PayrollRun, error) {
	r, err := scanRun(tx.QueryRow(ctx, runSelect+` WHERE r.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return r, module.NotFound()
	}
	return r, err
}

// detail adds the review: problems blocking approval, counts and statutory dues.
func detail(ctx context.Context, tx db.Tx, r api.PayrollRun) (api.PayrollRunDetail, error) {
	d := api.PayrollRunDetail{
		Id: r.Id, Reference: r.Reference, Kind: r.Kind, Label: r.Label, Period: r.Period, PayDate: r.PayDate, Status: r.Status,
		ComputedAt: r.ComputedAt, ComputedBy: r.ComputedBy, YouComputed: r.YouComputed,
		ApprovedAt: r.ApprovedAt, ApprovedBy: r.ApprovedBy, DisbursedAt: r.DisbursedAt, DisbursedBy: r.DisbursedBy,
		Totals: r.Totals, Unlock: r.Unlock, Problems: []api.RunProblem{}, Statutory: []api.StatutoryDue{},
		InputsChanged: []api.PayrollInputCategory{}, AfterCutoff: []api.RunAfterCutoff{},
	}
	// UX-D-023 (D-80 (11); 00277): an approved or paid monthly run's month is locked for attendance
	// corrections from its approval, unless HR has unlocked it.
	if r.Kind == api.PayrollRunKindRegular && r.ApprovedAt != nil && (r.Status == api.PayrollRunStatusApproved || r.Status == api.PayrollRunStatusDisbursed) {
		lock := api.AttendanceLock{LockedAt: *r.ApprovedAt}
		var u api.AttendanceUnlock
		err := tx.QueryRow(ctx, `SELECT u.reason, x.display_name, u.unlocked_at FROM attendance_unlocks u
			LEFT JOIN users x ON x.tenant_id = u.tenant_id AND x.id = u.unlocked_by
			WHERE u.period = to_date($1, 'YYYY-MM') AND u.relocked_at IS NULL`, r.Period).Scan(&u.Reason, &u.UnlockedBy, &u.UnlockedAt)
		switch {
		case err == nil:
			lock.Unlock = &u
		case !errors.Is(err, pgx.ErrNoRows):
			return d, err
		}
		d.AttendanceLock = &lock
	}
	// Inputs recorded after the month's cutoff (IMP-162): flagged here, not moved.
	cutoff, late, err := afterCutoff(ctx, tx, r.Id)
	if err != nil {
		return d, err
	}
	d.InputCutoff, d.AfterCutoff = cutoff, late
	changed, err := inputsChangedSince(ctx, tx, r.Id)
	if err != nil {
		return d, err
	}
	for _, c := range changed {
		d.InputsChanged = append(d.InputsChanged, api.PayrollInputCategory(c))
	}
	rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+`, l.error FROM payroll_run_lines l
		JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
		WHERE l.run_id = $1 AND l.error IN ('no_bank', 'negative_net') ORDER BY e.employee_code`, r.Id)
	if err != nil {
		return d, err
	}
	for rows.Next() {
		var p api.RunProblem
		var problem string
		if err := rows.Scan(&p.Employee.Id, &p.Employee.Code, &p.Employee.Name, &problem); err != nil {
			rows.Close()
			return d, err
		}
		p.Problem = api.RunProblemProblem(problem)
		d.Problems = append(d.Problems, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return d, err
	}
	var s [12]int64
	var t [8]string
	var branches int
	if err := tx.QueryRow(ctx, `SELECT
		count(*) FILTER (WHERE 'lop' = ANY (flags)), count(*) FILTER (WHERE 'joiner' = ANY (flags)),
		count(*) FILTER (WHERE 'leaver' = ANY (flags)), count(*) FILTER (WHERE held),
		count(*) FILTER (WHERE error = 'no_salary'),
		(SELECT count(*) FROM payroll_run_variable v WHERE v.run_id = $1),
		count(*) FILTER (WHERE pf_employee > 0 OR pf_eps > 0 OR pf_employer_epf > 0),
		count(*) FILTER (WHERE esi_employee > 0 OR esi_employer > 0),
		count(*) FILTER (WHERE pt > 0), count(*) FILTER (WHERE lwf_employee > 0 OR lwf_employer > 0),
		count(*) FILTER (WHERE tds > 0), count(*) FILTER (WHERE 'no_pan' = ANY (flags) AND error IS DISTINCT FROM 'no_salary'),
		coalesce(sum(pf_employee), 0.00)::text, coalesce(sum(pf_employer_epf + pf_eps + pf_edli + pf_admin), 0.00)::text,
		coalesce(sum(esi_employee), 0.00)::text, coalesce(sum(esi_employer), 0.00)::text,
		coalesce(sum(pt), 0.00)::text, coalesce(sum(lwf_employee), 0.00)::text, coalesce(sum(lwf_employer), 0.00)::text,
		coalesce(sum(tds), 0.00)::text,
		-- The different branches on the run's lines, each person placed as readLines places them
		-- (at most one position a line, so the other figures count the same lines as before).
		count(DISTINCT pb.branch_id)
		FROM payroll_run_lines
		LEFT JOIN LATERAL (SELECT p.branch_id FROM employee_positions p JOIN branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id
		       WHERE p.tenant_id = payroll_run_lines.tenant_id AND p.employee_id = payroll_run_lines.employee_id
		         AND p.effective_from <= (to_date($2, 'YYYY-MM') + interval '1 month - 1 day')::date
		       ORDER BY p.effective_from DESC LIMIT 1) pb ON true
		WHERE run_id = $1`, r.Id, r.Period).Scan(&s[0], &s[1], &s[2], &s[3], &s[4], &s[5], &s[6], &s[7], &s[8], &s[9], &s[10], &s[11],
		&t[0], &t[1], &t[2], &t[3], &t[4], &t[5], &t[6], &t[7], &branches); err != nil {
		return d, err
	}
	d.Counts.Branches = &branches
	d.Counts.Lop, d.Counts.Joiners, d.Counts.Leavers, d.Counts.Held = int(s[0]), int(s[1]), int(s[2]), int(s[3])
	d.Counts.NoSalary, d.Counts.Variable, d.Counts.NoPan = int(s[4]), int(s[5]), int(s[11])

	period, err := time.Parse("2006-01", r.Period)
	if err != nil {
		return d, err
	}
	next := period.AddDate(0, 1, 0)
	day := func(n int) *openapi_types.Date {
		return &openapi_types.Date{Time: time.Date(next.Year(), next.Month(), n, 0, 0, 0, 0, time.UTC)}
	}
	// Provisional deposit dates (PAYROLL_STATUTORY_SOURCES.md): EPF and ESI by the 15th of the
	// next month; TDS by the 7th, or 30 April for March. PT and LWF depend on the state.
	tdsDue := day(7)
	if period.Month() == time.March {
		tdsDue = day(30)
	}
	add := func(code string, n int64, employee, employer string, due *openapi_types.Date) error {
		if n == 0 {
			return nil
		}
		a, err := ParseDecimal(employee)
		if err != nil {
			return err
		}
		b, err := ParseDecimal(employer)
		if err != nil {
			return err
		}
		d.Statutory = append(d.Statutory, api.StatutoryDue{Code: api.StatutoryDueCode(code), Employees: int(n),
			EmployeeShare: employee, EmployerShare: employer, Total: decimal(a + b), DueBy: due})
		return nil
	}
	for _, x := range []struct {
		code               string
		n                  int64
		employee, employer string
		due                *openapi_types.Date
	}{
		{"EPF", s[6], t[0], t[1], day(15)}, {"ESI", s[7], t[2], t[3], day(15)}, {"PT", s[8], t[4], "0.00", nil},
		{"LWF", s[9], t[5], t[6], nil}, {"TDS", s[10], t[7], "0.00", tdsDue},
	} {
		if err := add(x.code, x.n, x.employee, x.employer, x.due); err != nil {
			return d, err
		}
	}
	return d, nil
}

func (h *Handlers) ListPayrollRuns(ctx context.Context, _ api.ListPayrollRunsRequestObject) (api.ListPayrollRunsResponseObject, error) {
	out := api.PayrollRunList{Data: []api.PayrollRun{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, runSelect+` WHERE r.kind <> 'settlement' ORDER BY r.period DESC`) // settlements: ListSettlements
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			r, err := scanRun(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, r)
		}
		return rows.Err()
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollRuns200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetPayrollRun(ctx context.Context, req api.GetPayrollRunRequestObject) (api.GetPayrollRunResponseObject, error) {
	var out api.PayrollRunDetail
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		r, err := readRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		out, err = detail(ctx, tx, r)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollRun200JSONResponse{Body: out}, nil
}

// ---- Lines ----

type lineRow struct {
	line     api.PayrollRunLine
	taxable  string
	project  string
	perq     string // the loans' perquisite (Z-25c)
	employer [6]string
	// pf is the line's PF wages (IMP-187): EPF, EPS and EDLI wages (the EPS and EDLI wages of a line
	// computed before IMP-191 as the ECR reads them), the government EPS base (null before IMP-187) and
	// a split month's parts as stored.
	pf      [3]string
	pfGovt  *string
	pfParts *string
}

func readLines(ctx context.Context, tx db.Tx, run openapi_types.UUID, only *openapi_types.UUID) ([]lineRow, error) {
	rows, err := tx.Query(ctx, `SELECT l.id, e.id, e.employee_code, `+personName+`, br.name,
		l.period_days, l.paid_days::text, l.lop_days::text, l.gross::text, l.pf_employee::text, l.esi_employee::text,
		l.pt::text, l.lwf_employee::text, l.tds::text,
		(l.deductions - l.pf_employee - l.esi_employee - l.pt - l.lwf_employee - l.tds)::text,
		l.deductions::text, l.net::text, l.held, l.flags, l.error, l.taxable::text, l.projected_taxable::text, l.loan_perquisite::text,
		l.pf_employer_epf::text, l.pf_eps::text, l.pf_edli::text, l.pf_admin::text, l.esi_employer::text, l.lwf_employer::text,
		l.pf_wages::text, coalesce(l.pf_eps_wages, CASE WHEN l.pf_eps > 0 THEN l.pf_wages ELSE 0 END)::text,
		coalesce(l.pf_edli_wages, l.pf_wages)::text, l.pf_eps_govt_wages::text, l.pf_ceiling_parts::text
		FROM payroll_run_lines l
		JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
		JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		LEFT JOIN LATERAL (SELECT b.name FROM employee_positions p JOIN branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id
		    WHERE p.tenant_id = l.tenant_id AND p.employee_id = l.employee_id
		      AND p.effective_from <= (r.period + interval '1 month - 1 day')::date
		    ORDER BY p.effective_from DESC LIMIT 1) br ON true
		WHERE l.run_id = $1 AND ($2::uuid IS NULL OR l.id = $2)
		ORDER BY br.name NULLS LAST, e.employee_code`, run, only)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []lineRow{}
	for rows.Next() {
		var x lineRow
		l := &x.line
		var paid, lop string
		var flags []string
		var problem *string
		if err := rows.Scan(&l.Id, &l.Employee.Id, &l.Employee.Code, &l.Employee.Name, &l.Branch,
			&l.PeriodDays, &paid, &lop, &l.Gross, &l.Epf, &l.Esi, &l.Pt, &l.Lwf, &l.Tds, &l.OtherDeductions,
			&l.Deductions, &l.Net, &l.Held, &flags, &problem, &x.taxable, &x.project, &x.perq,
			&x.employer[0], &x.employer[1], &x.employer[2], &x.employer[3], &x.employer[4], &x.employer[5],
			&x.pf[0], &x.pf[1], &x.pf[2], &x.pfGovt, &x.pfParts); err != nil {
			return nil, err
		}
		p, err := strconv.ParseFloat(paid, 32)
		if err != nil {
			return nil, err
		}
		o, err := strconv.ParseFloat(lop, 32)
		if err != nil {
			return nil, err
		}
		l.PaidDays, l.LopDays = float32(p), float32(o)
		l.Flags = make([]api.PayrollRunLineFlags, 0, len(flags))
		for _, f := range flags {
			l.Flags = append(l.Flags, api.PayrollRunLineFlags(f))
		}
		if problem != nil {
			l.Problem = module.Ptr(api.PayrollRunLineProblem(*problem))
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func (h *Handlers) ListPayrollRunLines(ctx context.Context, req api.ListPayrollRunLinesRequestObject) (api.ListPayrollRunLinesResponseObject, error) {
	out := api.PayrollRunLineList{Data: []api.PayrollRunLine{}}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		if _, err := readRun(ctx, tx, req.RunId); err != nil {
			return err
		}
		lines, err := readLines(ctx, tx, req.RunId, nil)
		if err != nil {
			return err
		}
		for _, l := range lines {
			out.Data = append(out.Data, l.line)
		}
		// D-80 (4): everyone's pay in the run, a sensitive view of others' payslips.
		return db.RecordSensitiveRead(ctx, tx, b, "payroll_run.viewed", "payroll_run", req.RunId.String(), httpx.RequestIDFrom(ctx), "payslip", "", nil)
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollRunLines200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetPayrollRunLine(ctx context.Context, req api.GetPayrollRunLineRequestObject) (api.GetPayrollRunLineResponseObject, error) {
	var out api.PayrollRunLineDetail
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		lines, err := readLines(ctx, tx, req.RunId, &req.LineId)
		if err != nil {
			return err
		}
		if len(lines) == 0 {
			return module.NotFound()
		}
		x := lines[0]
		l := x.line
		out = api.PayrollRunLineDetail{Id: l.Id, Employee: l.Employee, Branch: l.Branch, PeriodDays: l.PeriodDays,
			PaidDays: l.PaidDays, LopDays: l.LopDays, Gross: l.Gross, Epf: l.Epf, Esi: l.Esi, Pt: l.Pt, Lwf: l.Lwf, Tds: l.Tds,
			OtherDeductions: l.OtherDeductions, Deductions: l.Deductions, Net: l.Net, Held: l.Held,
			Taxable: x.taxable, ProjectedTaxable: x.project, LoanPerquisite: x.perq, Items: []api.PayslipItem{},
			Flags: make([]api.PayrollRunLineDetailFlags, 0, len(l.Flags))}
		for _, f := range l.Flags {
			out.Flags = append(out.Flags, api.PayrollRunLineDetailFlags(f))
		}
		if l.Problem != nil {
			out.Problem = module.Ptr(api.PayrollRunLineDetailProblem(*l.Problem))
		}
		out.Employer.Epf, out.Employer.Eps, out.Employer.Edli = x.employer[0], x.employer[1], x.employer[2]
		out.Employer.PfAdmin, out.Employer.Esi, out.Employer.Lwf = x.employer[3], x.employer[4], x.employer[5]
		if out.PfWages, err = pfWagesOf(x); err != nil {
			return err
		}
		if out.Items, err = readItems(ctx, tx, l.Id); err != nil {
			return err
		}
		parts, err := readParts(ctx, tx, l.Id)
		if err != nil {
			return err
		}
		out.SalaryParts = &parts
		// D-80 (4): one person's pay line (their payslip), a sensitive view unless it is the reader's own.
		return db.RecordSensitiveRead(ctx, tx, b, "payroll_run.viewed", "payroll_run", req.RunId.String(), httpx.RequestIDFrom(ctx),
			"payslip", l.Employee.Id.String(), map[string]string{"employee": l.Employee.Id.String()})
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollRunLine200JSONResponse{Body: out}, nil
}

func readItems(ctx context.Context, tx db.Tx, line openapi_types.UUID) ([]api.PayslipItem, error) {
	rows, err := tx.Query(ctx, `SELECT component_id, code, name, kind, amount::text FROM payroll_run_line_items
		WHERE line_id = $1 ORDER BY position`, line)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.PayslipItem{}
	for rows.Next() {
		var i api.PayslipItem
		var kind string
		if err := rows.Scan(&i.ComponentId, &i.Code, &i.Name, &kind, &i.Value); err != nil {
			return nil, err
		}
		i.Kind = api.PayslipItemKind(kind)
		out = append(out, i)
	}
	return out, rows.Err()
}

// ---- Inputs ----

func readInputs(ctx context.Context, tx db.Tx, run openapi_types.UUID) (api.PayrollRunInputs, error) {
	out := api.PayrollRunInputs{Variable: []api.VariablePay{}, LossOfPay: []api.LossOfPay{}, Holds: []api.SalaryHold{}, Arrears: []api.RunArrears{}}
	rows, err := tx.Query(ctx, `SELECT v.id, e.id, e.employee_code, `+personName+`, c.id, c.code, c.name, c.kind,
		v.amount::text, v.note, v.created_at FROM payroll_run_variable v
		JOIN employees e ON e.tenant_id = v.tenant_id AND e.id = v.employee_id
		JOIN salary_components c ON c.tenant_id = v.tenant_id AND c.id = v.component_id
		WHERE v.run_id = $1 ORDER BY v.created_at, v.id`, run)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var v api.VariablePay
		var kind string
		if err := rows.Scan(&v.Id, &v.Employee.Id, &v.Employee.Code, &v.Employee.Name, &v.Component.Id, &v.Component.Code,
			&v.Component.Name, &kind, &v.Value, &v.Note, &v.CreatedAt); err != nil {
			rows.Close()
			return out, err
		}
		v.Component.Kind = api.VariablePayComponentKind(kind)
		out.Variable = append(out.Variable, v)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	rows, err = tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+`, x.days::text FROM payroll_run_lop x
		JOIN employees e ON e.tenant_id = x.tenant_id AND e.id = x.employee_id WHERE x.run_id = $1 ORDER BY e.employee_code`, run)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var l api.LossOfPay
		var days string
		if err := rows.Scan(&l.Employee.Id, &l.Employee.Code, &l.Employee.Name, &days); err != nil {
			rows.Close()
			return out, err
		}
		f, err := strconv.ParseFloat(days, 32)
		if err != nil {
			rows.Close()
			return out, err
		}
		l.Days, l.Leave = float32(f), []api.LossOfPayLeave{}
		out.LossOfPay = append(out.LossOfPay, l)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	rows, err = tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+`, x.reason, x.created_at,
		r.reason, u.display_name, r.released_at FROM payroll_run_holds x
		JOIN employees e ON e.tenant_id = x.tenant_id AND e.id = x.employee_id
		LEFT JOIN payroll_hold_releases r ON r.tenant_id = x.tenant_id AND r.run_id = x.run_id AND r.employee_id = x.employee_id
		LEFT JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.released_by
		WHERE x.run_id = $1 ORDER BY e.employee_code`, run)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var s api.SalaryHold
		var why, by *string
		var at *time.Time
		if err := rows.Scan(&s.Employee.Id, &s.Employee.Code, &s.Employee.Name, &s.Reason, &s.CreatedAt, &why, &by, &at); err != nil {
			return out, err
		}
		if why != nil && by != nil && at != nil {
			s.Release = &api.SalaryHoldRelease{Reason: *why, ReleasedBy: *by, ReleasedAt: *at}
		}
		out.Holds = append(out.Holds, s)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	rows.Close()
	// Unpaid leave in a monthly run's month, as it stands now (IMP-095).
	var period time.Time
	var kind string
	if err := tx.QueryRow(ctx, `SELECT period, kind FROM payroll_runs WHERE id = $1`, run).Scan(&period, &kind); err != nil {
		return out, err
	}
	if kind == "regular" {
		if err := addLeaveToInputs(ctx, tx, period, &out); err != nil {
			return out, err
		}
	}
	out.Arrears, err = readArrears(ctx, tx, run)
	return out, err
}

func (h *Handlers) GetPayrollRunInputs(ctx context.Context, req api.GetPayrollRunInputsRequestObject) (api.GetPayrollRunInputsResponseObject, error) {
	var out api.PayrollRunInputs
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		if _, err := readRun(ctx, tx, req.RunId); err != nil {
			return err
		}
		var err error
		out, err = readInputs(ctx, tx, req.RunId)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollRunInputs200JSONResponse{Body: out}, nil
}

// openRun locks the run for a change and returns its month and status.
func openRun(ctx context.Context, tx db.Tx, id openapi_types.UUID) (time.Time, string, error) {
	var period time.Time
	var status string
	err := tx.QueryRow(ctx, `SELECT period, status FROM payroll_runs WHERE id = $1 FOR UPDATE`, id).Scan(&period, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return period, status, module.NotFound()
	}
	return period, status, err
}

// editableRun locks a run whose inputs are about to change: payroll.runs.manage, and open.
func editableRun(ctx context.Context, tx db.Tx, id openapi_types.UUID) (time.Time, error) {
	if err := needAll(ctx, tx, codeRunsManage); err != nil {
		return time.Time{}, err
	}
	period, status, err := openRun(ctx, tx, id)
	if err != nil {
		return period, err
	}
	if status != "draft" && status != "computed" {
		return period, errLocked()
	}
	return period, nil
}

func lastOfMonth(period time.Time) time.Time { return period.AddDate(0, 1, -1) }

// notSettlement refuses a settlement run where only a monthly or off-cycle run belongs: its
// inputs are entered on the settlement, and it is computed and approved there (IMP-125).
func notSettlement(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	kind, err := runKind(ctx, tx, id)
	if err != nil {
		return err
	}
	if kind == string(api.PayrollRunKindSettlement) {
		return module.Conflict("settlement_run", "This is a full-and-final settlement: work on it from the settlement.")
	}
	return nil
}

// runKind is regular or off_cycle (IMP-092).
func runKind(ctx context.Context, tx db.Tx, id openapi_types.UUID) (string, error) {
	var kind string
	err := tx.QueryRow(ctx, `SELECT kind FROM payroll_runs WHERE id = $1`, id).Scan(&kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return kind, module.NotFound()
	}
	return kind, err
}

// runEmployee checks that the employee exists, is not the caller, and was employed in the
// month; it returns the calendar days they were employed in it.
func runEmployee(ctx context.Context, tx db.Tx, id openapi_types.UUID, period time.Time, pointer string) (int, error) {
	var joined time.Time
	var exited *time.Time
	var self bool
	err := tx.QueryRow(ctx, `SELECT joining_date, exit_date, app.bound_user_is_employee(id) FROM employees WHERE id = $1`, id).
		Scan(&joined, &exited, &self)
	if errors.Is(err, pgx.ErrNoRows) {
		if pointer != "" {
			return 0, module.Invalid(pointer, "not_found", "Choose an employee.")
		}
		return 0, module.NotFound()
	}
	if err != nil {
		return 0, err
	}
	if self {
		return 0, module.Refuse(httpx.Refused("own_pay", "You cannot change your own pay. Ask a colleague in payroll."))
	}
	end := lastOfMonth(period)
	from, to := period, end
	if joined.After(from) {
		from = joined
	}
	if exited != nil && exited.Before(to) {
		to = *exited
	}
	if from.After(to) {
		return 0, module.Invalid(pointer, "not_employed", "They were not employed in this month.")
	}
	return int(to.Sub(from).Hours()/24) + 1, nil
}

func inputsChanged(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID) (api.PayrollRunInputs, error) {
	if err := audit(ctx, tx, b, "payroll_run.inputs_changed", "payroll_run", run.String()); err != nil {
		return api.PayrollRunInputs{}, err
	}
	return readInputs(ctx, tx, run)
}

func (h *Handlers) AddPayrollRunVariable(ctx context.Context, req api.AddPayrollRunVariableRequestObject) (api.AddPayrollRunVariableResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.PayrollRunInputs
	var id openapi_types.UUID
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		period, err := editableRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if err := notSettlement(ctx, tx, req.RunId); err != nil {
			return err
		}
		if _, err := runEmployee(ctx, tx, in.EmployeeId, period, "/employeeId"); err != nil {
			return err
		}
		value, err := ParseDecimal(in.Value)
		if err != nil || value <= 0 {
			return module.Invalid("/value", "range", "Enter an amount above zero.")
		}
		var active bool
		err = tx.QueryRow(ctx, `SELECT active FROM salary_components WHERE id = $1`, in.ComponentId).Scan(&active)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !active) {
			return module.Invalid("/componentId", "not_found", "Choose an active salary component.")
		}
		if err != nil {
			return err
		}
		var note *string
		if in.Note != nil && strings.TrimSpace(*in.Note) != "" {
			note = module.Ptr(strings.TrimSpace(*in.Note))
		}
		if err := tx.QueryRow(ctx, `INSERT INTO payroll_run_variable (tenant_id, run_id, employee_id, component_id, amount, note)
			VALUES ($1, $2, $3, $4, $5::numeric, $6) RETURNING id`,
			b.TenantID, req.RunId, in.EmployeeId, in.ComponentId, decimal(value), note).Scan(&id); err != nil {
			return err
		}
		out, err = inputsChanged(ctx, tx, b, req.RunId)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AddPayrollRunVariable201JSONResponse{Body: out, Headers: api.AddPayrollRunVariable201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, id)), Location: module.Location("/payroll/runs/%s/inputs", req.RunId)}}, nil
}

func (h *Handlers) RemovePayrollRunVariable(ctx context.Context, req api.RemovePayrollRunVariableRequestObject) (api.RemovePayrollRunVariableResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, err := editableRun(ctx, tx, req.RunId); err != nil {
			return err
		}
		var self bool
		err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee(employee_id) FROM payroll_run_variable WHERE id = $1 AND run_id = $2`,
			req.EntryId, req.RunId).Scan(&self)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Refused("own_pay", "You cannot change your own pay. Ask a colleague in payroll."))
		}
		if _, err := tx.Exec(ctx, `DELETE FROM payroll_run_variable WHERE id = $1`, req.EntryId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.inputs_changed", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RemovePayrollRunVariable204Response{}, nil
}

func (h *Handlers) SetPayrollRunLossOfPay(ctx context.Context, req api.SetPayrollRunLossOfPayRequestObject) (api.SetPayrollRunLossOfPayResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.PayrollRunInputs
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		period, err := editableRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if kind, err := runKind(ctx, tx, req.RunId); err != nil {
			return err
		} else if kind == string(api.PayrollRunKindOffCycle) {
			return module.Conflict("off_cycle_input", "Loss of pay belongs to the monthly run, not an off-cycle run.")
		} else if kind == string(api.PayrollRunKindSettlement) {
			return module.Conflict("settlement_run", "This is a full-and-final settlement: unpaid leave comes from the leave records.")
		}
		employed, err := runEmployee(ctx, tx, req.EmployeeId, period, "")
		if err != nil {
			return err
		}
		halves := float64(req.Body.Days) * 2
		if halves != float64(int64(halves)) || halves <= 0 {
			return module.Invalid("/days", "range", "Enter whole or half days above zero.")
		}
		if halves > float64(employed*2) {
			return module.Invalid("/days", "range", fmt.Sprintf("They were employed for %d days this month.", employed))
		}
		days := strconv.FormatFloat(halves/2, 'f', 1, 64)
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_run_lop (tenant_id, run_id, employee_id, days) VALUES ($1, $2, $3, $4::numeric)
			ON CONFLICT (tenant_id, run_id, employee_id) DO UPDATE SET days = EXCLUDED.days`,
			b.TenantID, req.RunId, req.EmployeeId, days); err != nil {
			return err
		}
		out, err = inputsChanged(ctx, tx, b, req.RunId)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SetPayrollRunLossOfPay200JSONResponse{Body: out}, nil
}

// removeInput deletes the employee's loss of pay or hold; 404 when there is none.
func (h *Handlers) removeInput(ctx context.Context, run, employee openapi_types.UUID, table string) error {
	return h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		period, err := editableRun(ctx, tx, run)
		if err != nil {
			return err
		}
		if _, err := runEmployeeExists(ctx, tx, employee, period); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM `+table+` WHERE run_id = $1 AND employee_id = $2`, run, employee)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		return audit(ctx, tx, b, "payroll_run.inputs_changed", "payroll_run", run.String())
	})
}

// runEmployeeExists is runEmployee for removing an input: the employee need not still be
// employed in the month (their dates may have changed), but is never the caller.
func runEmployeeExists(ctx context.Context, tx db.Tx, id openapi_types.UUID, _ time.Time) (bool, error) {
	var self bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee(id) FROM employees WHERE id = $1`, id).Scan(&self)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, module.NotFound()
	}
	if err != nil {
		return false, err
	}
	if self {
		return false, module.Refuse(httpx.Refused("own_pay", "You cannot change your own pay. Ask a colleague in payroll."))
	}
	return true, nil
}

func (h *Handlers) ClearPayrollRunLossOfPay(ctx context.Context, req api.ClearPayrollRunLossOfPayRequestObject) (api.ClearPayrollRunLossOfPayResponseObject, error) {
	err := h.removeInput(ctx, req.RunId, req.EmployeeId, "payroll_run_lop")
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ClearPayrollRunLossOfPay204Response{}, nil
}

func (h *Handlers) HoldPayrollRunSalary(ctx context.Context, req api.HoldPayrollRunSalaryRequestObject) (api.HoldPayrollRunSalaryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.PayrollRunInputs
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		period, err := editableRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if err := notSettlement(ctx, tx, req.RunId); err != nil {
			return err
		}
		if _, err := runEmployee(ctx, tx, req.EmployeeId, period, ""); err != nil {
			return err
		}
		reason := strings.TrimSpace(req.Body.Reason)
		if len(reason) < 3 {
			return module.Invalid("/reason", "required", "Say why the salary is held.")
		}
		// A hold is replaced rather than edited: the reason has no update grant.
		if _, err := tx.Exec(ctx, `DELETE FROM payroll_run_holds WHERE run_id = $1 AND employee_id = $2`, req.RunId, req.EmployeeId); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_run_holds (tenant_id, run_id, employee_id, reason) VALUES ($1, $2, $3, $4)`,
			b.TenantID, req.RunId, req.EmployeeId, reason); err != nil {
			return err
		}
		out, err = inputsChanged(ctx, tx, b, req.RunId)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.HoldPayrollRunSalary200JSONResponse{Body: out}, nil
}

func (h *Handlers) ReleasePayrollRunSalary(ctx context.Context, req api.ReleasePayrollRunSalaryRequestObject) (api.ReleasePayrollRunSalaryResponseObject, error) {
	err := h.removeInput(ctx, req.RunId, req.EmployeeId, "payroll_run_holds")
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReleasePayrollRunSalary204Response{}, nil
}

// ---- Lifecycle ----

func (h *Handlers) CreatePayrollRun(ctx context.Context, req api.CreatePayrollRunRequestObject) (api.CreatePayrollRunResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.PayrollRunDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		period, err := time.Parse("2006-01", in.Period)
		if err != nil {
			return module.Invalid("/period", "format", "Choose a month.")
		}
		if in.PayDate != nil && (in.PayDate.Before(period) || !in.PayDate.Before(period.AddDate(0, 2, 0))) {
			return module.Invalid("/payDate", "range", "The pay date is in the month or the next.")
		}
		kind := api.PayrollRunKindRegular
		if in.Kind != nil {
			kind = *in.Kind
		}
		var label *string
		switch {
		case kind == api.PayrollRunKindSettlement:
			return module.Invalid("/kind", "settlement", "A full-and-final settlement is opened from the exit, under Settlements.")
		case kind == api.PayrollRunKindOffCycle:
			if in.Label == nil || len([]rune(strings.TrimSpace(*in.Label))) < 3 || len([]rune(strings.TrimSpace(*in.Label))) > 80 {
				return module.Invalid("/label", "required", "Name the off-cycle run, in 3 to 80 characters.")
			}
			label = module.Ptr(strings.TrimSpace(*in.Label))
		case in.Label != nil:
			return module.Invalid("/label", "unexpected", "Only an off-cycle run has a name.")
		}
		var settings bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_settings)`).Scan(&settings); err != nil {
			return err
		}
		if !settings {
			return module.Conflict("no_settings", "Save the payroll settings before running payroll.")
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payroll-run:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_runs WHERE period = $1 AND kind = 'regular')`, period).Scan(&exists); err != nil {
			return err
		}
		if exists && kind == api.PayrollRunKindRegular {
			return module.Conflict("run_exists", "This month already has a payroll run.")
		}
		// No pay date given: the settings' rule decides (IMP-162; the last working day by default).
		var payDate time.Time
		if in.PayDate != nil {
			payDate = in.PayDate.Time
		} else if payDate, err = payDateOf(ctx, tx, period); err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO payroll_runs (tenant_id, period, pay_date, kind, label) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			b.TenantID, period, payDate, string(kind), label).Scan(&id); err != nil {
			return err
		}
		r, err := readRun(ctx, tx, id)
		if err != nil {
			return err
		}
		if out, err = detail(ctx, tx, r); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.created", "payroll_run", id.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreatePayrollRun201JSONResponse{Body: out, Headers: api.CreatePayrollRun201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/payroll/runs/%s", out.Id)}}, nil
}

func (h *Handlers) ComputePayrollRun(ctx context.Context, req api.ComputePayrollRunRequestObject) (api.ComputePayrollRunResponseObject, error) {
	var out api.PayrollRunDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		period, err := editableRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if err := notSettlement(ctx, tx, req.RunId); err != nil {
			return err
		}
		if err := compute(ctx, tx, b, req.RunId, period); err != nil {
			return err
		}
		r, err := readRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if out, err = detail(ctx, tx, r); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.computed", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ComputePayrollRun200JSONResponse{Body: out}, nil
}

func (h *Handlers) ApprovePayrollRun(ctx context.Context, req api.ApprovePayrollRunRequestObject) (api.ApprovePayrollRunResponseObject, error) {
	var out api.PayrollRunDetail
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
		if err := notSettlement(ctx, tx, req.RunId); err != nil {
			return err
		}
		switch status {
		case "draft":
			return module.Conflict("not_computed", "Compute the run before approving it: something changed since it was last computed.")
		case "approved", "disbursed":
			return errLocked()
		}
		r, err := readRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if r.YouComputed {
			return module.Refuse(httpx.Refused("maker_checker", "You computed this run, so someone else approves it."))
		}
		if found, err := settledLeaver(ctx, tx, req.RunId); err != nil {
			return err
		} else if found {
			return module.Conflict("settled_leaver", "This run pays a leaver whose full-and-final settlement pays this month. Compute it again, then approve.")
		}
		d, err := detail(ctx, tx, r)
		if err != nil {
			return err
		}
		if len(d.Problems) > 0 {
			return module.Conflict("run_problems", "Fix the problems listed on the review, compute again, then approve.")
		}
		if r.Totals.Employees == 0 {
			return module.Conflict("nothing_to_pay", "Nobody in this run has a salary recorded.")
		}
		if changed, err := arrearsChanged(ctx, tx, b, req.RunId); err != nil {
			return err
		} else if changed {
			return module.Conflict("arrears_changed", "Another run has paid some of these arrears since this run was computed. Compute it again, then approve.")
		}
		if changed, err := leaveAdjustmentsChanged(ctx, tx, b, req.RunId); err != nil {
			return err
		} else if changed {
			return module.Conflict("leave_adjusted", "Another run has charged or refunded some of this late unpaid leave since this run was computed. Compute it again, then approve.")
		}
		if paid, err := leaveEncashmentsPaid(ctx, tx, b, req.RunId); err != nil {
			return err
		} else if paid {
			return module.Conflict("leave_encashed", "Another run has paid some of this year-end leave encashment since this run was computed. Compute it again, then approve.")
		}
		if changed, err := leaveChanged(ctx, tx, b, req.RunId); err != nil {
			return err
		} else if changed {
			// Z-32e (KL-127): the unpaid days include attendance flags HR confirmed (or that went back
			// to HR), so the words name both.
			return module.Conflict("leave_changed", "Unpaid leave or loss-of-pay attendance days in this month changed since this run was computed. Compute it again, then approve.")
		}
		// Z-32g3 (D-22b (5)): after leaveChanged, which takes the lock overtime approvals take.
		if changed, err := overtimeChanged(ctx, tx, req.RunId); err != nil {
			return err
		} else if changed {
			return module.Conflict("overtime_changed", "Approved overtime in this month changed since this run was computed. Compute it again, then approve.")
		}
		if changed, err := earlierRunUnlocked(ctx, tx, req.RunId); err != nil {
			return err
		} else if changed {
			return module.Conflict("earlier_run_unlocked", "An earlier payroll run of this tax year was unlocked since this run was computed. Compute it again, then approve.")
		}
		if len(d.InputsChanged) > 0 {
			return module.Conflict("inputs_changed", "Inputs changed since this run was computed. Compute it again, then approve.")
		}
		if _, err := tx.Exec(ctx, `UPDATE payroll_runs SET status = 'approved' WHERE id = $1`, req.RunId); err != nil {
			return err
		}
		if r, err = readRun(ctx, tx, req.RunId); err != nil {
			return err
		}
		if out, err = detail(ctx, tx, r); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.approved", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ApprovePayrollRun200JSONResponse{Body: out}, nil
}

func (h *Handlers) DisbursePayrollRun(ctx context.Context, req api.DisbursePayrollRunRequestObject) (api.DisbursePayrollRunResponseObject, error) {
	var out api.PayrollRunDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		_, status, err := openRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		switch status {
		case "disbursed":
			return module.Conflict("already_disbursed", "This run is already marked paid.")
		case "draft", "computed":
			return module.Conflict("not_approved", "The run is approved before it is marked paid.")
		}
		if _, err := tx.Exec(ctx, `UPDATE payroll_runs SET status = 'disbursed' WHERE id = $1`, req.RunId); err != nil {
			return err
		}
		r, err := readRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if out, err = detail(ctx, tx, r); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "payroll_run.disbursed", "payroll_run", req.RunId.String()); err != nil {
			return err
		}
		// Each paid person's payslip is ready (IMP-135); a held salary is not paid with the run.
		var period time.Time
		var paid []string
		if err := tx.QueryRow(ctx, `SELECT r.period, coalesce((SELECT array_agg(l.employee_id::text ORDER BY l.employee_id) FROM payroll_run_lines l
				WHERE l.tenant_id = r.tenant_id AND l.run_id = r.id
				  AND NOT EXISTS (SELECT 1 FROM payroll_run_holds h WHERE h.tenant_id = l.tenant_id AND h.run_id = l.run_id AND h.employee_id = l.employee_id)), '{}')
			FROM payroll_runs r WHERE r.id = $1`, req.RunId).Scan(&period, &paid); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "payroll.payslip_ready", Employees: paid,
			Params: map[string]string{"month": module.MonthTitle(period)}, Email: true}); err != nil {
			return err
		}
		// A settlement paid closes its exit (migration 00058 moves it).
		var exit *openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT exit_case_id FROM payroll_runs WHERE id = $1`, req.RunId).Scan(&exit); err != nil {
			return err
		}
		if exit != nil {
			return audit(ctx, tx, b, "exit.closed", "exit_case", exit.String())
		}
		return nil
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.DisbursePayrollRun200JSONResponse{Body: out}, nil
}

// ---- Computing ----

func taxYearStart(p time.Time) time.Time {
	y := p.Year()
	if p.Month() < time.April {
		y--
	}
	return time.Date(y, time.April, 1, 0, 0, 0, 0, time.UTC)
}

// halfYearStart is the start of the professional-tax half-year: April or October.
func halfYearStart(p time.Time) time.Time {
	switch m := p.Month(); {
	case m >= time.April && m <= time.September:
		return time.Date(p.Year(), time.April, 1, 0, 0, 0, 0, time.UTC)
	case m >= time.October:
		return time.Date(p.Year(), time.October, 1, 0, 0, 0, 0, time.UTC)
	default:
		return time.Date(p.Year()-1, time.October, 1, 0, 0, 0, 0, time.UTC)
	}
}

func component(id openapi_types.UUID, code, name, kind, class string, taxable bool) payrun.Component {
	return payrun.Component{ID: id.String(), Code: code, Name: name, Kind: kind, Class: class, Taxable: taxable}
}

func paise(s string) (statutory.Paise, error) {
	v, err := ParseDecimal(strings.TrimPrefix(s, "-"))
	if strings.HasPrefix(s, "-") {
		v = -v
	}
	return statutory.Paise(v), err
}

func tenths(t int64) string { return fmt.Sprintf("%d.%d", t/10, t%10) }

// compute replaces the run's lines with a fresh computation and keeps its inputs' fingerprints
// (IMP-101). They are taken before any input is read: under READ COMMITTED a change committing
// meanwhile then shows as changed, never as already counted.
func compute(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, period time.Time) error {
	var marks []byte
	if err := tx.QueryRow(ctx, `SELECT app.payroll_input_marks($1)`, run).Scan(&marks); err != nil {
		return err
	}
	kind, err := runKind(ctx, tx, run)
	if err != nil {
		return err
	}
	s, err := loadSettings(ctx, tx, period)
	if err != nil {
		return err
	}
	switch kind {
	case string(api.PayrollRunKindOffCycle):
		err = computeOffCycle(ctx, tx, b, run, period, s)
	case string(api.PayrollRunKindSettlement):
		return module.Conflict("settlement_run", "This is a full-and-final settlement: work on it from the settlement.")
	default:
		err = computeRegular(ctx, tx, b, run, period, s)
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE payroll_runs SET input_marks = $2 WHERE id = $1`, run, marks)
	return err
}

// loadSettings reads the company's payroll settings for a computation in a month. For a closed
// month they are the settings recorded on the monthly run that closed it, so a change saved
// afterwards never alters a later computation for that month (KL-121, IMP-226); for an open
// month they are the current settings.
func loadSettings(ctx context.Context, tx db.Tx, period time.Time) (payrun.Settings, error) {
	var s payrun.Settings
	var basis, regime string
	var pt, lwf *string
	var epsAge *int
	var closed []byte
	if err := tx.QueryRow(ctx, `SELECT app.payroll_settings_for_period($1)`, period).Scan(&closed); err != nil {
		return s, err
	}
	if closed != nil {
		var v struct {
			Basis            *string `json:"payable_days_basis"`
			PF               *bool   `json:"pf_enabled"`
			ESI              *bool   `json:"esi_enabled"`
			PT               *string `json:"pt_code"`
			LWF              *string `json:"lwf_state"`
			Regime           *string `json:"default_regime"`
			StatutoryOutputs *struct {
				EPSAgeLimit *int `json:"eps_age_limit"`
			} `json:"statutory_outputs"`
		}
		if err := json.Unmarshal(closed, &v); err != nil {
			return s, fmt.Errorf("payroll: a closed month's settings: %w", err)
		}
		if v.Basis == nil || v.PF == nil || v.ESI == nil || v.Regime == nil || v.StatutoryOutputs == nil || v.StatutoryOutputs.EPSAgeLimit == nil {
			return s, errors.New("payroll: a closed month's recorded settings are incomplete")
		}
		basis, s.PF, s.ESI, pt, lwf, regime, epsAge = *v.Basis, *v.PF, *v.ESI, v.PT, v.LWF, *v.Regime, v.StatutoryOutputs.EPSAgeLimit
		return finishSettings(s, basis, regime, pt, lwf, epsAge)
	}
	// IMP-191: the EPS age limit is a statutory output setting (area statutory_outputs).
	err := tx.QueryRow(ctx, `SELECT payable_days_basis, pf_enabled, esi_enabled, pt_code, lwf_state, default_regime,
		(SELECT o.eps_age_limit FROM statutory_output_settings o WHERE o.tenant_id = app.current_tenant_id())
		FROM payroll_settings`).
		Scan(&basis, &s.PF, &s.ESI, &pt, &lwf, &regime, &epsAge)
	if errors.Is(err, pgx.ErrNoRows) {
		return s, module.Conflict("no_settings", "Save the payroll settings before running payroll.")
	}
	if err != nil {
		return s, err
	}
	return finishSettings(s, basis, regime, pt, lwf, epsAge)
}

func finishSettings(s payrun.Settings, basis, regime string, pt, lwf *string, epsAge *int) (payrun.Settings, error) {
	if epsAge == nil {
		return s, errors.New("payroll: the EPS age limit could not be read")
	}
	s.EPSAgeLimit = *epsAge
	s.Basis, s.Regime = payrun.Basis(basis), statutory.Regime(regime)
	if pt != nil {
		s.PTCode = *pt
	}
	if lwf != nil {
		s.LWFState = *lwf
	}
	return s, nil
}

// computeRegular replaces a monthly run's lines with a fresh computation.
func computeRegular(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, period time.Time, s payrun.Settings) error {
	end := lastOfMonth(period)

	// Everyone employed at some point in the month whose joining HR has confirmed (IMP-121,
	// BR-ONB-001: no one still onboarding, and no withdrawn joiner, who never worked).
	people := map[string]*payrun.Employee{}
	codes := map[string]string{}
	var order []string
	// Nor a leaver whose full-and-final settlement pays this month or paid an earlier one,
	// unless it was worked out on this run's pay (IMP-125: the double-payment rule).
	rows, err := tx.Query(ctx, `SELECT id, employee_code, joining_date, exit_date, birth_date, gender IS NOT DISTINCT FROM 'female' FROM employees x
		WHERE joining_date <= $1 AND (exit_date IS NULL OR exit_date >= $2) AND NOT app.joiner_never_joined(id)
		  AND NOT EXISTS (SELECT 1 FROM exit_cases c JOIN payroll_runs r ON r.tenant_id = c.tenant_id AND r.exit_case_id = c.id
		    LEFT JOIN settlements t ON t.tenant_id = r.tenant_id AND t.run_id = r.id
		    WHERE c.tenant_id = x.tenant_id AND c.employee_id = x.id AND r.kind = 'settlement' AND r.period <= $2
		      AND t.month_paid_run IS DISTINCT FROM $3)
		ORDER BY employee_code`, end, period, run)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id openapi_types.UUID
		var code string
		e := &payrun.Employee{}
		if err := rows.Scan(&id, &code, &e.Joined, &e.Exited, &e.Born, &e.Female); err != nil {
			rows.Close()
			return err
		}
		e.ID = id.String()
		people[e.ID], codes[e.ID] = e, code
		order = append(order, e.ID)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	refsOf, err := loadInputs(ctx, tx, run, period, people, order)
	if err != nil {
		return err
	}
	if err := addUnpaidLeave(ctx, tx, period, people, order); err != nil {
		return err
	}
	// IMP-187: the company's rules, its PF wage ceiling with them; Z-25c: the loans' perquisite too.
	rules, err := payrollRules(ctx, tx)
	if err != nil {
		return err
	}
	if err := addLoans(ctx, tx, run, period, people, rules); err != nil {
		return err
	}
	// UX-D-021: the voluntary PF in force (regular runs only).
	if err := addVPF(ctx, tx, period, people, order); err != nil {
		return err
	}
	if err := addClaims(ctx, tx, run, period, people); err != nil {
		return err
	}

	// What approved runs in the tax year paid before this month, and approved off-cycle runs of
	// this month (IMP-092); IMP-193 (M1): and the PF wages those off-cycle runs charged, so the month
	// charges only the ceiling's headroom left.
	rows, err = tx.Query(ctx, `SELECT l.employee_id, sum(l.taxable)::text, sum(l.tds)::text,
		coalesce(sum(l.gross - l.reimbursed) FILTER (WHERE p.period >= $3), 0.00)::text, sum(l.pf_employee + l.pf_voluntary)::text,
		count(DISTINCT p.period) FILTER (WHERE p.kind = 'regular' AND p.period < $2), sum(l.pt)::text,
		coalesce(sum(coalesce(l.pf_edli_wages, l.pf_wages)) FILTER (WHERE p.period = $2), 0)::text,
		coalesce(sum(l.pf_wages) FILTER (WHERE p.period = $2), 0)::text
		FROM payroll_run_lines l JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		WHERE p.status IN ('approved', 'disbursed') AND p.period >= $1
		  AND (p.period < $2 OR (p.period = $2 AND p.kind = 'off_cycle'))
		GROUP BY l.employee_id`, taxYearStart(period), period, halfYearStart(period))
	if err != nil {
		return err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		// Z-21c: the capped wages are the EDLI wages (the PF wages but for a higher-wage option); the
		// PF wages are what was charged in full.
		var taxable, tds, half, epf, pt, pfWages, pfFull string
		var paidMonths int64
		if err := rows.Scan(&emp, &taxable, &tds, &half, &epf, &paidMonths, &pt, &pfWages, &pfFull); err != nil {
			rows.Close()
			return err
		}
		e := people[emp.String()]
		if e == nil {
			continue
		}
		var errs [7]error
		e.YTD.Taxable, errs[0] = paise(taxable)
		e.YTD.TDS, errs[1] = paise(tds)
		e.YTD.HalfGross, errs[2] = paise(half)
		e.YTD.EPF, errs[3] = paise(epf)
		e.YTD.PT, errs[4] = paise(pt)
		e.PFWagesCharged, errs[5] = paise(pfWages)
		e.PFFullCharged, errs[6] = paise(pfFull)
		e.YTD.Months = paidMonths
		if err := errors.Join(errs[:]...); err != nil {
			rows.Close()
			return err
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	// KL-104: the HRA and Basic earlier regular runs paid, for the HRA exemption.
	rows, err = tx.Query(ctx, `SELECT l.employee_id,
		coalesce(sum(i.amount) FILTER (WHERE i.code = $3), 0)::text,
		coalesce(sum(i.amount) FILTER (WHERE c.wage_class = 'wages' AND i.code <> $3), 0)::text
		FROM payroll_run_line_items i
		JOIN payroll_run_lines l ON l.tenant_id = i.tenant_id AND l.id = i.line_id
		JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		LEFT JOIN salary_components c ON c.tenant_id = i.tenant_id AND c.id = i.component_id
		WHERE p.status IN ('approved', 'disbursed') AND p.kind = 'regular' AND p.period >= $1 AND p.period < $2 AND i.kind = 'earning'
		GROUP BY l.employee_id`, taxYearStart(period), period, payrun.HRACode)
	if err != nil {
		return err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var hra, basic string
		if err := rows.Scan(&emp, &hra, &basic); err != nil {
			rows.Close()
			return err
		}
		e := people[emp.String()]
		if e == nil {
			continue
		}
		var errH, errB error
		e.YTD.HRA, errH = paise(hra)
		e.YTD.Basic, errB = paise(basic)
		if err := errors.Join(errH, errB); err != nil {
			rows.Close()
			return err
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	// Z-43e (IMP-356): and what the earlier system paid this tax year, before ACUBE.
	if err := addOpeningYTD(ctx, tx, period, people, order); err != nil {
		return err
	}

	// Z-21b (S.O. 2351(E)): ESI coverage is decided at the contribution period's start (or the joining
	// day, if later) and lasts to its end.
	if err := addESIPeriodStart(ctx, tx, period, people); err != nil {
		return err
	}

	// Arrears for earlier months whose revision in force has changed since (IMP-093).
	sources, err := loadArrears(ctx, tx, run, period, people, order)
	if err != nil {
		return err
	}
	// Z-23b: unpaid leave of earlier months approved or cancelled since they were paid.
	if err := loadLeaveAdjustments(ctx, tx, run, period, people, order); err != nil {
		return err
	}
	// Z-27g (KL-122): the days closed years encashed under the OSH Code, not yet paid.
	if err := loadLeaveEncashments(ctx, tx, period, people); err != nil {
		return err
	}
	// Z-32g3 (D-22b (5)): the month's overtime the managers approved.
	if err := loadOvertime(ctx, tx, period, people); err != nil {
		return err
	}
	// Z-26g (D-18 (8)): March pays the unused yearly benefits of types set to pay them out.
	if err := loadUnusedBenefits(ctx, tx, period, people, order); err != nil {
		return err
	}
	// Z-29a (KL-141; s.64): the maternity medical bonus of a birth whose leave has started.
	if err := loadMedicalBonuses(ctx, tx, run, period, people); err != nil {
		return err
	}

	// Compute, then replace the lines in two statements, with the company's rules (above).
	var l lineArrays
	var it itemArrays
	var ar arrearArrays
	var pa partArrays
	for _, id := range order {
		e := people[id]
		line, err := payrun.Compute(rules, period, s, *e)
		if errors.Is(err, payrun.ErrInput) {
			return module.Conflict("invalid_inputs", fmt.Sprintf("Loss of pay for %s is more than the days they can be paid this month. Change it and compute again.", codes[id]))
		}
		if err != nil {
			return err
		}
		lineID, err := uuid.NewV7()
		if err != nil {
			return err
		}
		var salary string
		if refs := refsOf[id]; len(refs) > 0 {
			salary = refs[len(refs)-1].id
		}
		l.add(lineID.String(), salary, line, e.PANLast5)
		for i, x := range line.Items {
			it.add(lineID.String(), x, i+1)
		}
		if line.Error != payrun.ErrNoSalary {
			pa.add(lineID.String(), refsOf[id], line.Segments, e.LOPDays)
			// Arrears owed are paid in full; a decrease is stored as far as it was recovered (Z-23c).
			for _, x := range e.Arrears {
				if x.Amount > 0 {
					ar.add(id, sources[id][x.Period], x)
				}
			}
			for _, x := range line.Recoveries {
				ar.add(id, sources[id][x.Period], x)
			}
		}
	}
	return storeLines(ctx, tx, b, run, l, it, ar, pa)
}

// storeLines replaces a run's lines, their items, salary parts and arrears, and marks it computed.
func storeLines(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, l lineArrays, it itemArrays, ar arrearArrays, pa partArrays) error {
	if err := storeArrears(ctx, tx, b, run, ar); err != nil {
		return err
	}
	if err := storeLeaveAdjustments(ctx, tx, b, run, l.adj); err != nil {
		return err
	}
	if err := storeLeaveEncashments(ctx, tx, b, run, l.enc); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM payroll_run_lines WHERE run_id = $1`, run); err != nil {
		return err
	}
	if len(l.id) > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, salary_id, period_days, paid_days,
			lop_days, gross, taxable, deductions, net, pf_wages, pf_employee, pf_employer_epf, pf_eps, pf_edli, pf_admin, esi_employee,
			esi_employer, pt, lwf_employee, lwf_employer, tds, projected_taxable, held, flags, error, monthly_earnings, variable_earnings, arrears_earnings,
			lop_leave_days, pan_last5, reimbursed, pf_eps_wages, pf_edli_wages, pf_eps_govt_wages, pf_ceiling_parts, leave_adjustment, decrease_recovered, loan_perquisite,
			pf_arrears, pf_voluntary, projected_tax)
			SELECT u.id, $1, $2, u.emp, u.sal, u.pd, u.paid, u.lop, u.gross, u.taxable, u.ded, u.net, u.pfw, u.pfe, u.epf, u.eps,
			  u.edli, u.adm, u.esie, u.esir, u.pt, u.lwfe, u.lwfr, u.tds, u.proj, u.held, string_to_array(u.flags, ','), u.err, u.mon, u.var, u.arr, u.lv, u.pan, u.rb,
			  u.epsw, u.edliw, u.govw, u.parts::jsonb, u.ladj, u.rec, u.perq, u.pfarr::jsonb, u.vpf, NULLIF(u.ptax, '')::numeric
			FROM unnest($3::uuid[], $4::uuid[], $5::uuid[], $6::int[], $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[],
			  $11::numeric[], $12::numeric[], $13::numeric[], $14::numeric[], $15::numeric[], $16::numeric[], $17::numeric[],
			  $18::numeric[], $19::numeric[], $20::numeric[], $21::numeric[], $22::numeric[], $23::numeric[], $24::numeric[],
			  $25::numeric[], $26::bool[], $27::text[], $28::text[], $29::numeric[], $30::numeric[], $31::numeric[], $32::numeric[], $33::text[], $34::numeric[],
			  $35::numeric[], $36::numeric[], $37::numeric[], $38::text[], $39::numeric[], $40::numeric[], $41::numeric[], $42::text[], $43::numeric[], $44::text[])
			  AS u(id, emp, sal, pd, paid, lop, gross, taxable, ded, net, pfw, pfe, epf, eps, edli, adm, esie, esir, pt, lwfe, lwfr,
			       tds, proj, held, flags, err, mon, var, arr, lv, pan, rb, epsw, edliw, govw, parts, ladj, rec, perq, pfarr, vpf, ptax)`,
			b.TenantID, run, l.id, l.emp, l.sal, l.pd, l.paid, l.lop, l.gross, l.taxable, l.ded, l.net, l.pfw, l.pfe, l.epf, l.eps,
			l.edli, l.adm, l.esie, l.esir, l.pt, l.lwfe, l.lwfr, l.tds, l.proj, l.held, l.flags, l.err, l.mon, l.vari, l.arr, l.lopLeave, l.pan, l.rb,
			l.epsw, l.edliw, l.govw, l.parts, l.ladj, l.rec, l.perq, l.pfArrears, l.vpf, l.ptax); err != nil {
			return err
		}
	}
	if len(it.line) > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_run_line_items (tenant_id, line_id, component_id, code, name, kind, amount, position)
			SELECT $1, u.l, u.c, u.code, u.name, u.kind, u.amt, u.pos
			FROM unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[], $6::text[], $7::numeric[], $8::int[]) AS u(l, c, code, name, kind, amt, pos)`,
			b.TenantID, it.line, it.comp, it.code, it.name, it.kind, it.amt, it.pos); err != nil {
			return err
		}
	}
	if len(l.recLine) > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_run_loan_recoveries (tenant_id, run_id, line_id, loan_id, employee_id, amount)
			SELECT $1, $2, u.l, u.o, u.e, u.a FROM unnest($3::uuid[], $4::uuid[], $5::uuid[], $6::numeric[]) AS u(l, o, e, a)`,
			b.TenantID, run, l.recLine, l.recLoan, l.recEmp, l.recAmt); err != nil {
			return err
		}
	}
	if len(l.payLine) > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_run_claim_payments (tenant_id, run_id, line_id, claim_id, employee_id, amount, taxed)
			SELECT $1, $2, u.l, u.c, u.e, u.a, u.t FROM unnest($3::uuid[], $4::uuid[], $5::uuid[], $6::numeric[], $7::bool[]) AS u(l, c, e, a, t)`,
			b.TenantID, run, l.payLine, l.payClaim, l.payEmp, l.payAmt, l.payTaxed); err != nil {
			return err
		}
	}
	if err := storeParts(ctx, tx, b, pa); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE payroll_runs SET status = 'computed' WHERE id = $1`, run)
	return err
}

// lineArrays holds the computed lines column by column for one INSERT.
type lineArrays struct {
	id, emp                                                       []string
	sal, err, pan                                                 []*string
	pd                                                            []int32
	paid, lop, gross, taxable, ded, net, pfw, pfe, epf, eps, edli []string
	adm, esie, esir, pt, lwfe, lwfr, tds, proj, flags, mon, vari  []string
	arr, lopLeave, rb                                             []string
	epsw, edliw                                                   []string // EPS and EDLI wages (IMP-191)
	govw                                                          []string // the government EPS base (IMP-187)
	ladj                                                          []string // late unpaid leave in gross (Z-23b)
	perq                                                          []string // the loans' perquisite (Z-25c)
	vpf                                                           []string // voluntary PF (UX-D-021)
	ptax                                                          []string // the projected annual tax, "" when not worked out (UX-D-027)
	rec                                                           []string // back-dated decreases recovered (Z-23c)
	adj                                                           leaveArrays
	enc                                                           encashArrays // year-end leave encashment paid (Z-27g)
	parts                                                         []*string
	pfArrears                                                     []*string // the PF the arrears charged (Z-28c2)
	held                                                          []bool
	// Loan recoveries (IMP-108): line, loan, employee and amount, one per recovery.
	recLine, recLoan, recEmp, recAmt []string
	// Claim payments (IMP-112): line, claim, employee, amount and whether taxed, one per claim.
	payLine, payClaim, payEmp, payAmt []string
	payTaxed                          []bool
}

func (a *lineArrays) add(id, salary string, l payrun.Line, pan string) {
	a.id = append(a.id, id)
	if pan == "" {
		a.pan = append(a.pan, nil)
	} else {
		a.pan = append(a.pan, module.Ptr(pan))
	}
	a.emp = append(a.emp, l.EmployeeID)
	if salary == "" || l.Error == payrun.ErrNoSalary {
		a.sal = append(a.sal, nil)
	} else {
		a.sal = append(a.sal, module.Ptr(salary))
	}
	if l.Error == "" {
		a.err = append(a.err, nil)
	} else {
		a.err = append(a.err, module.Ptr(l.Error))
	}
	a.pd = append(a.pd, int32(l.PeriodDays))
	a.paid = append(a.paid, tenths(l.PaidTenths))
	a.lop = append(a.lop, tenths(l.LOPTenths))
	a.lopLeave = append(a.lopLeave, tenths(l.LOPLeaveTenths))
	for _, x := range []struct {
		to *[]string
		v  statutory.Paise
	}{
		{&a.gross, l.Gross}, {&a.taxable, l.Taxable}, {&a.ded, l.Deductions}, {&a.net, l.Net},
		{&a.pfw, l.PF.Wages}, {&a.pfe, l.PF.Employee}, {&a.epf, l.PF.EmployerEPF}, {&a.eps, l.PF.EPS},
		{&a.edli, l.PF.EDLI}, {&a.adm, l.PF.Admin}, {&a.esie, l.ESIEmployee}, {&a.esir, l.ESIEmployer},
		{&a.pt, l.PT}, {&a.lwfe, l.LWFEmployee}, {&a.lwfr, l.LWFEmployer}, {&a.tds, l.TDS}, {&a.proj, l.ProjectedTaxable},
		{&a.mon, l.MonthlyEarnings}, {&a.vari, l.VariableEarnings}, {&a.arr, l.ArrearsEarnings}, {&a.rb, l.Reimbursed},
		{&a.epsw, l.PF.EPSWages}, {&a.edliw, l.PF.EDLIWages}, {&a.govw, l.PF.EPSGovtWages}, {&a.ladj, l.LeaveAdjustment}, {&a.rec, l.Recovered},
		{&a.perq, l.LoanPerquisite}, {&a.vpf, l.VPF},
	} {
		*x.to = append(*x.to, x.v.String())
	}
	if l.TaxProjected {
		a.ptax = append(a.ptax, l.ProjectedTax.String())
	} else {
		a.ptax = append(a.ptax, "")
	}
	// IMP-187: a split month's parts, built from figures only (marshalling them cannot fail).
	parts, _ := ceilingParts(l.PFParts)
	a.parts = append(a.parts, parts)
	a.pfArrears = append(a.pfArrears, pfArrearsJSON(l.PF, l.PFArrears))
	a.held = append(a.held, l.Error != payrun.ErrNoSalary && contains(l.Flags, payrun.FlagHeld))
	for _, r := range l.Loans {
		a.recLine, a.recLoan, a.recEmp, a.recAmt = append(a.recLine, id), append(a.recLoan, r.ID), append(a.recEmp, l.EmployeeID), append(a.recAmt, r.Amount.String())
	}
	for _, c := range l.Claims {
		a.payLine, a.payClaim, a.payEmp = append(a.payLine, id), append(a.payClaim, c.ID), append(a.payEmp, l.EmployeeID)
		a.payAmt, a.payTaxed = append(a.payAmt, c.Amount.String()), append(a.payTaxed, c.Taxed)
	}
	for _, x := range l.LeaveAdjust {
		a.adj.add(l.EmployeeID, x)
	}
	for _, x := range l.LeaveEncash {
		a.enc.add(l.EmployeeID, x)
	}
	a.flags = append(a.flags, strings.Join(l.Flags, ","))
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// itemArrays holds the lines' items column by column for one INSERT.
type itemArrays struct {
	line                  []string
	comp                  []*string
	code, name, kind, amt []string
	pos                   []int32
}

func (a *itemArrays) add(line string, x payrun.Item, pos int) {
	a.line = append(a.line, line)
	if x.ComponentID == "" {
		a.comp = append(a.comp, nil)
	} else {
		a.comp = append(a.comp, module.Ptr(x.ComponentID))
	}
	a.code = append(a.code, x.Code)
	a.name = append(a.name, x.Name)
	a.kind = append(a.kind, x.Kind)
	a.amt = append(a.amt, x.Amount.String())
	a.pos = append(a.pos, int32(pos))
}

// loadInputs fills each person's salary revisions in force in the month (the last is the one
// in force on their last day employed; earlier ones pay the parts before it, IMP-094), the
// run's one-time pay, loss of pay and holds, and whether they have a bank account. It returns
// the revisions each person is paid from, oldest first.
func loadInputs(ctx context.Context, tx db.Tx, run openapi_types.UUID, period time.Time, people map[string]*payrun.Employee, order []string) (map[string][]revisionRef, error) {
	var rows pgx.Rows
	months := make([]monthOf, len(order))
	for i, id := range order {
		months[i] = monthOf{id, period}
	}
	inForce, err := revisionsInForce(ctx, tx, months)
	if err != nil {
		return nil, err
	}
	refsOf := map[string][]revisionRef{}
	var salaries []string
	for m, refs := range inForce {
		refsOf[m.employee] = refs
		for _, r := range refs {
			salaries = append(salaries, r.id)
		}
	}
	pays, err := salaryLines(ctx, tx, salaries)
	if err != nil {
		return nil, err
	}
	for emp, refs := range refsOf {
		if e := people[emp]; e != nil {
			revs := revisions(refs, pays)
			last := revs[len(revs)-1]
			e.Salary, e.SalaryFrom, e.Earlier = last.Salary, last.From, revs[:len(revs)-1]
		}
	}

	// The month's inputs.
	rows, err = tx.Query(ctx, `SELECT v.employee_id, c.id, c.code, c.name, c.kind, c.wage_class, c.taxable, v.amount::text
		FROM payroll_run_variable v JOIN salary_components c ON c.tenant_id = v.tenant_id AND c.id = v.component_id
		WHERE v.run_id = $1 ORDER BY v.created_at, v.id`, run)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp, cid openapi_types.UUID
		var code, name, kind, class, value string
		var taxable bool
		if err := rows.Scan(&emp, &cid, &code, &name, &kind, &class, &taxable, &value); err != nil {
			rows.Close()
			return nil, err
		}
		amount, err := paise(value)
		if err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil {
			e.Variable = append(e.Variable, payrun.Pay{Component: component(cid, code, name, kind, class, taxable), Amount: amount})
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows, err = tx.Query(ctx, `SELECT employee_id, days::text FROM payroll_run_lop WHERE run_id = $1`, run)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var days string
		if err := rows.Scan(&emp, &days); err != nil {
			rows.Close()
			return nil, err
		}
		v, err := ParseDecimal(days)
		if err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil {
			e.LOPTenths = v / 10
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows, err = tx.Query(ctx, `SELECT employee_id FROM payroll_run_holds WHERE run_id = $1`, run)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		if err := rows.Scan(&emp); err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil {
			e.Held = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows, err = tx.Query(ctx, `SELECT app.payroll_employees_with_bank($1::uuid[])`, order)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		if err := rows.Scan(&emp); err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil {
			e.HasBank = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// IMP-096: without an operative PAN on file, tax is deducted at the no-PAN rate.
	for _, e := range people {
		e.NoPAN = true
	}
	rows, err = tx.Query(ctx, `SELECT employee_id, pan_last5, operative FROM app.payroll_employee_pans($1::uuid[])`, order)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var last5 string
		var operative bool
		if err := rows.Scan(&emp, &last5, &operative); err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil && operative {
			e.NoPAN, e.PANLast5 = false, last5
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// IMP-105: the latest submitted tax declaration of the tax year; IMP-137: verified proofs once due.
	if err := addDeclarations(ctx, tx, period, people, order); err != nil {
		return nil, err
	}
	// IMP-099: the professional-tax exemption class, where one is recorded.
	rows, err = tx.Query(ctx, `SELECT employee_id, class FROM app.payroll_employee_pt_classes($1::uuid[])`, order)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var class string
		if err := rows.Scan(&emp, &class); err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil {
			e.PTClass = statutory.PTClass(class)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// IMP-191 (E1): the people HR recorded as outside the pension scheme.
	rows, err = tx.Query(ctx, `SELECT employee_id FROM app.payroll_employee_eps_non_members($1::uuid[])`, order)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		if err := rows.Scan(&emp); err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil {
			e.EPSNotMember = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Z-21c: the members' PF options.
	rows, err = tx.Query(ctx, `SELECT employee_id, pf_higher_wages, eps_higher_pension, eps_deferred FROM app.payroll_employee_pf_options($1::uuid[])`, order)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var higher string
		var pension, deferred bool
		if err := rows.Scan(&emp, &higher, &pension, &deferred); err != nil {
			rows.Close()
			return nil, err
		}
		if e := people[emp.String()]; e != nil {
			e.PFOption, e.EPSDeferred = pfOption(higher, pension), deferred
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return refsOf, nil
}

// addESIPeriodStart gives each person the monthly earnings of the salary in force on the ESI
// contribution period's first day, or their joining day if later, and whether an approved regular
// run earlier in the period charged them ESI (Z-21b; S.O. 2351(E) of 8 May 2026).
func addESIPeriodStart(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee) error {
	from, _ := statutory.ESIPeriod(period)
	rows, err := tx.Query(ctx, `SELECT e.id, sum(sl.monthly_amount)::text
		FROM employees e
		JOIN LATERAL (SELECT s.id FROM employee_salaries s WHERE s.employee_id = e.id AND s.effective_from <= greatest($1::date, e.joining_date)
		      ORDER BY s.effective_from DESC, s.created_at DESC LIMIT 1) s ON true
		JOIN employee_salary_lines sl ON sl.salary_id = s.id
		JOIN salary_components c ON c.tenant_id = sl.tenant_id AND c.id = sl.component_id AND c.kind = 'earning'
		WHERE e.joining_date <= $2
		GROUP BY e.id`, from, lastOfMonth(period))
	if err != nil {
		return err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var wages string
		if err := rows.Scan(&emp, &wages); err != nil {
			rows.Close()
			return err
		}
		e := people[emp.String()]
		if e == nil {
			continue
		}
		w, err := paise(wages)
		if err != nil {
			rows.Close()
			return err
		}
		e.ESIStartWages = &w
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	rows, err = tx.Query(ctx, `SELECT DISTINCT l.employee_id FROM payroll_run_lines l
		JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		WHERE p.status IN ('approved', 'disbursed') AND p.kind = 'regular' AND p.period >= $1 AND p.period < $2 AND l.esi_employer > 0`, from, period)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var emp openapi_types.UUID
		if err := rows.Scan(&emp); err != nil {
			return err
		}
		if e := people[emp.String()]; e != nil {
			e.ESICoveredEarlier = true
		}
	}
	return rows.Err()
}

// pfOption is a member's stored PF options (Z-21c) for the engine.
func pfOption(higher string, pension bool) statutory.PFOption {
	o := statutory.PFOption{HigherPension: pension}
	switch higher {
	case "employee":
		o.Higher = statutory.HigherEmployee
	case "joint":
		o.Higher = statutory.HigherJoint
	}
	return o
}
