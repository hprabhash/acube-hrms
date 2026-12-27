package payroll

// The payroll tables' exports (Z-09b3b, owner decision D-08; KL-27): the register, the journal
// and the payroll reports, made here from what their views read, kept as private export files of
// the exporter's (app.record_export, kind payroll_report) and audited without their figures.

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/tablefile"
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
		tb, err := payrollTable(ctx, tx, b, *req.Body)
		if err != nil {
			return err
		}
		name, contentType, content := tb.name, "text/csv", tb.content
		rows := bytes.Count(content, []byte("\r\n")) - 1
		// UX-D-031 (D-79): the same table as an Excel workbook or an A4 PDF, read back from its CSV.
		format := ""
		if req.Body.Format != nil {
			format = string(*req.Body.Format)
		}
		if format == "xlsx" || format == "pdf" {
			header, body, err := csvTable(content)
			if err != nil {
				return err
			}
			name, contentType, content = tablefile.File(format, name, tb.title, tb.period, header, body, time.Now().UTC())
			rows = len(body)
			tb.params["format"] = format
		}
		params := tb.params
		outcome, m, err := exports.Record(ctx, tx, h.Store, b.TenantID, "payroll_report", name, contentType, content, rows, params)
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

// payrollFile is a payroll table laid out as CSV, with the file's name, the table's title and what
// it is for (a PDF's heading lines), and the export's parameters (no figure among them).
type payrollFile struct {
	name, title, period string
	content             []byte
	params              map[string]any
}

// csvTable reads a table's CSV (a byte order mark first, CRLF lines) back into its header and rows.
func csvTable(content []byte) ([]string, [][]string, error) {
	r := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(content, []byte("\ufeff"))))
	r.FieldsPerRecord = -1
	all, err := r.ReadAll()
	if err != nil || len(all) == 0 {
		return nil, nil, fmt.Errorf("payroll: reading back the table: %w", err)
	}
	return all[0], all[1:], nil
}

// monthWords is "November 2026" for "2026-11".
func monthWords(period string) string {
	m, err := time.Parse("2006-01", period)
	if err != nil {
		return period
	}
	return m.Format("January 2006")
}

// payrollTable reads the table the request names, as its view would, and lays it out as CSV.
func payrollTable(ctx context.Context, tx db.Tx, b db.Binding, body api.PayrollReportExportRequest) (payrollFile, error) {
	params := map[string]any{"report": string(body.Report)}
	file := func(name, title, period string, content []byte, err error) (payrollFile, error) {
		return payrollFile{name: name, title: title, period: period, content: content, params: params}, err
	}
	none := payrollFile{}
	switch body.Report {
	case api.PayrollReportExportRequestReportRegister, api.PayrollReportExportRequestReportJournal:
		if body.RunId == nil {
			return none, module.Invalid("/runId", "required", "Choose a payroll run.")
		}
		reg, err := registerOf(ctx, tx, b, *body.RunId)
		if err != nil {
			return none, err
		}
		params["runId"] = body.RunId.String()
		layout := registerCSV
		if body.Report == api.PayrollReportExportRequestReportJournal {
			layout = journalCSV
		}
		content, err := layout(reg)
		title, period := "Payroll register", monthWords(reg.Run.Period)
		if body.Report == api.PayrollReportExportRequestReportJournal {
			title = "Payroll journal"
		}
		if reg.Run.Label != nil {
			period = *reg.Run.Label + " · " + period
		}
		return file("payroll-"+string(body.Report)+"-"+fileStem(reg.Run.Period, reg.Run.Label)+".csv", title, period, content, err)
	case api.PayrollReportExportRequestReportDepartmentCost:
		if body.Period == nil {
			return none, module.Invalid("/period", "required", "Choose a month.")
		}
		r, err := departmentCostOf(ctx, tx, b, *body.Period)
		if err != nil {
			return none, err
		}
		params["period"] = *body.Period
		return file("payroll-department-cost-"+r.Period+".csv", "Cost by department", monthWords(r.Period), departmentCostCSV(r), nil)
	case api.PayrollReportExportRequestReportSalaryStructure:
		r, err := salaryStructureOf(ctx, tx, b)
		if err != nil {
			return none, err
		}
		content, err := structureCSV(r)
		return file("payroll-salary-structure-"+r.AsOf.Format("2006-01-02")+".csv", "Salary structure", "As of "+r.AsOf.Format("2 Jan 2006"), content, err)
	case api.PayrollReportExportRequestReportYearToDate:
		if body.EmployeeId == nil {
			return none, module.Invalid("/employeeId", "required", "Choose an employee.")
		}
		if body.TaxYear == nil {
			return none, module.Invalid("/taxYear", "required", "Choose a tax year.")
		}
		r, err := yearToDateOf(ctx, tx, b, *body.EmployeeId, *body.TaxYear)
		if err != nil {
			return none, err
		}
		params["employeeId"], params["taxYear"] = body.EmployeeId.String(), *body.TaxYear
		content, err := yearToDateCSV(r)
		return file("payroll-year-to-date-"+r.Employee.Code+"-"+taxYearName(r.TaxYear)+".csv", "Year to date", r.Employee.Code+" · tax year "+taxYearName(r.TaxYear), content, err)
	case api.PayrollReportExportRequestReportTaxDeclarations:
		r, err := taxDeclarationsOf(ctx, tx, b, body.TaxYear)
		if err != nil {
			return none, err
		}
		params["taxYear"] = r.TaxYear
		content, err := declarationsCSV(r)
		return file("payroll-tax-declarations-"+taxYearName(r.TaxYear)+".csv", "Tax declarations", "Tax year "+taxYearName(r.TaxYear), content, err)
	case api.PayrollReportExportRequestReportGratuity:
		r, err := gratuityOf(ctx, tx, b, body.AsOf)
		if err != nil {
			return none, err
		}
		params["asOf"] = r.AsOf.Format("2006-01-02")
		return file("payroll-gratuity-"+r.AsOf.Format("2006-01-02")+".csv", "Gratuity", "As of "+r.AsOf.Format("2 Jan 2006"), gratuityCSV(r), nil)
	}
	return none, module.Invalid("/report", "invalid", "Choose a payroll table.")
}
