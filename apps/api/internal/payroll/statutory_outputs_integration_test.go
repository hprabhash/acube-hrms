//go:build integration

package payroll_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

// statutoryFile is an exported statutory file. Its content is not in the answer (owner decision
// D-08): exportedFile reads it through the download link.
type statutoryFile struct {
	Kind, FileName, MediaType, Notice string
	ExportID, FileID, ExpiresAt       string
	Content                           []byte `json:"-"`
	Rows, SettingsVersion             int
	Format                            struct {
		Key         string
		Provisional bool
		Unverified  []string
	}
	Warnings []struct{ Code, EmployeeCode, Message string }
	Totals   map[string]string
	Issuer   struct{ LegalName, EpfEstablishmentCode *string }
}

// exportedFile reads an exported statutory file as s, who exported it: its description, then its
// content through the download link.
func exportedFile(t *testing.T, e *apitest.Env, s apitest.Session, w *httptest.ResponseRecorder) statutoryFile {
	t.Helper()
	if strings.Contains(w.Body.String(), `"content"`) {
		t.Fatalf("the answer carries the file: %.200s", w.Body.String())
	}
	f := apitest.JSON[statutoryFile](t, w, 200)
	if f.ExportID == "" || f.FileID == "" || f.ExpiresAt == "" {
		t.Fatalf("not an export: %+v", f)
	}
	f.Content = e.Download(s, f.FileID)
	return f
}

type outputSettings struct {
	EcrNcpRounding, Source, Version string
	Provisional                     bool
	Formats                         []struct {
		Key, Source string
		Provisional bool
	}
}

const esiPerson = "00000000-0000-7000-8000-0000000007e3"

// noSalaryPerson is a registered member with no salary recorded (Codex review, IMP-178).
const noSalaryPerson = "00000000-0000-7000-8000-0000000007e4"

// ecrLine is the member line of the ECR whose UAN is uan, split at #~#.
func ecrLine(t *testing.T, f statutoryFile, uan string) []string {
	t.Helper()
	for _, l := range strings.Split(strings.TrimRight(string(f.Content), "\n"), "\n") {
		if strings.HasPrefix(l, uan+"#~#") {
			return strings.Split(l, "#~#")
		}
	}
	t.Fatalf("no ECR line for %s in %q", uan, f.Content)
	return nil
}

