package payroll

// Releasing a salary held in an approved or paid run (PAY-005, IMP-090), provisional rules
// under the owner's 2026-12-13 decision to go with recommended defaults:
//
//   - An approver releases (payroll.runs.approve): paying out what approval held back is an
//     approval act. Never their own salary, and never whoever computed the run (as approval).
//   - Only a held line with pay due, once, and only when the employee has a primary bank
//     account, so the payment can be made.
//   - The next bank advice export pays it in a new batch (bank_advice.go); the run's totals,
//     journal and payslips are unchanged, because the line itself was computed and taxed in
//     the month it belongs to.
//
// Migration 00033 enforces the same rules in the database.

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (h *Handlers) ReleaseHeldPayrollSalary(ctx context.Context, req api.ReleaseHeldPayrollSalaryRequestObject) (api.ReleaseHeldPayrollSalaryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.PayrollRunInputs
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsApprove); err != nil {
			return err
		}
		_, status, err := openRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if status != "approved" && status != "disbursed" {
			return module.Conflict("not_approved", "A held salary is released once the run is approved. While the run is open, remove the hold instead.")
		}
		var held, due, self, released, banked, computed bool
		err = tx.QueryRow(ctx, `SELECT l.held, l.net > 0, app.bound_user_is_employee(l.employee_id),
			coalesce((SELECT r.computed_by = app.current_user_id() FROM payroll_runs r WHERE r.id = l.run_id), false),
			EXISTS (SELECT 1 FROM payroll_hold_releases x WHERE x.run_id = l.run_id AND x.employee_id = l.employee_id),
			app.payroll_release_has_bank(l.employee_id)
			FROM payroll_run_lines l WHERE l.run_id = $1 AND l.employee_id = $2`, req.RunId, req.EmployeeId).
			Scan(&held, &due, &self, &computed, &released, &banked)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		switch {
		case self:
			return module.Refuse(httpx.Refused("own_pay", "You cannot release your own salary. Ask another approver."))
		case computed:
			return module.Refuse(httpx.Refused("maker_checker", "You computed this run, so someone else releases its held salaries."))
		case !held || !due:
			return module.Conflict("not_held", "Only a held salary with pay due can be released.")
		case released:
			return module.Conflict("already_released", "This salary has already been released. It is paid in the next bank advice batch.")
		case !banked:
			return module.Conflict("no_bank", "This employee has no primary bank account. Add one, then release the salary.")
		}
		reason := strings.TrimSpace(req.Body.Reason)
		if len(reason) < 3 {
			return module.Invalid("/reason", "required", "Say why the salary is released.")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_hold_releases (tenant_id, run_id, employee_id, reason) VALUES ($1, $2, $3, $4)`,
			b.TenantID, req.RunId, req.EmployeeId, reason); err != nil {
			return err
		}
		// KL-108 (Z-45): the employee is told; the notice carries no amount.
		if err := module.Notify(ctx, tx, module.Notice{Type: "payroll.hold_released", Employees: []string{req.EmployeeId.String()}, Email: true}); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "payroll_run.hold_released", "payroll_run", req.RunId.String()); err != nil {
			return err
		}
		out, err = readInputs(ctx, tx, req.RunId)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReleaseHeldPayrollSalary200JSONResponse{Body: out}, nil
}
