//go:build integration

package payroll_test

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-031 (D-79): a payroll table as an Excel workbook or an A4 PDF, the same table as its CSV,
// headed by the table's name and what it is for; the format is audited, never the figures.
func TestPayrollReportExportFormats(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	ex := "/api/v1/payroll/reports/exports"
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)
	repID := e.User(apitest.TenantA, "rep@tenant-a.example", "Report person")
	e.Grant(repID, "payroll.reports.export", "payroll.runs.view")
	rep := e.SignIn("rep@tenant-a.example")
	register := func(format string) map[string]any {
		b := map[string]any{"report": "register", "runId": run.ID}
		if format != "" {
			b["format"] = format
		}
		return b
	}

	csv := apitest.JSON[payrollExport](t, e.Do(http.MethodPost, ex, rep, register("csv")), 200)
	if csv.FileName != "payroll-register-2026-11.csv" {
		t.Fatalf("csv: %+v", csv)
	}

	xl := apitest.JSON[payrollExport](t, e.Do(http.MethodPost, ex, rep, register("xlsx")), 200)
	if xl.FileName != "payroll-register-2026-11.xlsx" || xl.Rows != csv.Rows {
		t.Fatalf("xlsx: %+v, csv rows %d", xl, csv.Rows)
	}
	raw := e.Download(rep, xl.FileID)
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatalf("not a workbook: %v", err)
	}
	var sheet string
	for _, f := range z.File {
		if f.Name == "xl/worksheets/sheet1.xml" {
			r, _ := f.Open()
			b, _ := io.ReadAll(r)
			sheet = string(b)
		}
	}
	if !strings.Contains(sheet, "<t>Employee code</t>") || !strings.Contains(sheet, "<t>Asha A</t>") || !strings.Contains(sheet, "<t>Total (") {
		t.Fatalf("sheet has no header, employee or total line: %s", sheet[:min(len(sheet), 2000)])
	}

	pdf := apitest.JSON[payrollExport](t, e.Do(http.MethodPost, ex, rep, register("pdf")), 200)
	doc := []byte(apitest.PDFText(e.Download(rep, pdf.FileID)))
	if pdf.FileName != "payroll-register-2026-11.pdf" || pdf.Rows != csv.Rows || !bytes.HasPrefix(doc, []byte("%PDF-1.4")) ||
		!bytes.Contains(doc, []byte("(Payroll register) Tj")) || !bytes.Contains(doc, []byte("(November 2026) Tj")) {
		t.Fatalf("pdf: %+v", pdf)
	}
	apitest.Status(t, e.Do(http.MethodPost, ex, rep, register("xlsm")), 422, "an unknown format")

	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.report_exported' AND details->>'format' = 'pdf'`); n != 1 {
		t.Fatalf("%d pdf exports audited with the format", n)
	}
}