// IMP-178 (item 25, F5, PAY-009): the ECR, ESI and PT registers of an approved run and a Form 130 Part
// B/C draft, each marked "Verify before filing"; only from approved runs, for all-branch run managers,
// in the company, audited without pay or numbers; the EPF ceiling of the month (F4); NCP half days
// rounded as the settings in force at the run's approval say, which a later change does not alter.
// Fictional data.
func TestStatutoryOutputs(t *testing.T) {
	e, pay, chk, fin, a, ids := runSetup(t, "1200000.00")
	e.Exec(`UPDATE organization_legal_details SET legal_name = 'Fictional Example Technologies Private Limited',
		epf_establishment_code = 'KNBNG0012345000' WHERE tenant_id = $1`, apitest.TenantA)
	// An ESI-covered employee (gross under ₹21,000) and bank accounts for everyone paid.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000079', 'Esha', 'Iyer', '2026-01-05', 'active')`, esiPerson, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+esiPerson+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "216000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "Esha's salary")
	for _, x := range []string{asha, esiPerson} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, x)
	}
	// UAN and ESI numbers as HR records them; the payroll person has no UAN.
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+asha+"/statutory-numbers", bank, map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 200, "Asha's UAN")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+esiPerson+"/statutory-numbers", bank, map[string]any{"uan": "100100100103", "esiIpNumber": "3100000003"}), 200, "Esha's numbers")
	// Codex review (Medium): Gopal, a registered PF and ESI member with no salary recorded, is in the run without pay.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000080', 'Gopal', 'Das', '2026-01-05', 'active')`, noSalaryPerson, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+noSalaryPerson+"/statutory-numbers", bank, map[string]any{"uan": "100100100104", "esiIpNumber": "3100000004"}), 200, "Gopal's numbers")

	export := func(run, kind string, s apitest.Session) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/"+kind, s, nil)
	}
	paid := func(period, payDate string, lop float64) string {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": period, "payDate": payDate}), 201)
		base := "/api/v1/payroll/runs/" + r.ID
		if lop > 0 {
			apitest.Status(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+asha, pay, map[string]any{"days": lop}), 200, period+" loss of pay")
		}
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, period+" computed")
		if period == "2026-11" {
			for _, kind := range []string{"ecr", "esi-upload", "esi-register", "pt-register"} {
				problem(t, export(r.ID, kind, pay), 409, "not_approved")
			}
		}
		apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, period+" approved")
		apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, period+" paid")
		return r.ID
	}

	// F4: August 2026 is on the ₹15,000 ceiling, November on ₹25,000 (provisional defaults).
	aug := paid("2026-08", "2026-08-31", 0)
	nov := paid("2026-11", "2026-11-30", 1.5)
	if l := ecrLine(t, exportedFile(t, e, pay, export(aug, "ecr", pay)), "100100100101"); l[3] != "15000" || l[6] != "1800" || l[9] != "0" {
		t.Fatalf("August's ECR line for Asha: %q", l)
	}

	// Who may export: all-branch run managers of the company holding payroll.filings.export (D-08).
	e.Grant(e.User(apitest.TenantA, "runs-only@tenant-a.example", "Runs only"), "payroll.runs.manage")
	apitest.Status(t, export(nov, "ecr", e.SignIn("runs-only@tenant-a.example")), 403, "payroll.runs.manage alone exports nothing")
	apitest.Status(t, export(nov, "ecr", fin), 403, "a run viewer exports nothing")
	apitest.Status(t, export(nov, "pt-register", a), 403, "an employee exports nothing")
	e.GrantIn(e.User(apitest.TenantA, "branch-pay@tenant-a.example", "Branch payroll"), []string{"00000000-0000-7000-8000-0000000000a2"}, "payroll.runs.manage")
	apitest.Status(t, export(nov, "esi-register", e.SignIn("branch-pay@tenant-a.example")), 403, "a branch-limited run manager")
	e.Grant(apitest.UserB1, "payroll.runs.manage", "payroll.filings.export")
	other := e.SignIn("bala@tenant-b.example")
	for _, kind := range []string{"ecr", "esi-upload", "esi-register", "pt-register"} {
		if w := export(nov, kind, other); w.Code != 404 || strings.Contains(w.Body.String(), "100100100101") {
			t.Fatalf("another company's %s: %d %s", kind, w.Code, w.Body.String())
		}
	}

	// The settings version in force at the approvals (the baseline, and IMP-191's where the company existed before 00087).
	baseVersion := int(e.Count(`SELECT max(version) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'statutory_outputs'`, apitest.TenantA))
	lines := apitest.JSON[struct{ Data []runLine }](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+nov+"/lines", pay, nil), 200).Data
	ecr := exportedFile(t, e, pay, export(nov, "ecr", pay))
	if ecr.Kind != "ecr" || ecr.MediaType != "text/plain" || !strings.Contains(ecr.FileName, "2026-11") || !strings.Contains(ecr.FileName, "VERIFY-BEFORE-FILING") ||
		!strings.HasPrefix(ecr.Notice, "Verify before filing") || !ecr.Format.Provisional || ecr.Format.Key != "epfo_ecr_2_0" || len(ecr.Format.Unverified) == 0 ||
		ecr.SettingsVersion != baseVersion || ecr.Issuer.LegalName == nil || *ecr.Issuer.LegalName != "Fictional Example Technologies Private Limited" {
		t.Fatalf("ECR: %+v", ecr)
	}
	l := ecrLine(t, ecr, "100100100101")
	asLine := findLine(t, lines, "ATS-000001")
	if len(l) != 11 || !strings.HasPrefix(l[1], "Asha") || l[3] != "25000" || l[9] != "2" || l[6]+".00" != asLine.Epf {
		t.Fatalf("November's ECR line for Asha (1.5 days' loss of pay, rounded up): %q, line %+v", l, asLine)
	}
	if g := ecrLine(t, ecr, "100100100104"); g[2] != "0" || g[3] != "0" || g[9] != "30" {
		t.Fatalf("Gopal, without salary: the month's NCP days: %q", g)
	}
	if ecr.Rows != 3 || len(ecr.Warnings) != 1 || ecr.Warnings[0].Code != "uan_missing" || ecr.Warnings[0].EmployeeCode != "ATS-000077" {
		t.Fatalf("ECR rows and warnings: %d %+v", ecr.Rows, ecr.Warnings)
	}
	if strings.Contains(string(ecr.Content), "Pavithra") {
		t.Fatal("a member without a UAN is in the ECR")
	}

	esi := exportedFile(t, e, pay, export(nov, "esi-register", pay))
	covered := 0
	for _, x := range lines {
		if x.Esi != "0.00" {
			covered++
		}
	}
	if esiLine := findLine(t, lines, "ATS-000079"); esiLine.Esi == "0.00" {
		t.Fatalf("Esha is not ESI-covered: %+v", esiLine)
	}
	if !strings.Contains(string(esi.Content), "3100000004,Gopal Das,ATS-000080,0,0.00,0.00,0.00,,\r\n") || len(esi.Warnings) != 1 || esi.Warnings[0].Code != "esi_reason_needed" {
		t.Fatalf("Gopal in the ESI register: %+v\n%s", esi.Warnings, esi.Content)
	}
	if esi.Kind != "esi_register" || esi.MediaType != "text/csv" || esi.Rows != covered+1 || !strings.Contains(string(esi.Content), "Verify before filing") ||
		!strings.Contains(string(esi.Content), "3100000003,Esha Iyer,ATS-000079,30,") || strings.Contains(string(esi.Content), "ATS-000001") {
		t.Fatalf("ESI register (%d covered): %+v\n%s", covered, esi, esi.Content)
	}

	// IMP-191 (S1, S2): the upload has the ESIC template's six columns, whole days, and only people with an ESI number.
	up := exportedFile(t, e, pay, export(nov, "esi-upload", pay))
	if up.Kind != "esi_upload" || up.MediaType != "text/csv" || up.Format.Key != "esic_mc_upload_v1" || !strings.Contains(up.FileName, "VERIFY-BEFORE-FILING") ||
		!strings.HasPrefix(string(up.Content), "IP Number,IP Name,No of Days for which wages paid/payable during the month,Total Monthly Wages,Reason Code for Zero workings days,Last Working Day\r\n") ||
		!strings.Contains(string(up.Content), "3100000003,Esha Iyer,30,") || !strings.Contains(string(up.Content), "3100000004,Gopal Das,0,0.00,,\r\n") ||
		strings.Contains(string(up.Content), "Verify before filing") || strings.Contains(string(up.Content), "ATS-0000") || up.Rows != covered+1 {
		t.Fatalf("ESI upload: %+v\n%s", up, up.Content)
	}

	pt := exportedFile(t, e, pay, export(nov, "pt-register", pay))
	if pt.Kind != "pt_register" || pt.Rows != len(lines)-1 /* not Gopal: nothing paid */ || !strings.Contains(string(pt.Content), "Verify before filing") ||
		strings.Contains(string(pt.Content), "Gopal") || !strings.Contains(string(pt.Content), "Karnataka (KA)") || !strings.Contains(string(pt.Content), ",200.00\r\n") ||
		// IMP-191 (P1): by the month's tax, at most Rs 5,000: quarterly, due 20 days after December.
		!strings.Contains(string(pt.Content), "Statement due by,20/01/2027,") {
		t.Fatalf("PT register: %+v\n%s", pt, pt.Content)
	}

	// The settings: run readers read them; the settings holder changes them, with If-Match.
	w := e.Do(http.MethodGet, "/api/v1/payroll/statutory-output-settings", fin, nil)
	cur := apitest.JSON[outputSettings](t, w, 200)
	// Seven formats since Z-28f added the LWF register (six since Z-28c2's arrear return, five before).
	if cur.EcrNcpRounding != "up" || !cur.Provisional || len(cur.Formats) != 7 || !strings.Contains(cur.Source, "Owner decision 2026-12-16") || w.Header().Get("ETag") == "" {
		t.Fatalf("settings: %+v", cur)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-output-settings", a, nil), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/statutory-output-settings", fin, map[string]any{"ecrNcpRounding": "down"}, "If-Match", cur.Version), 403, "a run viewer")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/statutory-output-settings", pay, map[string]any{"ecrNcpRounding": "down"}), 428, "no If-Match")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/statutory-output-settings", pay, map[string]any{"ecrNcpRounding": "sideways"}, "If-Match", cur.Version), 422, "not a rounding")
	down := apitest.JSON[outputSettings](t, e.Do(http.MethodPut, "/api/v1/payroll/statutory-output-settings", pay, map[string]any{"ecrNcpRounding": "down"}, "If-Match", cur.Version), 200)
	if down.EcrNcpRounding != "down" || down.Source != "Company setting" || down.Version == cur.Version {
		t.Fatalf("changed: %+v", down)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/statutory-output-settings", pay, map[string]any{"ecrNcpRounding": "up"}, "If-Match", cur.Version), 412, "a stale version")

	// A new session: the export rate limit (10 a session an hour) has its own tests, and this one
	// makes more export requests than that.
	pay = e.SignIn("pay@tenant-a.example")

	// November keeps the version its approval saw; December, approved after, rounds down.
	if again := exportedFile(t, e, pay, export(nov, "ecr", pay)); again.SettingsVersion != baseVersion || ecrLine(t, again, "100100100101")[9] != "2" {
		t.Fatalf("November after the change: %+v", again)
	}
	dec := paid("2026-12", "2026-12-31", 1.5)
	if d := exportedFile(t, e, pay, export(dec, "ecr", pay)); d.SettingsVersion != baseVersion+1 || ecrLine(t, d, "100100100101")[9] != "1" {
		t.Fatalf("December, rounded down: %+v", d)
	}

	// An org admin locks the area; the settings holder is refused.
	e.Grant(e.User(apitest.TenantA, "admin@tenant-a.example", "Arun Admin"), "organization.settings.manage", "organization.settings.view")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/statutory_outputs/lock", e.SignIn("admin@tenant-a.example"), map[string]any{"reason": "Agreed with the CA"}), 200, "locked")
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/statutory-output-settings", pay, map[string]any{"ecrNcpRounding": "up"}, "If-Match", down.Version), 409, "setting_locked")

	// Form 130 Part B/C draft for the tax year 2026-27.
	form := func(year string, employee string, s apitest.Session) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/payroll/form130-draft/"+year, s, map[string]any{"employeeId": employee})
	}
	draft := exportedFile(t, e, pay, form("2026", asha, pay))
	body := apitest.PDFText(draft.Content)
	if draft.Kind != "form130_draft" || draft.MediaType != "application/pdf" || !strings.HasPrefix(body, "%PDF") || !strings.Contains(body, "DRAFT") ||
		!strings.Contains(draft.FileName, "2026-27") || !strings.Contains(draft.FileName, "ATS-000001") || !strings.HasPrefix(draft.Notice, "Verify before filing") ||
		!strings.Contains(body, "(DRAFT - Verify before filing) Tj") {
		t.Fatalf("Form 130 draft: %+v", draft.FileName)
	}
	apitest.Status(t, form("2026", asha, fin), 403, "a run viewer")
	// IMP-191 (F2): Form No. 130 is from tax year 2026-27; no pay in 2027-28.
	problem(t, form("2025", asha, pay), 422, "form130_from_2026")
	problem(t, form("2027", asha, pay), 409, "no_pay")
	apitest.Status(t, form("2026", "00000000-0000-7000-8000-0000000fffff", pay), 404, "no such employee")
	apitest.Status(t, form("2026", asha, other), 404, "another company's employee")

	// Audited, every export, with no pay or number in the record.
	for action, want := range map[string]int{"payroll_run.ecr_exported": 4, "payroll_run.esi_register_exported": 1, "payroll_run.esi_upload_exported": 1, "payroll_run.pt_register_exported": 1,
		"payroll.tax_certificate_draft_exported": 1, "payroll.statutory_output_settings_updated": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1 AND tenant_id = $2`, action, apitest.TenantA); n != want {
			t.Fatalf("%s audited %d times, want %d", action, n, want)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'payroll%' AND (details::text LIKE '%100100100101%' OR details::text LIKE '%3100000003%' OR details::text LIKE '%25000%')`); n != 0 {
		t.Fatal("an audit record keeps a number or pay")
	}

	// A file with no line (nobody in the run has a UAN) is not kept: the answer names who is
	// left out, with no file to download, and no export is counted (D-08; an empty file is refused).
	e.Exec(`DELETE FROM employee_statutory_numbers WHERE tenant_id = $1`, apitest.TenantA)
	before := e.Count(`SELECT count(*) FROM export_jobs WHERE tenant_id = $1`, apitest.TenantA)
	w = export(aug, "ecr", e.SignIn("pay@tenant-a.example"))
	empty := apitest.JSON[statutoryFile](t, w, 200)
	if empty.Rows != 0 || empty.FileID != "" || empty.ExportID != "" || empty.ExpiresAt != "" || len(empty.Warnings) == 0 || empty.Warnings[0].Code != "uan_missing" {
		t.Fatalf("an ECR with nobody in it: %s", w.Body.String())
	}
	if n := e.Count(`SELECT count(*) FROM export_jobs WHERE tenant_id = $1`, apitest.TenantA); n != before {
		t.Fatalf("an empty ECR was counted as an export: %d, was %d", n, before)
	}
}

