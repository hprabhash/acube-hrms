package projects

// Billing rates (BR-PRJ-001): hourly, effective-dated, per billable assignment on a billable
// project. Only all-scope holders of projects.billing.view read them and of
// projects.billing.manage set them; the database enforces the same (00022).

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// inForce: the rate r is in force on $2 (effective_to exclusive).
const inForce = `r.effective_from <= $2 AND (r.effective_to IS NULL OR r.effective_to > $2)`

// assignmentOnDate: the assignment a is in force on $2 (end date inclusive).
const assignmentOnDate = `a.start_date <= $2 AND (a.end_date IS NULL OR a.end_date >= $2)`

func (h *Handlers) ListProjectRatesOn(ctx context.Context, req api.ListProjectRatesOnRequestObject) (api.ListProjectRatesOnResponseObject, error) {
	out := api.ProjectRateList{Data: []api.ProjectRateLine{}, OnDate: req.Params.OnDate}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, billingView); err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM projects WHERE id = $1`, req.ProjectId).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return module.NotFound()
		}
		rows, err := tx.Query(ctx, `SELECT a.id, m.id, m.employee_code, `+personName+`, r.hourly_rate::text, r.currency
			FROM project_assignments a JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
			JOIN employees m ON m.tenant_id = a.tenant_id AND m.id = a.employee_id
			LEFT JOIN project_assignment_rates r ON r.tenant_id = a.tenant_id AND r.project_assignment_id = a.id AND `+inForce+`
			WHERE a.project_id = $1 AND p.billable AND a.billable AND `+assignmentOnDate+`
			ORDER BY m.employee_code, a.id`, req.ProjectId, req.Params.OnDate.Time)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var l api.ProjectRateLine
			var amount, currency *string
			if err := rows.Scan(&l.AssignmentId, &l.Employee.Id, &l.Employee.EmployeeCode, &l.Employee.DisplayName, &amount, &currency); err != nil {
				return err
			}
			if amount != nil {
				l.HourlyRate = &api.Money{Amount: *amount, Currency: *currency}
			}
			out.Data = append(out.Data, l)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListProjectRatesOn200JSONResponse{Body: out}, nil
}

const rateCols = `id, effective_from, effective_to, hourly_rate::text, currency`

func scanRate(row pgx.Row) (api.AssignmentRate, error) {
	var r api.AssignmentRate
	var from time.Time
	var to *time.Time
	err := row.Scan(&r.Id, &from, &to, &r.HourlyRate.Amount, &r.HourlyRate.Currency)
	r.EffectiveFrom, r.EffectiveTo = openapi_types.Date{Time: from}, apiDate(to)
	return r, err
}

// assignmentOf: the assignment belongs to the project in the caller's company (else 404);
// it answers whether both are billable. lock holds the assignment until the transaction ends.
func assignmentOf(ctx context.Context, tx db.Tx, project, assignment openapi_types.UUID, lock bool) (bool, error) {
	q := `SELECT a.billable AND p.billable FROM project_assignments a JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
		WHERE a.id = $1 AND a.project_id = $2`
	if lock {
		q += ` FOR NO KEY UPDATE OF a`
	}
	var billable bool
	err := tx.QueryRow(ctx, q, assignment, project).Scan(&billable)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, module.NotFound()
	}
	return billable, err
}

func (h *Handlers) ListAssignmentRates(ctx context.Context, req api.ListAssignmentRatesRequestObject) (api.ListAssignmentRatesResponseObject, error) {
	out := api.AssignmentRateList{Data: []api.AssignmentRate{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, billingView); err != nil {
			return err
		}
		if _, err := assignmentOf(ctx, tx, req.ProjectId, req.AssignmentId, false); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+rateCols+` FROM project_assignment_rates WHERE project_assignment_id = $1 ORDER BY effective_from DESC, id`, req.AssignmentId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			r, err := scanRate(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, r)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListAssignmentRates200JSONResponse{Body: out}, nil
}

// SetAssignmentRate adds a rate from a date and ends the open rate on that date. A date on or
// before the open rate's start, or one overlapping later rates, is a 409; so is a
// non-billable assignment or project.
func (h *Handlers) SetAssignmentRate(ctx context.Context, req api.SetAssignmentRateRequestObject) (api.SetAssignmentRateResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := req.Body
	var r api.AssignmentRate
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, billingManage); err != nil {
			return err
		}
		billable, err := assignmentOf(ctx, tx, req.ProjectId, req.AssignmentId, true)
		if err != nil {
			return err
		}
		amount, aerr := strconv.ParseFloat(in.HourlyRate.Amount, 64)
		if !amountRE.MatchString(in.HourlyRate.Amount) || aerr != nil || amount <= 0 {
			return module.Invalid("/hourlyRate/amount", "invalid", "Enter a rate above 0, with up to 2 decimal places.")
		}
		if !currRE.MatchString(in.HourlyRate.Currency) {
			return module.Invalid("/hourlyRate/currency", "invalid", "Enter a 3-letter currency code, such as INR.")
		}
		if !billable {
			return module.Conflict("not_billable", "Rates are set only on billable assignments of billable projects")
		}
		from := in.EffectiveFrom.Time
		var openID openapi_types.UUID
		var openFrom time.Time
		err = tx.QueryRow(ctx, `SELECT id, effective_from FROM project_assignment_rates WHERE project_assignment_id = $1 AND effective_to IS NULL FOR UPDATE`,
			req.AssignmentId).Scan(&openID, &openFrom)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return err
		case !openFrom.Before(from):
			return module.Conflict("overlapping_rate", "A rate already starts on or after this date")
		default:
			if _, err := tx.Exec(ctx, `UPDATE project_assignment_rates SET effective_to = $2 WHERE id = $1`, openID, from); err != nil {
				return err
			}
		}
		r, err = scanRate(tx.QueryRow(ctx, `INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency, created_by_user_id)
			VALUES ($1, $2, $3, $4::numeric, $5, $6) RETURNING `+rateCols, b.TenantID, req.AssignmentId, from, in.HourlyRate.Amount, in.HourlyRate.Currency, b.UserID))
		if db.SQLState(err) == stateExclusion {
			return module.Conflict("overlapping_rate", "A rate already covers some of these dates")
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "project.billing_rate_set", "project_assignment", req.AssignmentId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetAssignmentRate201JSONResponse{Body: r, Headers: api.SetAssignmentRate201ResponseHeaders{
		Location: module.Location("/projects/%s/assignments/%s/billing/rates", req.ProjectId, req.AssignmentId)}}, nil
}

// on1 rewrites a date condition written for $2 to use $1.
func on1(cond string) string { return strings.ReplaceAll(cond, "$2", "$1") }

func (h *Handlers) ListAssignmentsWithoutRate(ctx context.Context, req api.ListAssignmentsWithoutRateRequestObject) (api.ListAssignmentsWithoutRateResponseObject, error) {
	out := api.MissingRateList{Data: []api.MissingRate{}, OnDate: req.Params.OnDate}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, billingView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT a.id, a.employee_id, a.project_id
			FROM project_assignments a JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
			WHERE p.billable AND a.billable AND `+on1(assignmentOnDate)+`
			  AND NOT EXISTS (SELECT 1 FROM project_assignment_rates r WHERE r.tenant_id = a.tenant_id AND r.project_assignment_id = a.id AND `+on1(inForce)+`)
			ORDER BY p.code, a.start_date, a.id`, req.Params.OnDate.Time)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m api.MissingRate
			if err := rows.Scan(&m.AssignmentId, &m.EmployeeId, &m.ProjectId); err != nil {
				return err
			}
			out.Data = append(out.Data, m)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListAssignmentsWithoutRate200JSONResponse{Body: out}, nil
}
