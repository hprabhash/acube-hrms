//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type payrollExport struct {
	ExportID, FileID, FileName, ExpiresAt string
	Rows                                  int
}

// Z-09b3b (owner decision D-08; KL-27): the payroll register, the journal and the payroll reports'
// tables are made by the API as private export files. Exporting needs payroll.reports.export and
// the table's own read access; reading payroll is not exporting it. A file is the exporter's
// alone, and each export is audited without its figures.
func TestPayrollReportExport(t *testing.T) {
	e, pay, chk, fin, _, _ := runSetup(t, "1200000.00")
	ex := "/api/v1/payroll/reports/exports"
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	register := map[string]any{"report": "register", "runId": run.ID}

	// Reading payroll is not exporting it: neither the run viewer nor payroll, who can read every
	// table, holds payroll.reports.export here.
	apitest.Status(t, e.Do(http.MethodPost, ex, fin, register), 403, "a run viewer")
	apitest.Status(t, e.Do(http.MethodPost, ex, pay, register), 403, "payroll without the export permission")

	// The export permission alone reads nothing either.
	repID := e.User(apitest.TenantA, "rep@tenant-a.example", "Report person")
	e.Grant(repID, "payroll.reports.export")
	rep := e.SignIn("rep@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, ex, rep, register), 403, "the export permission without payroll.runs.view")
	e.Grant(repID, "payroll.runs.view")
	rep = e.SignIn("rep@tenant-a.example")

	// As the register's view: only an approved run.
	problem(t, e.Do(http.MethodPost, ex, rep, register), 409, "not_approved")
	run = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)

	// Another company's person sees no run of this one.
	e.Grant(apitest.UserB1, "payroll.runs.view", "payroll.reports.export")
	apitest.Status(t, e.Do(http.MethodPost, ex, e.SignIn("bala@tenant-b.example"), register), 404, "another company's run")

	exported := 0
	export := func(body map[string]any, name, header string) payrollExport {
		t.Helper()
		w := e.Do(http.MethodPost, ex, rep, body)
		x := apitest.JSON[payrollExport](t, w, 200)
		exported++
		raw := string(e.Download(rep, x.FileID))
		if x.FileName != name || !strings.HasPrefix(raw, "\ufeff"+header) {
			t.Fatalf("%v: file %s, %q", body["report"], x.FileName, raw[:min(len(raw), 200)])
		}
		// Rows are the file's lines after its header, a total line included.
		if lines := strings.Count(raw, "\r\n") - 1; x.Rows != lines || x.ExportID == "" || x.ExpiresAt == "" {
			t.Fatalf("%v: %+v, %d lines", body["report"], x, lines)
		}
		return x
	}

	reg := export(register, "payroll-register-2026-11.csv", "Employee code,Employee,Branch,Paid days,Loss-of-pay days,Basic")
	raw := string(e.Download(rep, reg.FileID))
	if !strings.Contains(raw, "\r\nTotal (") || !strings.Contains(raw, ","+run.Totals.Gross+",") {
		t.Fatalf("the register has no total equal to the run's gross %s: %q", run.Totals.Gross, raw)
	}
	export(map[string]any{"report": "journal", "runId": run.ID}, "payroll-journal-2026-11.csv", "Date,Voucher,Ledger,Debit,Credit,Narration")

	// The file is the exporter's alone.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+reg.FileID+"/download-link", pay, nil), 404, "another payroll person cannot download it")

	// Each table needs what its view needs.
	problem(t, e.Do(http.MethodPost, ex, rep, map[string]any{"report": "register"}), 422, "/runId")
	problem(t, e.Do(http.MethodPost, ex, rep, map[string]any{"report": "department_cost"}), 422, "/period")
	problem(t, e.Do(http.MethodPost, ex, rep, map[string]any{"report": "year_to_date", "taxYear": 2026}), 422, "/employeeId")
	problem(t, e.Do(http.MethodPost, ex, rep, map[string]any{"report": "year_to_date", "employeeId": asha}), 422, "/taxYear")
	export(map[string]any{"report": "department_cost", "period": "2026-11"}, "payroll-department-cost-2026-11.csv",
		"Department,Headcount,Gross pay,Employer PF,Other employer contributions,Monthly cost")
	export(map[string]any{"report": "year_to_date", "employeeId": asha, "taxYear": 2026}, "payroll-year-to-date-ATS-000001-2026-27.csv",
		"Component,Kind,Nov 2026,Total")

	// The salary tables need salary read access, which a run viewer does not have.
	apitest.Status(t, e.Do(http.MethodPost, ex, rep, map[string]any{"report": "gratuity", "asOf": "2026-12-14"}), 403, "gratuity without salary access")
	e.Grant(repID, "payroll.salary.view")
	rep = e.SignIn("rep@tenant-a.example")
	export(map[string]any{"report": "gratuity", "asOf": "2026-12-14"}, "payroll-gratuity-2026-12-14.csv",
		"Employee code,Employee,Type,Joining date,Service years,Service months,Monthly wages,Years counted,Accrued liability,Payable on resignation")
	export(map[string]any{"report": "tax_declarations", "taxYear": 2026}, "payroll-tax-declarations-2026-27.csv",
		"Employee code,Employee,Submitted,80C declared,Rent paid (year),80D self and family,80D parents,80DD,80DDB,80E,80G,NPS 80CCD(1B),Home loan interest,Deductions declared")
	st := apitest.JSON[payrollExport](t, e.Do(http.MethodPost, ex, rep, map[string]any{"report": "salary_structure"}), 200)
	exported++
	if !strings.HasPrefix(st.FileName, "payroll-salary-structure-") || !strings.HasPrefix(string(e.Download(rep, st.FileID)),
		"\ufeffEmployee code,Employee,Department,Branch,Effective from,Annual CTC,") {
		t.Fatalf("salary structure: %+v", st)
	}

	// Audited each time, as an export of the payroll_report kind, never with the figures.
	if n := e.Count(`SELECT count(*) FROM audit_events a JOIN export_jobs x ON x.id = a.entity_id
		WHERE a.action = 'payroll.report_exported' AND a.entity_type = 'export' AND x.kind = 'payroll_report'`); n != exported {
		t.Fatalf("%d payroll report export audits, want %d", n, exported)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.report_exported' AND details::text LIKE '%' || $1 || '%'`, run.Totals.Gross); n != 0 {
		t.Fatalf("%d audits carry the run's gross", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.report_exported' AND details->>'report' = 'register' AND details->>'runId' = $1`, run.ID); n != 1 {
		t.Fatalf("%d register audits name the run", n)
	}
}