// IMP-178 (F5): the Form 130 draft computes Part C on the employee's submitted declaration in the old
// regime: the previous employer's salary and tax, 80C with PF, and the HRA exemption from the pay
// actually received (Basic ₹40,000, HRA ₹20,000 in November; rent ₹25,000 in a metro: least of ₹20,000
// received, ₹21,000 rent above a tenth of Basic, half of Basic ₹20,000).
func TestForm130DraftOldRegime(t *testing.T) {
	e, pay, chk, _, a, _ := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
		VALUES ($1, $2, decode(repeat('00', 16), 'hex'), '1234A', 'operative')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "declared")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submitted")
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "computed")
	// Not drafted from a computed run.
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/form130-draft/2026", pay, map[string]any{"employeeId": asha}), 409, "no_pay")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approved")
	line := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001")

	// Z-21d (F4): the employee's current address and the period of employment in the tax year.
	e.Exec(`UPDATE employees SET current_address = '12 Lake Road', current_city = 'Bengaluru', current_pin = '560001' WHERE id = $1`, asha)
	draft := exportedFile(t, e, pay, e.Do(http.MethodPost, "/api/v1/payroll/form130-draft/2026", pay, map[string]any{"employeeId": asha}))
	body := apitest.PDFText(draft.Content)
	for _, want := range []string{"(Period of employment) Tj", "(1 Apr 2026 to 31 Mar 2027) Tj", "(12 Lake Road, Bengaluru 560001) Tj"} {
		if !strings.Contains(body, want) {
			t.Fatalf("the draft lacks %s", want)
		}
	}
	tds, err := payroll.ParseDecimal(line.Tds)
	if err != nil {
		t.Fatal(err)
	}
	rs := func(p int64) string { return fmt.Sprintf("(₹%s.%02d) Tj", indian(p/100), p%100) }
	// IMP-191 (F1): the professional tax deducted is taken off salary under the old regime.
	for _, want := range []string{`(Old regime \(declared by the employee\)) Tj`, "(XXXXX1234A) Tj", rs(100000000), rs(10000000), rs(2000000), rs(tds),
		`(Less: professional tax paid \(old regime\)) Tj`, rs(20000)} {
		if !strings.Contains(body, want) {
			t.Fatalf("the draft lacks %s", want)
		}
	}
}

// indian groups whole rupees the Indian way, as the draft prints them.
func indian(n int64) string {
	s := fmt.Sprint(n)
	if len(s) <= 3 {
		return s
	}
	head, tail := s[:len(s)-3], s[len(s)-3:]
	var parts []string
	for len(head) > 2 {
		parts = append([]string{head[len(head)-2:]}, parts...)
		head = head[:len(head)-2]
	}
	if head != "" {
		parts = append([]string{head}, parts...)
	}
	return strings.Join(parts, ",") + "," + tail
}
