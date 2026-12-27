//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type runPeople struct{ ID, Code, Name string }
type runDetail struct {
	ID, Period, Status string
	YouComputed        bool
	ComputedBy         *string
	ApprovedBy         *string
	DisbursedBy        *string
	Totals             struct {
		Employees           int
		Gross, Net, HeldNet string
		ReleasedNet         string
		Held, Released      int
	}
	Problems []struct {
		Employee runPeople
		Problem  string
	}
	InputsChanged []string
	Counts        struct{ Lop, Held, Variable, NoSalary, NoPan int }
	Statutory     []struct {
		Code, EmployeeShare, Total string
		DueBy                      *string
	}
}
type runLine struct {
	ID                            string
	Employee                      runPeople
	PaidDays, LopDays             float64
	Gross, Epf, Esi, Pt, Tds, Net string
	OtherDeductions               string
	Flags                         []string
	Problem                       *string
	Held                          bool
	ProjectedTaxable              string
	Items                         []struct{ Code, Name, Kind, Value string }
}
type runInputs struct {
	Variable []struct {
		ID       string
		Employee runPeople
		Value    string
	}
	LossOfPay []struct {
		Employee runPeople
		Days     float64
	}
	Holds []struct {
		Employee runPeople
		Reason   string
	}
}

type payslip struct {
	LineID, Period, Net, Gross string
	Held                       bool
	Employee                   runPeople
	Pan                        *string
	PaidDays, LopDays          float64
	Items                      []struct{ Code, Value string }
}

const payEmployee = "00000000-0000-7000-8000-0000000007e1"

// runSetup: payroll runs payroll (settings, salaries and runs); a checker approves; finance
// reads; HR records salaries. The payroll person is an employee with a salary and a bank
// account; Asha has a salary and no bank account.
func runSetup(t *testing.T, ctc string) (e *apitest.Env, pay, chk, fin, a apitest.Session, ids map[string]string) {
	t.Helper()
	e = apitest.New(t)
	payUser := e.User(apitest.TenantA, "pay@tenant-a.example", "Payroll person")
	e.Grant(payUser, "payroll.settings.manage", "payroll.salary.manage", "payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve",
		"payroll.filings.export", "payroll.bank_advice.export")
	// Payroll exports the statutory files many times a test; the daily starts (D-08) have tests of
	// their own (db/tests 134 and 136, TestAuditExportDailyLimit, TestSavedReportExport).
	e.Exec(`UPDATE app.security_parameters SET value = 1000 WHERE key = 'export_daily_starts'`)
	e.Grant(e.User(apitest.TenantA, "chk@tenant-a.example", "Checker person"), "payroll.runs.approve")
	e.Grant(e.User(apitest.TenantA, "fin@tenant-a.example", "Finance person"), "payroll.runs.view")
	e.Grant(e.User(apitest.TenantA, "hr@tenant-a.example", "HR person"), "payroll.salary.manage")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, $3, 'ATS-000077', 'Pavithra', 'Payroll', '2025-01-06', 'active')`, payEmployee, apitest.TenantA, payUser)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Pavithra Payroll', '\x00', '4321', 'HDFC0001234', true)`, apitest.TenantA, payEmployee)
	pay, chk, fin, a = e.SignIn("pay@tenant-a.example"), e.SignIn("chk@tenant-a.example"), e.SignIn("fin@tenant-a.example"), e.SignIn("Asha@tenant-a.example")
	hr := e.SignIn("hr@tenant-a.example")

	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 409, "settings first")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "KA", "lwfState": nil, "defaultRegime": "new"}), 200, "settings")
	ids = components(t, e, pay)
	b := apitest.JSON[component](t, e.Do(http.MethodPost, "/api/v1/payroll/components", pay,
		map[string]any{"code": "BONUS", "name": "Spot award", "kind": "earning", "wageClass": "excluded", "taxable": true}), 201)
	ids["BONUS"] = b.ID
	st := apitest.JSON[structure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, standard(ids)), 201)
	ids["structure"] = st.ID
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": ctc, "structureId": st.ID, "reason": "Annual revision"}), 201, "Asha's salary")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+payEmployee+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "600000.00", "structureId": st.ID, "reason": "Annual revision"}), 201, "payroll person's salary")
	return e, pay, chk, fin, a, ids
}

func findLine(t *testing.T, lines []runLine, code string) runLine {
	t.Helper()
	for _, l := range lines {
		if l.Employee.Code == code {
			return l
		}
	}
	t.Fatalf("no line for %s in %+v", code, lines)
	return runLine{}
}

