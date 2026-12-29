package payroll

// Voluntary provident fund (UX-D-021; owner decision D-78 (4), 2026-12-27; migration 00282): the
// employee asks for a percentage of their basic plus DA (the wages-class earnings, uncapped), 0 to 100;
// payroll's salary managers approve or reject it, never their own; an approval starts with the
// company's month, so the regular run not yet approved deducts it; one approval a tax year.
// Provisional, for the CA to confirm; no compliance is claimed.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const vpfCols = `v.id, v.employee_id, v.percent::int, v.status, v.requested_at, v.decided_at, v.decision_reason, v.start_period`

type vpfRow struct {
	api.VpfElection
	employee openapi_types.UUID
}

func scanVPF(rows pgx.Rows) ([]vpfRow, error) {
	defer rows.Close()
	var out []vpfRow
	for rows.Next() {
		var x vpfRow
		var start *time.Time
		var status string
		if err := rows.Scan(&x.Id, &x.employee, &x.Percent, &status, &x.RequestedAt, &x.DecidedAt, &x.DecisionReason, &start); err != nil {
			return nil, err
		}
		x.Status = api.VpfStatus(status)
		if start != nil {
			x.StartPeriod = module.Ptr(month(*start))
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func readVPF(ctx context.Context, tx db.Tx, id openapi_types.UUID) (vpfRow, error) {
	rows, err := tx.Query(ctx, `SELECT `+vpfCols+` FROM employee_vpf_elections v WHERE v.id = $1`, id)
	if err != nil {
		return vpfRow{}, err
	}
	list, err := scanVPF(rows)
	if err != nil {
		return vpfRow{}, err
	}
	if len(list) == 0 {
		return vpfRow{}, module.NotFound()
	}
	return list[0], nil
}

// vpfTaxYear names the tax year (April to March) of a day by its first year.
func vpfTaxYear(d time.Time) int {
	if d.Month() < time.April {
		return d.Year() - 1
	}
	return d.Year()
}

// vpfInForce is an employee's approved percentage in force in a month, and the month it started.
func vpfInForce(ctx context.Context, tx db.Tx, emp openapi_types.UUID, period time.Time) (int, *time.Time, error) {
	var pct int
	var since time.Time
	err := tx.QueryRow(ctx, `SELECT v.percent::int, v.start_period FROM employee_vpf_elections v
		WHERE v.employee_id = $1 AND v.status = 'approved' AND v.start_period <= $2
		ORDER BY v.start_period DESC, v.decided_at DESC LIMIT 1`, emp, period).Scan(&pct, &since)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil, nil
	}
	if err != nil {
		return 0, nil, err
	}
	return pct, &since, nil
}

func monthStart(d time.Time) time.Time {
	return time.Date(d.Year(), d.Month(), 1, 0, 0, 0, 0, time.UTC)
}

func (h *Handlers) GetMyVpf(ctx context.Context, _ api.GetMyVpfRequestObject) (api.GetMyVpfResponseObject, error) {
	var out api.MyVpf
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		out, err = myVPF(ctx, tx, b)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyVpf200JSONResponse{Body: out}, nil
}

func myVPF(ctx context.Context, tx db.Tx, b db.Binding) (api.MyVpf, error) {
	out := api.MyVpf{History: []api.VpfElection{}}
	me, err := leave.OwnEmployee(ctx, tx, b)
	if err != nil {
		return out, err
	}
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return out, err
	}
	now := monthStart(today)
	out.TaxYear = vpfTaxYear(today)
	pct, since, err := vpfInForce(ctx, tx, me, now)
	if err != nil {
		return out, err
	}
	out.Percent = pct
	if since != nil {
		out.Since = module.Ptr(month(*since))
	}
	rows, err := tx.Query(ctx, `SELECT `+vpfCols+` FROM employee_vpf_elections v WHERE v.employee_id = $1
		ORDER BY v.requested_at DESC, v.id DESC`, me)
	if err != nil {
		return out, err
	}
	list, err := scanVPF(rows)
	if err != nil {
		return out, err
	}
	for i := range list {
		e := list[i].VpfElection
		out.History = append(out.History, e)
		if e.Status == api.VpfStatusApproved && e.StartPeriod != nil {
			if start, err := time.Parse("2006-01", *e.StartPeriod); err == nil && vpfTaxYear(start) == out.TaxYear {
				out.ChangedThisYear = true
			}
		}
	}
	for i := range out.History { // after the slice is complete, so the pointer is to its final array
		if out.History[i].Status == api.VpfStatusPending {
			out.Pending = &out.History[i]
		}
	}
	// The basic plus DA of the salary in force; and whether PF is deducted (the latest payslip).
	var wages *string
	if err := tx.QueryRow(ctx, `SELECT (SELECT sum(l.monthly_amount)::text FROM employee_salary_lines l
		  JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
		 WHERE l.salary_id = s.id AND c.wage_class = 'wages' AND c.kind = 'earning')
		FROM employee_salaries s WHERE s.employee_id = $1 AND s.effective_from <= $2
		ORDER BY s.effective_from DESC LIMIT 1`, me, today).Scan(&wages); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	out.WagesMonthly = wages
	if err := tx.QueryRow(ctx, `SELECT coalesce((SELECT l.pf_employee > 0 FROM payroll_run_lines l
		  JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		 WHERE l.employee_id = $1 AND r.kind = 'regular' AND r.status = 'disbursed'
		 ORDER BY r.period DESC LIMIT 1), false), app.my_pf_option()`, me).Scan(&out.PfMember, &out.PfOption); err != nil {
		return out, err
	}
	return out, nil
}

func (h *Handlers) RequestMyVpf(ctx context.Context, req api.RequestMyVpfRequestObject) (api.RequestMyVpfResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.VpfElection
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		pct := req.Body.Percent
		if pct < 0 || pct > 100 {
			return module.Invalid("/percent", "range", "Choose 0 to 100% of your basic pay.")
		}
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('employee-vpf:' || $1::text, 0))`, me); err != nil {
			return err
		}
		mine, err := myVPF(ctx, tx, b)
		if err != nil {
			return err
		}
		switch {
		case mine.Pending != nil:
			return module.Conflict("vpf_pending", "You already have a request waiting for payroll. Cancel it to ask for another.")
		case mine.ChangedThisYear:
			return module.Conflict("changed_this_year", "Voluntary PF changes once a tax year. You can ask again from April.")
		case !mine.PfMember:
			return module.Conflict("not_pf_member", "Voluntary PF goes with your PF, and no PF has been deducted from your salary yet.")
		case pct == mine.Percent:
			return module.Invalid("/percent", "same", "That is the percentage you already have.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO employee_vpf_elections (tenant_id, employee_id, percent) VALUES ($1, $2, $3) RETURNING id`,
			b.TenantID, me, pct).Scan(&id); err != nil {
			return err
		}
		x, err := readVPF(ctx, tx, id)
		if err != nil {
			return err
		}
		out = x.VpfElection
		return audit(ctx, tx, b, "vpf.requested", "vpf", id.String())
	})
	if db.SQLState(err) == "23505" { // a request made at the same moment
		err = module.Conflict("vpf_pending", "You already have a request waiting for payroll.")
	}
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RequestMyVpf201JSONResponse{Body: out, Headers: api.RequestMyVpf201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/me/vpf")}}, nil
}

