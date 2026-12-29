//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-027 (owner decision D-79): the payslip template. Payroll settings managers change it (a new
// version of the payslip_template area, audited); salary managers read it; finance does not. Asha's
// payslip PDF follows it: with the defaults it prints what it did before; with leave and the projected
// annual tax on and the year to date off, it shows the leave left and the run's projected tax and no
// year to date. The sample PDF draws the switches given. Fictional values.
func TestPayslipTemplate(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "3600000.00")
	hr := e.SignIn("hr@tenant-a.example")
	type template struct {
		ShowPan, ShowBank, ShowUan, ShowDays, ShowLeave, ShowYtd, ShowProjectedTax, ShowSignatory bool
		Source, Version                                                                           string
	}
	path := "/api/v1/payroll/settings/payslip-template"
	tp := apitest.JSON[template](t, e.Do(http.MethodGet, path, pay, nil), 200)
	if !tp.ShowPan || !tp.ShowBank || !tp.ShowUan || !tp.ShowDays || !tp.ShowYtd || tp.ShowLeave || tp.ShowProjectedTax || tp.ShowSignatory ||
		!strings.Contains(tp.Source, "D-79") {
		t.Fatalf("the defaults: %+v", tp)
	}
	apitest.Status(t, e.Do(http.MethodGet, path, hr, nil), 200, "salary managers read it")
	apitest.Status(t, e.Do(http.MethodGet, path, fin, nil), 403, "finance does not")

	// Asha's earned leave: 15 days a year, so 15 left (an unpaid type has no allowance and is not shown).
	e.Exec(`INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'EL', 'Earned leave', true, 15),
		($1, 'LWP', 'Leave without pay', false, NULL)`, apitest.TenantA)
	// November is paid; its line records the projected annual tax.
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '4417', 'HDFC0001234', true)`, apitest.TenantA, asha)
	r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + r.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "computed")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approved")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")
	var line string
	for _, s := range apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200).Data {
		line = s.LineID
	}
	slip := apitest.JSON[struct{ ProjectedTax *string }](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+line, a, nil), 200)
	if slip.ProjectedTax == nil {
		t.Fatal("no projected annual tax")
	}
	if paise(t, *slip.ProjectedTax) <= 0 {
		t.Fatalf("the projected annual tax: %v", *slip.ProjectedTax)
	}
	pdfText := func(who apitest.Session, url string) string {
		t.Helper()
		w := e.Do(http.MethodGet, url, who, nil)
		return apitest.PDFText([]byte(apitest.Status(t, w, 200, url)))
	}
	before := pdfText(a, "/api/v1/me/payslips/"+line+"/pdf")
	if !strings.Contains(before, "(Year to date) Tj") || strings.Contains(before, "(Projected annual tax) Tj") || strings.Contains(before, "(Leave left on") {
		t.Fatal("the default template changed the payslip")
	}

	// Changed: the version must be current, and only a settings manager changes it.
	body := map[string]any{"showPan": true, "showBank": true, "showUan": true, "showDays": true, "showLeave": true, "showYtd": false,
		"showProjectedTax": true, "showSignatory": false}
	apitest.Status(t, e.Do(http.MethodPut, path, pay, body, "If-Match", `"2000-01-01T00:00:00Z"`), 412, "a stale version")
	apitest.Status(t, e.Do(http.MethodPut, path, hr, body, "If-Match", tp.Version), 403, "salary managers do not change it")
	tp = apitest.JSON[template](t, e.Do(http.MethodPut, path, pay, body, "If-Match", tp.Version), 200)
	if !tp.ShowLeave || tp.ShowYtd || tp.Source != "Company setting" {
		t.Fatalf("changed: %+v", tp)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.payslip_template_updated'`) != 1 ||
		e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'payslip_template' AND tenant_id = $1`, apitest.TenantA) != 2 {
		t.Fatal("audited and versioned")
	}
	after := pdfText(a, "/api/v1/me/payslips/"+line+"/pdf")
	for want, on := range map[string]bool{"(Year to date) Tj": false, "(Projected annual tax) Tj": true, "(Leave left on": true, "(Earned leave) Tj": true, "(Leave without pay) Tj": false} {
		if strings.Contains(after, want) != on {
			t.Errorf("the payslip does not follow the template: %s should be %v", want, on)
		}
	}

	// The sample draws the switches given, saved or not, and none without them.
	sample := pdfText(pay, path+"/sample?show=pan&show=ytd")
	if !strings.Contains(sample, "(Year to date) Tj") || strings.Contains(sample, "(Projected annual tax) Tj") || !strings.Contains(sample, "(sample\\)") {
		t.Fatal("the sample with ytd")
	}
	if none := pdfText(pay, path+"/sample"); strings.Contains(none, "(Year to date) Tj") || strings.Contains(none, "(Projected annual tax) Tj") ||
		strings.Contains(none, "(UAN) Tj") || !strings.Contains(none, "(Net pay) Tj") {
		t.Fatal("the sample with no details")
	}
	apitest.Status(t, e.Do(http.MethodGet, path+"/sample", fin, nil), 403, "finance draws no sample")
}