// PAY-005, WF-19: open, inputs, compute, review, maker-checker approval that locks, paid.
func TestPayrollRunLifecycle(t *testing.T) {
	e, pay, chk, fin, a, ids := runSetup(t, "1200000.00")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", fin, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 403, "finance opens no run")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2027-01-05"}), 422, "range")
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	if run.Status != "draft" || run.Period != "2026-11" {
		t.Fatalf("opened: %+v", run)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 409, "run_exists")
	base := "/api/v1/payroll/runs/" + run.ID

	// Inputs: never for oneself.
	in := apitest.JSON[runInputs](t, e.Do(http.MethodPost, base+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "5000.00", "note": "Release weekend"}), 201)
	if len(in.Variable) != 1 || in.Variable[0].Value != "5000.00" {
		t.Fatalf("variable: %+v", in)
	}
	problem(t, e.Do(http.MethodPost, base+"/variable", pay, map[string]any{"employeeId": payEmployee, "componentId": ids["BONUS"], "value": "5000.00"}), 403, "own_pay")
	problem(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+payEmployee, pay, map[string]any{"days": 1}), 403, "own_pay")
	problem(t, e.Do(http.MethodPut, base+"/holds/"+payEmployee, pay, map[string]any{"reason": "Self hold"}), 403, "own_pay")
	problem(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+asha, pay, map[string]any{"days": 31}), 422, "range")
	in = apitest.JSON[runInputs](t, e.Do(http.MethodPut, base+"/loss-of-pay/"+asha, pay, map[string]any{"days": 2}), 200)
	if len(in.LossOfPay) != 1 || in.LossOfPay[0].Days != 2 {
		t.Fatalf("loss of pay: %+v", in)
	}
	apitest.Status(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+asha, fin, map[string]any{"days": 1}), 403, "finance records no input")

	// Compute: Asha's ₹1,00,000 a month less 2 of 30 days, plus ₹5,000.
	run = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)
	if run.Status != "computed" || !run.YouComputed || run.ComputedBy == nil || *run.ComputedBy != "Payroll person" {
		t.Fatalf("computed: %+v", run)
	}
	if len(run.Problems) != 1 || run.Problems[0].Employee.Code != "ATS-000001" || run.Problems[0].Problem != "no_bank" {
		t.Fatalf("Asha has no bank account: %+v", run.Problems)
	}
	if run.Counts.Lop != 1 || run.Counts.Variable != 1 {
		t.Fatalf("counts: %+v", run.Counts)
	}
	lines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", fin, nil), 200).Data
	l := findLine(t, lines, "ATS-000001")
	if l.PaidDays != 28 || l.LopDays != 2 || l.Gross != "98333.00" || l.Epf != "3000.00" || l.Esi != "0.00" || l.Pt != "200.00" ||
		l.Tds != "0.00" || l.Net != "95133.00" || l.Problem == nil || *l.Problem != "no_bank" {
		t.Fatalf("Asha's line: %+v", l)
	}
	d := apitest.JSON[runLine](t, e.Do(http.MethodGet, base+"/lines/"+l.ID, fin, nil), 200)
	codes := []string{}
	for _, i := range d.Items {
		codes = append(codes, i.Code+":"+i.Value)
	}
	if got := strings.Join(codes, ","); got != "BASIC:37333.00,HRA:18667.00,SPECIAL:37333.00,BONUS:5000.00,EPF:3000.00,PT:200.00" {
		t.Fatalf("items: %s", got)
	}

	// Approval waits for the problem to be fixed; holding Asha's salary fixes it.
	problem(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 409, "run_problems")
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+asha, pay, map[string]any{"reason": "Bank details pending"}), 200, "hold")
	problem(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 409, "not_computed")
	run = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)
	if len(run.Problems) != 0 || run.Totals.Held != 1 || run.Counts.Held != 1 {
		t.Fatalf("held: %+v", run)
	}
	problem(t, e.Do(http.MethodPost, base+"/approve", pay, nil), 403, "maker_checker")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", fin, nil), 403, "finance does not approve")
	run = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)
	if run.Status != "approved" || run.ApprovedBy == nil || *run.ApprovedBy != "Checker person" {
		t.Fatalf("approved: %+v", run)
	}

	// Locked.
	problem(t, e.Do(http.MethodPost, base+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "1.00"}), 409, "run_locked")
	problem(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 409, "run_locked")
	problem(t, e.Do(http.MethodDelete, base+"/holds/"+asha, pay, nil), 409, "run_locked")
	problem(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 409, "run_locked")

	// Payslips wait for the run to be marked paid.
	if got := apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200); len(got.Data) != 0 {
		t.Fatalf("payslip before payment: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+l.ID, a, nil), 404, "not yet")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+l.ID+"/pdf", a, nil), 404, "no PDF yet either")

	// Paid.
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", chk, nil), 403, "an approver alone does not mark it paid")
	run = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200)
	if run.Status != "disbursed" || run.DisbursedBy == nil {
		t.Fatalf("paid: %+v", run)
	}
	problem(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 409, "already_disbursed")

	// PAY-008: Asha reads her payslip; the payroll person reads only their own.
	slips := apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200)
	if len(slips.Data) != 1 || slips.Data[0].Period != "2026-11" || slips.Data[0].Net != "95133.00" || !slips.Data[0].Held {
		t.Fatalf("Asha's payslips: %+v", slips)
	}
	slip := apitest.JSON[payslip](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+slips.Data[0].LineID, a, nil), 200)
	if slip.Employee.Code != "ATS-000001" || slip.PaidDays != 28 || slip.LopDays != 2 || len(slip.Items) != 6 || slip.Gross != "98333.00" {
		t.Fatalf("Asha's payslip: %+v", slip)
	}
	own := apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", pay, nil), 200)
	if len(own.Data) != 1 || own.Data[0].LineID == slips.Data[0].LineID {
		t.Fatalf("payroll person's payslips: %+v", own)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+slips.Data[0].LineID, pay, nil), 404, "not someone else's, even for payroll")

	// IMP-100: the same payslip as a PDF, to Asha only, never cached.
	pdf := e.Do(http.MethodGet, "/api/v1/me/payslips/"+slips.Data[0].LineID+"/pdf", a, nil)
	apitest.Status(t, pdf, 200, "Asha's payslip PDF")
	if ct, cd, cc := pdf.Header().Get("Content-Type"), pdf.Header().Get("Content-Disposition"), pdf.Header().Get("Cache-Control"); ct != "application/pdf" ||
		cd != `attachment; filename="Payslip_2026-11.pdf"` || cc != "no-store" {
		t.Fatalf("headers: %q %q %q", ct, cd, cc)
	}
	if b := apitest.PDFText(pdf.Body.Bytes()); !strings.HasPrefix(b, "%PDF-1.4") || !strings.Contains(b, "(₹95,133.00) Tj") || !strings.Contains(b, "(ATS-000001) Tj") ||
		!strings.Contains(b, "(On hold: not paid to the bank) Tj") {
		t.Fatal("the PDF does not carry the payslip")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+slips.Data[0].LineID+"/pdf", pay, nil), 404, "nor someone else's PDF")

	// Others.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/runs", a, nil), 403, "an employee reads no runs")
	apitest.Status(t, e.Do(http.MethodGet, base+"/lines", a, nil), 403, "nor lines")
	got := apitest.JSON[list[runDetail]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs", fin, nil), 200)
	if len(got.Data) != 1 || got.Data[0].Status != "disbursed" {
		t.Fatalf("finance lists runs: %+v", got)
	}
	for action, want := range map[string]int{"payroll_run.created": 1, "payroll_run.computed": 2, "payroll_run.approved": 1,
		"payroll_run.disbursed": 1, "payroll_run.inputs_changed": 3, "payroll_run.viewed": 2} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Errorf("audit %s: %d, want %d", action, n, want)
		}
	}
	if found := e.LogsMention("95133", "98333"); len(found) > 0 {
		t.Fatalf("pay amounts reached the logs: %v", found)
	}
}

