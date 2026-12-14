package payroll

// Employees' own payslips (PAY-008; IMP-080): their line in every run marked paid. The
// database already limits an employee to their own lines once a run is disbursed (00030);
// these queries also filter on the caller's employee record, so a payroll user's own
// payslips are theirs alone. No PDF yet: the design's PAN-password PDF waits for the privacy
// review (NFP-06) and a PAN field.

import (
	"context"
	"strconv"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) ListMyPayslips(ctx context.Context, _ api.ListMyPayslipsRequestObject) (api.ListMyPayslipsResponseObject, error) {
	out := api.PayslipList{Data: []api.PayslipSummary{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT l.id, r.kind, r.label, to_char(r.period, 'YYYY-MM'), r.pay_date, l.gross::text, l.deductions::text,
			l.net::text, l.tds::text, l.held
			FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status = 'disbursed' AND l.error IS DISTINCT FROM 'no_salary'
			ORDER BY r.period DESC, r.pay_date DESC, r.kind DESC`, me)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p api.PayslipSummary
			var pay time.Time
			var kind string
			if err := rows.Scan(&p.LineId, &kind, &p.Label, &p.Period, &pay, &p.Gross, &p.Deductions, &p.Net, &p.Tds, &p.Held); err != nil {
				return err
			}
			p.PayDate, p.Kind = openapi_types.Date{Time: pay}, api.PayrollRunKind(kind)
			out.Data = append(out.Data, p)
		}
		return rows.Err()
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyPayslips200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetMyPayslip(ctx context.Context, req api.GetMyPayslipRequestObject) (api.GetMyPayslipResponseObject, error) {
	var out api.Payslip
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var pay time.Time
		var paid, lop, kind string
		rows, err := tx.Query(ctx, `SELECT l.id, r.kind, r.label, to_char(r.period, 'YYYY-MM'), r.pay_date, e.id, e.employee_code, `+personName+`, br.name,
			l.period_days, l.paid_days::text, l.lop_days::text, l.gross::text, l.deductions::text, l.net::text, l.tds::text, l.held,
			l.taxable::text, l.projected_taxable::text, l.pf_employer_epf::text, l.pf_eps::text, l.pf_edli::text,
			l.esi_employer::text, l.lwf_employer::text, '•••••' || l.pan_last5
			FROM payroll_run_lines l
			JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
			LEFT JOIN LATERAL (SELECT bb.name FROM employee_positions p JOIN branches bb ON bb.tenant_id = p.tenant_id AND bb.id = p.branch_id
			    WHERE p.tenant_id = l.tenant_id AND p.employee_id = l.employee_id
			      AND p.effective_from <= (r.period + interval '1 month - 1 day')::date
			    ORDER BY p.effective_from DESC LIMIT 1) br ON true
			WHERE l.id = $1 AND l.employee_id = $2 AND r.status = 'disbursed' AND l.error IS DISTINCT FROM 'no_salary'`, req.LineId, me)
		if err != nil {
			return err
		}
		found := false
		for rows.Next() {
			found = true
			if err := rows.Scan(&out.LineId, &kind, &out.Label, &out.Period, &pay, &out.Employee.Id, &out.Employee.Code, &out.Employee.Name, &out.Branch,
				&out.PeriodDays, &paid, &lop, &out.Gross, &out.Deductions, &out.Net, &out.Tds, &out.Held, &out.Taxable,
				&out.ProjectedTaxable, &out.Employer.Epf, &out.Employer.Eps, &out.Employer.Edli, &out.Employer.Esi, &out.Employer.Lwf, &out.Pan); err != nil {
				rows.Close()
				return err
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if !found {
			return module.NotFound()
		}
		out.PayDate, out.Kind = openapi_types.Date{Time: pay}, api.PayrollRunKind(kind)
		p, err := strconv.ParseFloat(paid, 32)
		if err != nil {
			return err
		}
		o, err := strconv.ParseFloat(lop, 32)
		if err != nil {
			return err
		}
		out.PaidDays, out.LopDays = float32(p), float32(o)
		out.Items, err = readItems(ctx, tx, out.LineId)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyPayslip200JSONResponse{Body: out}, nil
}
