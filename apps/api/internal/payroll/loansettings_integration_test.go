//go:build integration

package payroll_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type monthRange struct{ Min, Max int }

type loanSettings struct {
	AdvancesEnabled      bool
	AdvanceNetPercent    int
	AdvanceMonths        monthRange
	PersonalLoansEnabled bool
	LoanLimit            string
	LoanMinServiceYears  int
	LoanMonths           monthRange
	InterestFreeUpTo     string
	AnnualRateBp         int
	ShareGuidelinePct    int
	Source, Version      string
}

func loanSettingsBody(s loanSettings) map[string]any {
	return map[string]any{
		"advancesEnabled": s.AdvancesEnabled, "advanceNetPercent": s.AdvanceNetPercent,
		"advanceMonths":        map[string]int{"min": s.AdvanceMonths.Min, "max": s.AdvanceMonths.Max},
		"personalLoansEnabled": s.PersonalLoansEnabled, "loanLimit": s.LoanLimit, "loanMinServiceYears": s.LoanMinServiceYears,
		"loanMonths":       map[string]int{"min": s.LoanMonths.Min, "max": s.LoanMonths.Max},
		"interestFreeUpTo": s.InterestFreeUpTo, "annualRateBp": s.AnnualRateBp, "shareGuidelinePct": s.ShareGuidelinePct,
	}
}

// changeLoanSettings has a settings holder edit the loan settings and save them.
func changeLoanSettings(t *testing.T, e *apitest.Env, s apitest.Session, edit func(*loanSettings)) loanSettings {
	t.Helper()
	cur := apitest.JSON[loanSettings](t, e.Do(http.MethodGet, "/api/v1/loan-settings", s, nil), 200)
	edit(&cur)
	return apitest.JSON[loanSettings](t, e.Do(http.MethodPut, "/api/v1/loan-settings", s, loanSettingsBody(cur), "If-Match", cur.Version), 200)
}