// TDS spreads the year's tax using what approved runs already deducted.
func TestYearToDateCarriesIntoNextMonth(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "3600000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	givePAN(e, asha, "3412K", "operative")
	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-31"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct.ID+"/compute", pay, nil), 200, "October")
	// ₹3,00,000 a month: ₹18,00,000 projected, ₹1,50,800 tax, over six months.
	l := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+oct.ID+"/lines", pay, nil), 200).Data, "ATS-000001")
	if l.Tds != "25133.00" {
		t.Fatalf("October TDS: %+v", l)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct.ID+"/approve", chk, nil), 200, "October approved")

	nov := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/compute", pay, nil), 200, "November")
	l = findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+nov.ID+"/lines", pay, nil), 200).Data, "ATS-000001")
	d := apitest.JSON[runLine](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+nov.ID+"/lines/"+l.ID, pay, nil), 200)
	// With October's ₹3,00,000 and ₹25,133: ₹1,25,667 still due over five months. Ignoring
	// October would give ₹19,500.
	if d.Tds != "25133.00" || d.ProjectedTaxable != "1800000.00" {
		t.Fatalf("November: %+v", d)
	}
	run := apitest.JSON[runDetail](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+nov.ID, pay, nil), 200)
	var tds, epf bool
	for _, s := range run.Statutory {
		if s.Code == "TDS" && s.DueBy != nil && *s.DueBy == "2026-12-07" {
			tds = true
		}
		if s.Code == "EPF" && s.DueBy != nil && *s.DueBy == "2026-12-15" {
			epf = true
		}
	}
	if !tds || !epf {
		t.Fatalf("statutory dues: %+v", run.Statutory)
	}
}
