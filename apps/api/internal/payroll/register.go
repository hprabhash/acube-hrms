package payroll

// The salary register of an approved or paid run (PAY-010, IMP-087): every employee's line
// with its items and the employer's contributions. The register is the run's lines, so its
// totals are the run's totals. Employees left out for want of a salary are not listed.

import (
	"context"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) GetPayrollRegister(ctx context.Context, req api.GetPayrollRegisterRequestObject) (api.GetPayrollRegisterResponseObject, error) {
	out := api.PayrollRegister{Lines: []api.PayrollRunLineDetail{}}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		r, err := readRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if r.Status != api.PayrollRunStatusApproved && r.Status != api.PayrollRunStatusDisbursed {
			return module.Conflict("not_approved", "The register is ready once the run is approved; until then its figures can change.")
		}
		out.Run = r
		lines, err := readLines(ctx, tx, req.RunId, nil)
		if err != nil {
			return err
		}
		for _, x := range lines {
			l := x.line
			if l.Problem != nil && *l.Problem == api.PayrollRunLineProblemNoSalary {
				continue
			}
			d := api.PayrollRunLineDetail{Id: l.Id, Employee: l.Employee, Branch: l.Branch, PeriodDays: l.PeriodDays,
				PaidDays: l.PaidDays, LopDays: l.LopDays, Gross: l.Gross, Epf: l.Epf, Esi: l.Esi, Pt: l.Pt, Lwf: l.Lwf, Tds: l.Tds,
				OtherDeductions: l.OtherDeductions, Deductions: l.Deductions, Net: l.Net, Held: l.Held,
				Taxable: x.taxable, ProjectedTaxable: x.project,
				Flags: make([]api.PayrollRunLineDetailFlags, 0, len(l.Flags))}
			for _, f := range l.Flags {
				d.Flags = append(d.Flags, api.PayrollRunLineDetailFlags(f))
			}
			if l.Problem != nil {
				d.Problem = module.Ptr(api.PayrollRunLineDetailProblem(*l.Problem))
			}
			d.Employer.Epf, d.Employer.Eps, d.Employer.Edli = x.employer[0], x.employer[1], x.employer[2]
			d.Employer.PfAdmin, d.Employer.Esi, d.Employer.Lwf = x.employer[3], x.employer[4], x.employer[5]
			if d.Items, err = readItems(ctx, tx, l.Id); err != nil {
				return err
			}
			out.Lines = append(out.Lines, d)
		}
		return audit(ctx, tx, b, "payroll_run.register_viewed", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollRegister200JSONResponse{Body: out}, nil
}