// IMP-164 (owner decision 2026-12-16 item 12, BR-LOAN-001): salary advances only by default;
// personal loans off and switchable; every value a payroll setting, versioned, audited and
// lockable; a change applies to new requests only.
func TestLoanSettings(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	a := e.SignIn("Asha@tenant-a.example")
	hr := e.SignIn("hr@tenant-a.example") // payroll.salary.manage only
	e.Grant(e.User(apitest.TenantA, "admin@tenant-a.example", "Arun Admin"), "organization.settings.manage", "organization.settings.view")
	adm := e.SignIn("admin@tenant-a.example")
	me := func() myLoans { return apitest.JSON[myLoans](t, e.Do(http.MethodGet, "/api/v1/me/loans", a, nil), 200) }
	request := func(kind, principal string, months int) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/loans", a, map[string]any{"kind": kind, "principal": principal, "months": months, "purpose": "School fees"})
	}

	// The owner's answer, with its source.
	s := apitest.JSON[loanSettings](t, e.Do(http.MethodGet, "/api/v1/loan-settings", k.pay, nil), 200)
	if !s.AdvancesEnabled || s.AdvanceNetPercent != 100 || s.AdvanceMonths != (monthRange{1, 3}) || s.PersonalLoansEnabled ||
		s.LoanLimit != "300000.00" || s.LoanMinServiceYears != 1 || s.LoanMonths != (monthRange{2, 24}) || s.InterestFreeUpTo != "20000.00" ||
		s.AnnualRateBp != 600 || s.ShareGuidelinePct != 40 || !strings.Contains(s.Source, "item 12") || s.Version == "" {
		t.Fatalf("defaults: %+v", s)
	}
	apitest.JSON[loanSettings](t, e.Do(http.MethodGet, "/api/v1/loan-settings", hr, nil), 200)
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/loan-settings", a, nil), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/loan-settings", k.fin, nil), 403, "a run viewer")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/loan-settings", hr, loanSettingsBody(s), "If-Match", s.Version), 403, "a salary manager reads only")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/loan-settings", a, loanSettingsBody(s), "If-Match", s.Version), 403, "an employee")
	for _, c := range []struct {
		edit  func(*loanSettings)
		field string
	}{
		{func(x *loanSettings) { x.AdvanceMonths = monthRange{7, 6} }, "/advanceMonths"},
		{func(x *loanSettings) { x.LoanMonths = monthRange{0, 24} }, "/loanMonths"},
		{func(x *loanSettings) { x.LoanLimit = "1000.50" }, "/loanLimit"},
		{func(x *loanSettings) { x.InterestFreeUpTo = "-1.00" }, "/interestFreeUpTo"},
		{func(x *loanSettings) { x.AnnualRateBp = 4000 }, "/annualRateBp"},
		{func(x *loanSettings) { x.AdvanceNetPercent = 0 }, "/advanceNetPercent"},
		{func(x *loanSettings) { x.AdvanceNetPercent = 101 }, "/advanceNetPercent"},
		{func(x *loanSettings) { x.ShareGuidelinePct = 101 }, "/shareGuidelinePct"},
	} {
		bad := s
		c.edit(&bad)
		if w := e.Do(http.MethodPut, "/api/v1/loan-settings", k.pay, loanSettingsBody(bad), "If-Match", s.Version); w.Code != 422 || !strings.Contains(w.Body.String(), c.field) {
			t.Fatalf("%s: %d %s", c.field, w.Code, w.Body.String())
		}
	}

	// Off: the personal loan is not offered, and a request or a quote for one is refused.
	m := me()
	if !m.Advance.Offered || m.Loan.Offered || m.Loan.Available || reason(m.Loan) != "off" || m.Rule.Version != 1 {
		t.Fatalf("off: %+v", m)
	}
	problem(t, request("loan", "50000.00", 12), 409, "product_off")
	problem(t, e.Do(http.MethodGet, "/api/v1/me/loans/quote?kind=loan&principal=50000.00&months=12", a, nil), 409, "product_off")

	// On: offered, with the kept values; Asha (joined January 2026) qualifies once no service is asked.
	on := changeLoanSettings(t, e, k.pay, func(x *loanSettings) { x.PersonalLoansEnabled, x.LoanMinServiceYears = true, 0 })
	if !on.PersonalLoansEnabled || on.Source != "Company setting" || on.Version == s.Version {
		t.Fatalf("on: %+v", on)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/loan-settings", k.pay, loanSettingsBody(s), "If-Match", s.Version), 412, "stale")
	if m = me(); !m.Loan.Offered || !m.Loan.Available || m.Rule.Version != 2 {
		t.Fatalf("on, for Asha: %+v", m)
	}
	loan := apitest.JSON[loanBody](t, request("loan", "50000.00", 12), 201)
	if loan.Status != "pending" || loan.AnnualRateBp != 600 {
		t.Fatalf("a personal loan: %+v", loan)
	}

	// Existing loans are unaffected by a switch: off again, with a new rate; the pending loan keeps
	// its terms and is still decided; a new request is refused.
	changeLoanSettings(t, e, k.pay, func(x *loanSettings) { x.PersonalLoansEnabled, x.AnnualRateBp = false, 1200 })
	ok := apitest.JSON[payrollLoan](t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+loan.ID+"/approve", k.pay, nil), 200)
	if ok.Loan.Status != "active" || ok.Loan.AnnualRateBp != 600 || ok.Loan.Instalment != loan.Instalment || ok.Loan.TotalRepayable != loan.TotalRepayable {
		t.Fatalf("approved after the switch: %+v (requested %+v)", ok.Loan, loan)
	}
	problem(t, request("loan", "10000.00", 6), 409, "product_off")

	// Changed limits are used: advances up to half of net pay, over 2 to 4 months.
	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	k.approve(nov)
	apitest.Status(t, e.Do(http.MethodPost, k.path(nov)+"/disburse", k.pay, nil), 200, "November paid")
	net := money(t, k.ashaLine(nov).Net)
	changeLoanSettings(t, e, k.pay, func(x *loanSettings) { x.AdvanceNetPercent, x.AdvanceMonths = 50, monthRange{2, 4} })
	m = me()
	if half := net / 2; money(t, m.Advance.Limit) != half || !m.Advance.Available || m.Rule.AdvanceMonths.Max != 4 {
		t.Fatalf("half of net pay %d: %+v", half, m.Advance)
	}
	apitest.Status(t, request("advance", "1000.00", 5), 422, "five months")
	w := request("advance", rupeesText(net/2+100), 3)
	if apitest.Status(t, w, 422, "above half of net pay"); !strings.Contains(w.Body.String(), "50%") {
		t.Fatalf("the limit's message: %s", w.Body.String())
	}
	apitest.JSON[loanBody](t, request("advance", "1000.00", 4), 201)

	// The area is on Policy settings; an org admin locks it and the settings holder is refused.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/loans/lock", adm, map[string]any{"reason": "Agreed with Finance until April"}), 200, "locked")
	cur := apitest.JSON[loanSettings](t, e.Do(http.MethodGet, "/api/v1/loan-settings", k.pay, nil), 200)
	w = e.Do(http.MethodPut, "/api/v1/loan-settings", k.pay, loanSettingsBody(cur), "If-Match", cur.Version)
	if apitest.Status(t, w, 409, "locked"); !strings.Contains(w.Body.String(), "setting_locked") {
		t.Fatalf("lock code: %s", w.Body.String())
	}

	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'loan.settings_updated'`) != 3 {
		t.Fatal("each change is audited")
	}
	if e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'loans' AND tenant_id = $1`, apitest.TenantA) != 4 {
		t.Fatal("a version per change")
	}
	// Tenant B keeps its own.
	e.Grant(e.User(apitest.TenantB, "payroll@tenant-b.example", "Payroll B"), "payroll.settings.manage")
	if b := apitest.JSON[loanSettings](t, e.Do(http.MethodGet, "/api/v1/loan-settings", e.SignIn("payroll@tenant-b.example"), nil), 200); b.PersonalLoansEnabled || b.AdvanceNetPercent != 100 {
		t.Fatalf("tenant B: %+v", b)
	}
}

// rupeesText is paise as the API's rupees, like 1234.50.
func rupeesText(p int64) string { return fmt.Sprintf("%d.%02d", p/100, p%100) }
