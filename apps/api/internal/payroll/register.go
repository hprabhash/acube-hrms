package payroll

// The salary register of an approved or paid run (PAY-010, IMP-087): every employee's line
// with its items and the employer's contributions. The register is the run's lines, so its
// totals are the run's totals. Employees left out for want of a salary are not listed.

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) GetPayrollRegister(ctx context.Context, req api.GetPayrollRegisterRequestObject) (api.GetPayrollRegisterResponseObject, error) {
	var out api.PayrollRegister
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = registerOf(ctx, tx, b, req.RunId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.register_viewed", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollRegister200JSONResponse{Body: out}, nil
}

// registerOf reads an approved or paid run's register; the caller audits: the view, or the export (Z-09b3b).
func registerOf(ctx context.Context, tx db.Tx, b db.Binding, runID openapi_types.UUID) (api.PayrollRegister, error) {
	out := api.PayrollRegister{Lines: []api.PayrollRunLineDetail{}}
	err := func() error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		r, err := readRun(ctx, tx, runID)
		if err != nil {
			return err
		}
		if r.Status != api.PayrollRunStatusApproved && r.Status != api.PayrollRunStatusDisbursed {
			return module.Conflict("not_approved", "The register is ready once the run is approved; until then its figures can change.")
		}
		out.Run = r
		lines, err := readLines(ctx, tx, runID, nil)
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
			parts, err := readParts(ctx, tx, l.Id)
			if err != nil {
				return err
			}
			d.SalaryParts = &parts
			out.Lines = append(out.Lines, d)
		}
		return nil
	}()
	return out, err
}