func (h *Handlers) CancelMyVpf(ctx context.Context, req api.CancelMyVpfRequestObject) (api.CancelMyVpfResponseObject, error) {
	var out api.VpfElection
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		x, err := readVPF(ctx, tx, req.ElectionId)
		if err != nil {
			return err
		}
		if x.employee != me {
			return module.NotFound()
		}
		if x.Status != api.VpfStatusPending {
			return module.Conflict("not_pending", "Only a request payroll has not decided can be cancelled.")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_vpf_elections SET status = 'cancelled' WHERE id = $1`, req.ElectionId); err != nil {
			return err
		}
		if x, err = readVPF(ctx, tx, req.ElectionId); err != nil {
			return err
		}
		out = x.VpfElection
		return audit(ctx, tx, b, "vpf.cancelled", "vpf", req.ElectionId.String())
	})
	if pr, ok, err := vpfAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CancelMyVpf200JSONResponse{Body: out}, nil
}

// vpfAnswer is answer, with the database's refusals: a decided request (55000) and a second approval
// in a tax year (23505), as 409.
func vpfAnswer(ctx context.Context, err error) (problem, bool, error) {
	switch db.SQLState(err) {
	case "55000":
		err = module.Conflict("not_pending", "This request has been decided since.")
	case "23505":
		err = module.Conflict("changed_this_year", "This person's voluntary PF has already changed this tax year.")
	}
	return answer(ctx, err)
}

// ---- Payroll ----

func (h *Handlers) ListPayrollVpf(ctx context.Context, _ api.ListPayrollVpfRequestObject) (api.ListPayrollVpfResponseObject, error) {
	out := api.PayrollVpfList{Data: []api.PayrollVpfElection{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needDeclarationRead(ctx, tx); err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `(SELECT `+vpfCols+`, e.employee_code, `+personName+`, 0 AS o FROM employee_vpf_elections v
			  JOIN employees e ON e.tenant_id = v.tenant_id AND e.id = v.employee_id WHERE v.status = 'pending')
			UNION ALL
			(SELECT `+vpfCols+`, e.employee_code, `+personName+`, 1 FROM employee_vpf_elections v
			  JOIN employees e ON e.tenant_id = v.tenant_id AND e.id = v.employee_id WHERE v.status IN ('approved', 'rejected')
			  ORDER BY v.decided_at DESC LIMIT 50)
			ORDER BY o, requested_at`)
		if err != nil {
			return err
		}
		type item struct {
			x          vpfRow
			code, name string
		}
		var items []item
		for rows.Next() {
			var it item
			var start *time.Time
			var status string
			var o int
			if err := rows.Scan(&it.x.Id, &it.x.employee, &it.x.Percent, &status, &it.x.RequestedAt, &it.x.DecidedAt,
				&it.x.DecisionReason, &start, &it.code, &it.name, &o); err != nil {
				rows.Close()
				return err
			}
			it.x.Status = api.VpfStatus(status)
			if start != nil {
				it.x.StartPeriod = module.Ptr(month(*start))
			}
			items = append(items, it)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, it := range items {
			cur, _, err := vpfInForce(ctx, tx, it.x.employee, monthStart(today))
			if err != nil {
				return err
			}
			out.Data = append(out.Data, api.PayrollVpfElection{Employee: api.RunPeople{Id: it.x.employee, Code: it.code, Name: it.name},
				Election: it.x.VpfElection, Current: cur})
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollVpf200JSONResponse{Body: out}, nil
}

// decideVPF changes someone else's request: payroll's salary managers only, never their own; the
// employee is told.
func (h *Handlers) decideVPF(ctx context.Context, id openapi_types.UUID, act func(ctx context.Context, tx db.Tx) (string, error)) (api.PayrollVpfElection, error) {
	var out api.PayrollVpfElection
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		x, err := readVPF(ctx, tx, id)
		if err != nil {
			return err
		}
		var self bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, x.employee).Scan(&self); err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Forbidden())
		}
		if x.Status != api.VpfStatusPending {
			return module.Conflict("not_pending", "This request has already been decided.")
		}
		action, err := act(ctx, tx)
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: action, Employees: []string{x.employee.String()}, Email: true}); err != nil {
			return err
		}
		if x, err = readVPF(ctx, tx, id); err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		cur, _, err := vpfInForce(ctx, tx, x.employee, monthStart(today))
		if err != nil {
			return err
		}
		out = api.PayrollVpfElection{Election: x.VpfElection, Current: cur}
		if err := tx.QueryRow(ctx, `SELECT e.id, e.employee_code, `+personName+` FROM employees e WHERE e.id = $1`, x.employee).
			Scan(&out.Employee.Id, &out.Employee.Code, &out.Employee.Name); err != nil {
			return err
		}
		return audit(ctx, tx, b, action, "vpf", id.String())
	})
	return out, err
}

func (h *Handlers) ApprovePayrollVpf(ctx context.Context, req api.ApprovePayrollVpfRequestObject) (api.ApprovePayrollVpfResponseObject, error) {
	out, err := h.decideVPF(ctx, req.ElectionId, func(ctx context.Context, tx db.Tx) (string, error) {
		_, err := tx.Exec(ctx, `UPDATE employee_vpf_elections SET status = 'approved' WHERE id = $1`, req.ElectionId)
		return "vpf.approved", err
	})
	if pr, ok, err := vpfAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ApprovePayrollVpf200JSONResponse{Body: out}, nil
}

func (h *Handlers) RejectPayrollVpf(ctx context.Context, req api.RejectPayrollVpfRequestObject) (api.RejectPayrollVpfResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	reason, rerr := reasonText(req.Body.Reason)
	out, err := h.decideVPF(ctx, req.ElectionId, func(ctx context.Context, tx db.Tx) (string, error) {
		if rerr != nil {
			return "", rerr
		}
		_, err := tx.Exec(ctx, `UPDATE employee_vpf_elections SET status = 'rejected', decision_reason = $2 WHERE id = $1`, req.ElectionId, reason)
		return "vpf.rejected", err
	})
	if pr, ok, err := vpfAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RejectPayrollVpf200JSONResponse{Body: out}, nil
}

// addVPF sets each person's approved percentage in force in the run's month (regular runs).
func addVPF(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee, order []string) error {
	rows, err := tx.Query(ctx, `SELECT DISTINCT ON (v.employee_id) v.employee_id, v.percent::int FROM employee_vpf_elections v
		WHERE v.employee_id = ANY ($1::uuid[]) AND v.status = 'approved' AND v.start_period <= $2
		ORDER BY v.employee_id, v.start_period DESC, v.decided_at DESC`, order, period)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var emp openapi_types.UUID
		var pct int
		if err := rows.Scan(&emp, &pct); err != nil {
			return err
		}
		if e := people[emp.String()]; e != nil {
			e.VPFPercent = pct
		}
	}
	return rows.Err()
}
