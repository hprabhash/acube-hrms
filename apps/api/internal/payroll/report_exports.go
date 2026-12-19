package payroll

// The payroll tables' exports (Z-09b3b, owner decision D-08; KL-27): the register, the journal
// and the payroll reports, made here from what their views read, kept as private export files of
// the exporter's (app.record_export, kind payroll_report) and audited without their figures.

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strconv"

	"github.com/google/uuid"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const codeReportsExport = "payroll.reports.export"

// taxYearName is "2026-27" for the tax year starting in April 2026.
func taxYearName(y int) string { return fmt.Sprintf("%d-%02d", y, (y+1)%100) }

// ExportPayrollReport makes one payroll table into a private CSV export file of the caller's.
func (h *Handlers) ExportPayrollReport(ctx context.Context, req api.ExportPayrollReportRequestObject) (api.ExportPayrollReportResponseObject, error) {
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// D-08: exporting needs its own permission, never only reading payroll; the table's
		// reader (registerOf and the rest) then checks its own read access.
		if err := needAll(ctx, tx, codeReportsExport); err != nil {
			return err
		}
		name, content, params, err := payrollTable(ctx, tx, b, *req.Body)
		if err != nil {
			return err
		}
		rows := bytes.Count(content, []byte("\r\n")) - 1
		outcome, m, err := exports.Record(ctx, tx, h.Store, b.TenantID, "payroll_report", name, "text/csv", content, rows, params)
		if errors.Is(err, storage.ErrUnavailable) {
			return module.Refuse(httpx.Unavailable())
		}
		if err != nil {
			return err
		}
		if err := exports.Refusal(outcome, "rows"); err != nil {
			return err
		}
		out = api.SavedReportExport{ExportId: uuid.MustParse(m.ExportID), FileId: uuid.MustParse(m.FileID), FileName: exports.SafeName(name),
			Rows: rows, ExpiresAt: m.ExpiresAt}
		// Which table, for what, and how many lines: never the figures.
		details := map[string]string{"rows": strconv.Itoa(rows), "exportId": m.ExportID}
		for k, v := range params {
			details[k] = fmt.Sprint(v)
		}
		return db.RecordAuditDetails(ctx, tx, b, "payroll.report_exported", "export", m.ExportID, httpx.RequestIDFrom(ctx), details)
	}))
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollReport200JSONResponse{Body: out}, nil
}

// payrollTable reads the table the request names, as its view would, and lays it out as CSV,
// with the file's name and the export's parameters (no figure among them).
func payrollTable(ctx context.Context, tx db.Tx, b db.Binding, body api.PayrollReportExportRequest) (string, []byte, map[string]any, error) {
	params := map[string]any{"report": string(body.Report)}
	switch body.Report {
	case api.PayrollReportExportRequestReportRegister, api.PayrollReportExportRequestReportJournal:
		if body.RunId == nil {
			return "", nil, nil, module.Invalid("/runId", "required", "Choose a payroll run.")
		}
		reg, err := registerOf(ctx, tx, b, *body.RunId)
		if err != nil {
			return "", nil, nil, err
		}
		params["runId"] = body.RunId.String()
		layout := registerCSV
		if body.Report == api.PayrollReportExportRequestReportJournal {
			layout = journalCSV
		}
		content, err := layout(reg)
		return "payroll-" + string(body.Report) + "-" + fileStem(reg.Run.Period, reg.Run.Label) + ".csv", content, params, err
	case api.PayrollReportExportRequestReportDepartmentCost:
		if body.Period == nil {
			return "", nil, nil, module.Invalid("/period", "required", "Choose a month.")
		}
		r, err := departmentCostOf(ctx, tx, b, *body.Period)
		if err != nil {
			return "", nil, nil, err
		}
		params["period"] = *body.Period
		return "payroll-department-cost-" + r.Period + ".csv", departmentCostCSV(r), params, nil
	case api.PayrollReportExportRequestReportSalaryStructure:
		r, err := salaryStructureOf(ctx, tx, b)
		if err != nil {
			return "", nil, nil, err
		}
		content, err := structureCSV(r)
		return "payroll-salary-structure-" + r.AsOf.Format("2006-01-02") + ".csv", content, params, err
	case api.PayrollReportExportRequestReportYearToDate:
		if body.EmployeeId == nil {
			return "", nil, nil, module.Invalid("/employeeId", "required", "Choose an employee.")
		}
		if body.TaxYear == nil {
			return "", nil, nil, module.Invalid("/taxYear", "required", "Choose a tax year.")
		}
		r, err := yearToDateOf(ctx, tx, b, *body.EmployeeId, *body.TaxYear)
		if err != nil {
			return "", nil, nil, err
		}
		params["employeeId"], params["taxYear"] = body.EmployeeId.String(), *body.TaxYear
		content, err := yearToDateCSV(r)
		return "payroll-year-to-date-" + r.Employee.Code + "-" + taxYearName(r.TaxYear) + ".csv", content, params, err
	case api.PayrollReportExportRequestReportTaxDeclarations:
		r, err := taxDeclarationsOf(ctx, tx, b, body.TaxYear)
		if err != nil {
			return "", nil, nil, err
		}
		params["taxYear"] = r.TaxYear
		content, err := declarationsCSV(r)
		return "payroll-tax-declarations-" + taxYearName(r.TaxYear) + ".csv", content, params, err
	case api.PayrollReportExportRequestReportGratuity:
		r, err := gratuityOf(ctx, tx, b, body.AsOf)
		if err != nil {
			return "", nil, nil, err
		}
		params["asOf"] = r.AsOf.Format("2006-01-02")
		return "payroll-gratuity-" + r.AsOf.Format("2006-01-02") + ".csv", gratuityCSV(r), params, nil
	}
	return "", nil, nil, module.Invalid("/report", "invalid", "Choose a payroll table.")
}
