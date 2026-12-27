//go:build integration

package reports_test

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40d1 (owner decision D-24 (7)): both report exports make CSV (the default), an Excel workbook or a
// PDF, each a private file of the caller's with its own name and type, audited with the format.
func TestReportFileFormats(t *testing.T) {
	e, hr, _, _, _ := savedSetup(t)
	e.Grant(userID(t, e, "hr@tenant-a.example"), "reports.export")
	type export struct {
		FileID, FileName string
		Rows             int
	}
	body := func(format string) map[string]any {
		b := map[string]any{"report": "headcount", "to": "2026-12-01"}
		if format != "" {
			b["format"] = format
		}
		return b
	}
	csv := apitest.JSON[export](t, e.Do(http.MethodPost, "/api/v1/reports/exports", hr, body("")), 200)
	if csv.FileName != "headcount-2026-12-01.csv" || !strings.HasPrefix(string(e.Download(hr, csv.FileID)), "\ufeffBranch,Department,People") {
		t.Fatalf("csv: %+v", csv)
	}

	xl := apitest.JSON[export](t, e.Do(http.MethodPost, "/api/v1/reports/exports", hr, body("xlsx")), 200)
	if xl.FileName != "headcount-2026-12-01.xlsx" || xl.Rows != csv.Rows {
		t.Fatalf("xlsx: %+v", xl)
	}
	raw := e.Download(hr, xl.FileID)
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
	if !strings.Contains(sheet, "<t>Branch</t>") || !strings.Contains(sheet, "<t>Head office A</t>") || !strings.Contains(sheet, `<c r="C3"><v>2</v></c>`) {
		t.Fatalf("sheet: %s", sheet)
	}
	var ctype string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT content_type FROM files WHERE id = $1`, xl.FileID).Scan(&ctype); err != nil || ctype != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" {
		t.Fatalf("type %q %v", ctype, err)
	}

	pdf := apitest.JSON[export](t, e.Do(http.MethodPost, "/api/v1/reports/exports", hr, body("pdf")), 200)
	doc := []byte(apitest.PDFText(e.Download(hr, pdf.FileID)))
	if pdf.FileName != "headcount-2026-12-01.pdf" || !bytes.HasPrefix(doc, []byte("%PDF-1.4")) ||
		!bytes.Contains(doc, []byte("(Headcount) Tj")) || !bytes.Contains(doc, []byte("(On 1 Dec 2026) Tj")) {
		t.Fatalf("pdf: %+v", pdf)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/reports/exports", hr, body("xlsm")), 422, "not_allowed")

	// A saved report, as PDF, headed by its name.
	r := save(t, e, hr, map[string]any{"name": "Month end", "reportKey": "headcount", "period": "fixed_dates", "from": "2026-12-01", "to": "2026-12-01"})
	sp := apitest.JSON[export](t, e.Do(http.MethodPost, "/api/v1/reports/saved/"+r.ID+"/export?format=pdf", hr, nil), 200)
	if sp.FileName != "headcount-2026-12-01.pdf" || !strings.Contains(apitest.PDFText(e.Download(hr, sp.FileID)), "(Month end: Headcount) Tj") {
		t.Fatalf("saved pdf: %+v", sp)
	}
	// Audited with the format, never the figures.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'report.exported' AND details->>'format' = 'xlsx'`); n != 1 {
		t.Fatalf("%d xlsx exports audited", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'report.saved_exported' AND details->>'format' = 'pdf'`); n != 1 {
		t.Fatalf("%d saved pdf exports audited", n)
	}
}
