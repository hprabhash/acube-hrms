package reimbursements

// The claims export (owner decisions D-75, D-08; Reimbursements "Export claims"): the claims as
// ListPayrollReimbursements reads them (payrollClaims), kept as a private CSV export file of the
// caller's (kind payroll_reimbursements) and audited without its content. It needs
// payroll.reimbursements.export for the whole company, held by no role by default, besides the
// list's own read access.

import (
	"context"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const codeClaimsExport = "payroll.reimbursements.export"

var claimsHeader = []string{"Claim", "Employee code", "Employee", "Category", "Purpose", "Expense date", "Amount (₹)", "Status",
	"Submitted", "Approver", "Paid in", "Project"}

var claimStatusWords = map[api.ClaimStatus]string{
	api.ClaimStatusSubmitted: "Submitted", api.ClaimStatusApproved: "Approved", api.ClaimStatusVerified: "Verified",
	api.ClaimStatusRejected: "Rejected", api.ClaimStatusWithdrawn: "Withdrawn", api.ClaimStatusSentBack: "Sent back",
}

// ExportPayrollReimbursements makes the claims into a private CSV export file of the caller's.
func (h *Handlers) ExportPayrollReimbursements(ctx context.Context, _ api.ExportPayrollReimbursementsRequestObject) (api.ExportPayrollReimbursementsResponseObject, error) {
	var out api.SavedReportExport
	// The export permission for the whole company first, so a caller without it reads nothing; then
	// the list's own read check, and the export, in one transaction of the caller's.
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, codeClaimsExport); err != nil {
			return err
		}
		list, err := payrollClaims(ctx, tx, nil)
		if err != nil {
			return err
		}
		rows := make([][]string, 0, len(list.Claims))
		for _, x := range list.Claims {
			c := x.Claim
			approver, paid, project := "", "", ""
			if c.Approver != nil {
				approver = *c.Approver
			}
			if c.PaidPeriod != nil {
				paid = *c.PaidPeriod
			}
			if c.Project != nil {
				project = c.Project.Name
			}
			rows = append(rows, []string{c.Number, x.Employee.Code, x.Employee.Name, c.Type.Name, c.Purpose, c.ExpenseDate.Format(time.DateOnly), c.Value,
				claimStatusWords[c.Status], c.SubmittedAt.Format(time.DateOnly), approver, paid, project})
		}
		out, err = exports.List(ctx, tx, h.Store, b, "payroll_reimbursements", "reimbursement-claims.csv", "payroll.reimbursements_exported", claimsHeader, rows,
			map[string]any{})
		return err
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollReimbursements200JSONResponse{Body: out}, nil
}
