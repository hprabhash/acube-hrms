package payroll

// A payroll run against the approved or paid run of the month before (PAY-005, IMP-091).
// Every line keeps its salary's full-month earnings and its one-time earnings (migration
// 00034), so each employee's change in gross splits exactly:
//
//	gross = monthly earnings + one-time earnings (with reimbursements, IMP-112) + arrears + paid-days effect (zero or negative)
//
// People paid in this run only are joiners; in the month before only, leavers. A line left
// out for want of a salary (no_salary, gross 0) counts as absent, so someone whose salary
// starts is a joiner, not a revision. The categories
// therefore add up to the change in gross, computed from the lines alone. Reading it is
// audited: a group of one is one person's pay.

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

const varianceQuery = `SELECT
	coalesce(sum(c.gross) FILTER (WHERE p.employee_id IS NULL), 0)::text,
	count(*) FILTER (WHERE p.employee_id IS NULL AND c.gross <> 0)::int,
	coalesce(sum(c.monthly_earnings - p.monthly_earnings) FILTER (WHERE c.employee_id = p.employee_id), 0)::text,
	count(*) FILTER (WHERE c.employee_id = p.employee_id AND c.monthly_earnings <> p.monthly_earnings)::int,
	coalesce(sum((c.variable_earnings + c.reimbursed) - (p.variable_earnings + p.reimbursed)) FILTER (WHERE c.employee_id = p.employee_id), 0)::text,
	count(*) FILTER (WHERE c.employee_id = p.employee_id AND c.variable_earnings + c.reimbursed <> p.variable_earnings + p.reimbursed)::int,
	coalesce(sum(c.arrears_earnings - p.arrears_earnings) FILTER (WHERE c.employee_id = p.employee_id), 0)::text,
	count(*) FILTER (WHERE c.employee_id = p.employee_id AND c.arrears_earnings <> p.arrears_earnings)::int,
	coalesce(sum((c.gross - c.monthly_earnings - c.variable_earnings - c.arrears_earnings - c.reimbursed)
	    - (p.gross - p.monthly_earnings - p.variable_earnings - p.arrears_earnings - p.reimbursed))
	  FILTER (WHERE c.employee_id = p.employee_id), 0)::text,
	count(*) FILTER (WHERE c.employee_id = p.employee_id
	  AND c.gross - c.monthly_earnings - c.variable_earnings - c.arrears_earnings - c.reimbursed
	      <> p.gross - p.monthly_earnings - p.variable_earnings - p.arrears_earnings - p.reimbursed)::int,
	coalesce(-sum(p.gross) FILTER (WHERE c.employee_id IS NULL), 0)::text,
	count(*) FILTER (WHERE c.employee_id IS NULL AND p.gross <> 0)::int
	FROM (SELECT * FROM payroll_run_lines WHERE run_id = $1 AND error IS DISTINCT FROM 'no_salary') c
	FULL JOIN (SELECT * FROM payroll_run_lines WHERE run_id = $2 AND error IS DISTINCT FROM 'no_salary') p ON p.employee_id = c.employee_id`

func (h *Handlers) GetPayrollRunVariance(ctx context.Context, req api.GetPayrollRunVarianceRequestObject) (api.GetPayrollRunVarianceResponseObject, error) {
	out := api.PayrollRunVariance{Categories: []api.PayrollRunVarianceCategory{}}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		r, err := readRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if r.Kind == api.PayrollRunKindOffCycle {
			return module.Conflict("not_regular", "An off-cycle run is not compared with last month; the comparison is between monthly runs.")
		}
		if r.Status == api.PayrollRunStatusDraft {
			return module.Conflict("not_computed", "Compute the run to compare it with last month.")
		}
		out.Period, out.Gross = r.Period, r.Totals.Gross
		if err := compare(ctx, tx, r, &out); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.variance_viewed", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollRunVariance200JSONResponse{Body: out}, nil
}

// compare fills the comparison with the approved or paid run of the month before r, if any.
func compare(ctx context.Context, tx db.Tx, r api.PayrollRun, out *api.PayrollRunVariance) error {
	period, err := time.Parse("2006-01", r.Period)
	if err != nil {
		return err
	}
	var prevID openapi_types.UUID
	err = tx.QueryRow(ctx, `SELECT id FROM payroll_runs WHERE period = $1 AND kind = 'regular'
		AND status IN ('approved', 'disbursed')`,
		period.AddDate(0, -1, 0)).Scan(&prevID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	prev, err := readRun(ctx, tx, prevID)
	if err != nil {
		return err
	}
	var amounts [6]string
	var people [6]int
	if err := tx.QueryRow(ctx, varianceQuery, r.Id, prevID).Scan(&amounts[0], &people[0], &amounts[1], &people[1],
		&amounts[2], &people[2], &amounts[3], &people[3], &amounts[4], &people[4], &amounts[5], &people[5]); err != nil {
		return err
	}
	cur, err := paise(r.Totals.Gross)
	if err != nil {
		return err
	}
	was, err := paise(prev.Totals.Gross)
	if err != nil {
		return err
	}
	out.Previous = &api.PayrollRunVariancePrevious{Period: prev.Period, Gross: prev.Totals.Gross}
	out.Change = module.Ptr((cur - was).String())
	for i, kind := range []api.PayrollRunVarianceCategoryKind{api.Joiners, api.Revisions, api.Variable, api.Arrears, api.PaidDays, api.Leavers} {
		a, err := paise(amounts[i])
		if err != nil {
			return err
		}
		out.Categories = append(out.Categories, api.PayrollRunVarianceCategory{Kind: kind, People: people[i], Value: a.String()})
	}
	return nil
}
