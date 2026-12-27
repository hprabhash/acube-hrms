//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-014 (owner decision D-81 (4)): payroll issues an employee's Form 16 / Form 130 part, the income-
// tax portal's signed PDF; the employee is told and downloads their own; issuing again replaces the
// part; nobody else reads it; never a draft. Fictional data.
func TestTaxCertificates(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "1200000.00")
	type file struct{ ID, Purpose, OriginalName string }
	type cert struct {
		ID, Form, Part string
		TaxYear        int
		File           file
	}
	type row struct {
		Employee     struct{ ID, Code, Name string }
		Certificates []cert
	}
	type yearList struct {
		TaxYear int
		Form    string
		Parts   []string
		Data    []row
	}
	issue := func(s apitest.Session, part, fileID string, year int) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/payroll/tax-certificates", s, map[string]any{"employeeId": asha, "taxYear": year, "part": part, "fileId": fileID})
	}

	// Only payroll for all branches uploads a certificate.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", a, map[string]any{"purpose": "tax_certificate", "originalName": "A.pdf",
		"contentType": "application/pdf", "sizeBytes": 10, "checksumSha256": apitest.Checksum([]byte("0123456789"))}), 403, "an employee")
	partA := e.UploadFor(pay, "tax_certificate", "ABCDE1234F_2027-28.pdf", "application/pdf", apitest.SamplePDF("Part A"))

	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
		VALUES ($1, $2, decode(repeat('00', 16), 'hex'), '1234A', 'operative')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)

	// Not paid in the year yet: nothing to certify.
	problem(t, issue(pay, "A", partA, 2026), 409, "not_paid")
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/compute", pay, nil), 200, "computed")
	problem(t, issue(pay, "A", partA, 2026), 409, "not_paid")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/approve", chk, nil), 200, "approved")

	// The year's list: everyone paid, the form's parts, nothing issued.
	yl := apitest.JSON[yearList](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-certificates?taxYear=2026", pay, nil), 200)
	if yl.Form != "form130" || len(yl.Parts) != 3 || len(yl.Data) < 2 {
		t.Fatalf("2026-27 is Form 130 with parts A to C: %+v", yl)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-certificates?taxYear=2026", fin, nil), 403, "run readers do not issue")
	apitest.Status(t, issue(fin, "A", partA, 2026), 403, "nor issue")
	apitest.Status(t, issue(a, "A", partA, 2026), 403, "nor the employee")
	if l := apitest.JSON[yearList](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-certificates?taxYear=2025", pay, nil), 200); l.Form != "form16" || len(l.Parts) != 2 || len(l.Data) != 0 {
		t.Fatalf("2025-26 is Form 16 with parts A and B, nobody paid here: %+v", l)
	}

	// Issued: the employee is told and lists it; the file opens for them.
	c := apitest.JSON[cert](t, issue(pay, "A", partA, 2026), 201)
	if c.Form != "form130" || c.Part != "A" || c.TaxYear != 2026 || c.File.ID != partA || c.File.Purpose != "tax_certificate" {
		t.Fatalf("issued: %+v", c)
	}
	problem(t, issue(pay, "B", partA, 2026), 422, "invalid") // one file, one issue
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'payroll.tax_certificate_issued' AND title = 'Your tax certificate for the tax year from April 2026 is ready to download'`); n != 1 {
		t.Fatalf("the employee told once, got %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.tax_certificate_issued' AND tenant_id = $1`, apitest.TenantA); n != 1 {
		t.Fatalf("audited once, got %d", n)
	}
	mine := apitest.JSON[list[cert]](t, e.Do(http.MethodGet, "/api/v1/me/tax-certificates", a, nil), 200)
	if len(mine.Data) != 1 || mine.Data[0].ID != c.ID {
		t.Fatalf("Asha's own: %+v", mine)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+partA+"/download-link", a, nil), 200, "the employee downloads it")
	if l := apitest.JSON[list[cert]](t, e.Do(http.MethodGet, "/api/v1/me/tax-certificates", fin, nil), 200); len(l.Data) != 0 {
		t.Fatalf("someone else's is never listed: %+v", l)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+partA+"/download-link", fin, nil), 404, "nor opened")

	// Issuing again replaces the part; the earlier one stays on record.
	again := e.UploadFor(pay, "tax_certificate", "corrected.pdf", "application/pdf", apitest.SamplePDF("Part A corrected"))
	c2 := apitest.JSON[cert](t, issue(pay, "A", again, 2026), 201)
	mine = apitest.JSON[list[cert]](t, e.Do(http.MethodGet, "/api/v1/me/tax-certificates", a, nil), 200)
	if len(mine.Data) != 1 || mine.Data[0].ID != c2.ID || mine.Data[0].File.OriginalName != "corrected.pdf" {
		t.Fatalf("the latest in force: %+v", mine)
	}
	if n := e.Count(`SELECT count(*) FROM tax_certificates WHERE employee_id = $1`, asha); n != 2 {
		t.Fatalf("both on record, got %d", n)
	}
	yl = apitest.JSON[yearList](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-certificates?taxYear=2026", pay, nil), 200)
	for _, r := range yl.Data {
		if r.Employee.ID == asha && (len(r.Certificates) != 1 || r.Certificates[0].ID != c2.ID) {
			t.Fatalf("payroll sees the part in force: %+v", r)
		}
	}

	// Part C is Form 130's; a missing employee is 404; another company's never shows.
	partC := e.UploadFor(pay, "tax_certificate", "C.pdf", "application/pdf", apitest.SamplePDF("Part C"))
	problem(t, issue(pay, "C", partC, 2025), 422, "not_allowed")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-certificates", pay, map[string]any{"employeeId": "00000000-0000-7000-8000-00000000ffff", "taxYear": 2026, "part": "C", "fileId": partC}), 404, "no employee")
	e.Grant(apitest.UserB1, "payroll.filings.export")
	b := e.SignIn("bala@tenant-b.example")
	if l := apitest.JSON[yearList](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-certificates?taxYear=2026", b, nil), 200); len(l.Data) != 0 {
		t.Fatalf("company B sees none of A's: %+v", l)
	}
}
