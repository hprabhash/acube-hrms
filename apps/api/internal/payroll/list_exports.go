package payroll

// The payroll list exports (owner decisions D-75, D-08): the tax year's declarations for TDS
// (Declarations "Export for TDS") and the loan recovery schedule (Loans "Export recovery
// schedule"), each as its list returns it to the caller, kept as a private CSV export file of the
// caller's and audited without its content. Each needs its own permission for the whole company,
// held by no role by default, besides the list's own read access.

import (
	"context"
	"errors"
	"fmt"
	"strconv"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const (
	codeDeclarationsExport = "payroll.declarations.export"
	codeLoansExport        = "payroll.loans.export"
)

var declarationsHeader = []string{"Employee code", "Employee", "Status", "Regime", "Declared (₹)", "Last updated"}

var loanScheduleHeader = []string{"Loan", "Employee code", "Employee", "Kind", "Instalment no.", "Period", "Opening (₹)", "Principal (₹)",
	"Interest (₹)", "Instalment (₹)", "Closing (₹)"}

var declarationStatusWords = map[api.TaxDeclarationListItemStatus]string{
	api.TaxDeclarationListItemStatusNotStarted: "Not started", api.TaxDeclarationListItemStatusDraft: "Draft",
	api.TaxDeclarationListItemStatusSubmitted: "Submitted",
}

var regimeWords = map[api.TaxRegime]string{api.TaxRegimeNew: "New", api.TaxRegimeOld: "Old"}

var loanKindWords = map[api.LoanKind]string{api.LoanKindLoan: "Loan", api.LoanKindAdvance: "Salary advance"}

// listExport reads a list and records it as a list export in one transaction of the caller's:
// code for the whole company first, so a caller without it reads nothing, then the list's own read
// check (in read), then the export, which app.record_export checks again.
func (h *Handlers) listExport(ctx context.Context, code, kind, action string,
	read func(ctx context.Context, tx db.Tx) (name string, header []string, rows [][]string, params map[string]any, err error)) (api.SavedReportExport, error) {
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, code); err != nil {
			return err
		}
		name, header, rows, params, err := read(ctx, tx)
		if err != nil {
			return err
		}
		out, err = exports.List(ctx, tx, h.Store, b, kind, name, action, header, rows, params)
		return err
	}))
	return out, err
}

// ExportTaxDeclarations makes the tax year's declarations into a private CSV export file of the caller's.
func (h *Handlers) ExportTaxDeclarations(ctx context.Context, req api.ExportTaxDeclarationsRequestObject) (api.ExportTaxDeclarationsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	out, err := h.listExport(ctx, codeDeclarationsExport, "tax_declarations", "payroll.declarations_exported",
		func(ctx context.Context, tx db.Tx) (string, []string, [][]string, map[string]any, error) {
			list, err := taxDeclarationList(ctx, tx, req.Body.TaxYear)
			if err != nil {
				return "", nil, nil, nil, err
			}
			rows := make([][]string, 0, len(list.Data))
			for _, d := range list.Data {
				regime, updated := "", ""
				if d.Regime != nil {
					regime = regimeWords[*d.Regime]
				}
				if d.UpdatedAt != nil {
					updated = d.UpdatedAt.Format("2006-01-02")
				}
				rows = append(rows, []string{d.Employee.Code, d.Employee.Name, declarationStatusWords[d.Status], regime, d.Declared, updated})
			}
			label := fmt.Sprintf("%d-%02d", list.TaxYear, (list.TaxYear+1)%100)
			return "tax-declarations-" + label + ".csv", declarationsHeader, rows, map[string]any{"taxYear": list.TaxYear}, nil
		})
	if p, ok, err := declAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportTaxDeclarations200JSONResponse{Body: out}, nil
}

// ExportLoanRecoverySchedule makes the active loans' recovery schedules into a private CSV export
// file of the caller's: a row per instalment of each loan or advance being recovered.
func (h *Handlers) ExportLoanRecoverySchedule(ctx context.Context, _ api.ExportLoanRecoveryScheduleRequestObject) (api.ExportLoanRecoveryScheduleResponseObject, error) {
	out, err := h.listExport(ctx, codeLoansExport, "loan_schedule", "payroll.loans_exported",
		func(ctx context.Context, tx db.Tx) (string, []string, [][]string, map[string]any, error) {
			list, err := payrollLoans(ctx, tx)
			if err != nil {
				return "", nil, nil, nil, err
			}
			rows := [][]string{}
			for _, l := range list.Active {
				for _, s := range l.Loan.Schedule {
					period := ""
					if s.Period != nil {
						period = *s.Period
					}
					rows = append(rows, []string{l.Loan.Number, l.Employee.Code, l.Employee.Name, loanKindWords[l.Loan.Kind], strconv.Itoa(s.Month), period,
						s.Opening, s.Principal, s.Interest, s.Instalment, s.Closing})
				}
			}
			return "loan-recovery-schedule.csv", loanScheduleHeader, rows, map[string]any{"loans": len(list.Active)}, nil
		})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportLoanRecoverySchedule200JSONResponse{Body: out}, nil
}
