//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type loanBody struct {
	ID, Number, Kind, Status               string
	Principal, Instalment, Interest        string
	TotalRepayable, Recovered, Outstanding string
	Months, AnnualRateBp, Recoveries       int
	StartPeriod, EndPeriod, SettleReason   *string
	DecisionReason                         *string
}
type loanProduct struct {
	Limit              string
	Available, Offered bool
	Reason             *string
}
type myLoans struct {
	Rule struct {
		LoanLimit, Source string
		Version           int
		AdvanceMonths     struct{ Min, Max int }
	}
	NetPay        *string
	ServiceMonths int
	Advance, Loan loanProduct
	Loans         []loanBody
}
type payrollLoan struct {
	Employee runPeople
	Loan     loanBody
}
type payrollLoans struct {
	Counts        struct{ Active, Pending int }
	Outstanding   string
	RecoveredLast struct {
		Period    *string
		Recovered string
	}
	Requests, Active []payrollLoan
}

func reason(p loanProduct) string {
	if p.Reason == nil {
		return ""
	}
	return *p.Reason
}

// IMP-108 (LOAN-001, LOAN-002): requests within the provisional rule, payroll's decision (never
// one's own), recovery in regular runs, early settlement and the input fingerprint.
func TestLoans(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	a := e.SignIn("Asha@tenant-a.example")
	hr := e.SignIn("hr@tenant-a.example")
	me := func() myLoans { return apitest.JSON[myLoans](t, e.Do(http.MethodGet, "/api/v1/me/loans", a, nil), 200) }
	request := func(s apitest.Session, kind, principal string, months int) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/loans", s, map[string]any{"kind": kind, "principal": principal, "months": months, "purpose": "Medical expense"})
	}

	// IMP-164: personal loans are off by default (owner decision 2026-12-16 item 12); this test covers
	// them switched on (the owner's write, so no settings change is audited). TestLoanSettings covers
	// the switch.
	e.Exec(`UPDATE loan_settings SET personal_loans_enabled = true WHERE tenant_id = $1`, apitest.TenantA)

	// Before any approved payslip: no advance; Asha joined in January 2026, so no loan yet.
	m := me()
	if m.NetPay != nil || m.Advance.Available || reason(m.Advance) != "no_pay" || m.Loan.Available || reason(m.Loan) != "service" ||
		m.Rule.LoanLimit != "300000.00" || m.Rule.AdvanceMonths.Max != 3 || m.Rule.Source == "" {
		t.Fatalf("before pay: %+v", m)
	}
	q := apitest.JSON[struct {
		Instalment, Interest, TotalRepayable string
		SharePct                             *int
		StartPeriod, EndPeriod               string
	}](t, e.Do(http.MethodGet, "/api/v1/me/loans/quote?kind=loan&principal=100000.00&months=12", a, nil), 200)
	if q.Instalment != "8607.00" || q.Interest != "3280.00" || q.TotalRepayable != "103280.00" || q.SharePct != nil || q.EndPeriod == q.StartPeriod {
		t.Fatalf("quote: %+v", q)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/loans/quote?kind=advance&principal=10000.00&months=4", a, nil), 422, "advance over 3 months (D-81 (3))")
	problem(t, request(a, "advance", "10000.00", 3), 409, "not_eligible")
	problem(t, request(a, "loan", "10000.00", 6), 409, "not_eligible")

	// November is paid: the advance's limit is its net pay.
	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	k.approve(nov)
	problem(t, request(a, "advance", "10000.00", 3), 409, "not_eligible") // approved is not yet paid
	apitest.Status(t, e.Do(http.MethodPost, k.path(nov)+"/disburse", k.pay, nil), 200, "November paid")
	net := k.ashaLine(nov).Net
	m = me()
	if m.NetPay == nil || *m.NetPay != net || !m.Advance.Available || m.Advance.Limit != net {
		t.Fatalf("after November: %+v (net %s)", m, net)
	}
	apitest.Status(t, request(a, "advance", "9999999.00", 3), 422, "above one month's net pay")
	apitest.Status(t, request(a, "advance", "10000.00", 4), 422, "advance over 3 months (D-81 (3))")
	adv := apitest.JSON[loanBody](t, request(a, "advance", "30000.00", 3), 201)
	if adv.Status != "pending" || adv.Instalment != "10000.00" || adv.Number[:3] != "LN-" || adv.StartPeriod != nil {
		t.Fatalf("requested: %+v", adv)
	}
	problem(t, request(a, "advance", "1000.00", 2), 409, "loan_open")
	if m = me(); m.Advance.Available || reason(m.Advance) != "open" {
		t.Fatalf("one open advance: %+v", m.Advance)
	}

	// Pavithra (payroll) asks for a loan and cancels it; Asha cannot cancel hers.
	own := apitest.JSON[loanBody](t, request(k.pay, "loan", "50000.00", 12), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/loans/"+own.ID+"/cancel", a, nil), 404, "someone else's")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+own.ID+"/approve", k.pay, nil), 403, "not one's own")
	if c := apitest.JSON[loanBody](t, e.Do(http.MethodPost, "/api/v1/me/loans/"+own.ID+"/cancel", k.pay, nil), 200); c.Status != "cancelled" {
		t.Fatalf("cancelled: %+v", c)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/loans/"+own.ID+"/cancel", k.pay, nil), 409, "not_pending")
	rej := apitest.JSON[loanBody](t, request(k.pay, "loan", "50000.00", 12), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+rej.ID+"/reject", hr, map[string]any{"reason": "no"}), 422, "a reason")
	if r := apitest.JSON[payrollLoan](t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+rej.ID+"/reject", hr, map[string]any{"reason": "Please apply after the appraisal"}), 200); r.Loan.Status != "rejected" {
		t.Fatalf("rejected: %+v", r)
	}

	// Payroll's list.
	l := apitest.JSON[payrollLoans](t, e.Do(http.MethodGet, "/api/v1/payroll/loans", k.pay, nil), 200)
	if l.Counts.Pending != 1 || len(l.Requests) != 1 || l.Requests[0].Employee.Code != "ATS-000001" || len(l.Active) != 0 {
		t.Fatalf("list: %+v", l)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/loans", k.fin, nil), 403, "a run viewer")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/loans", a, nil), 403, "an employee")
	e.Grant(e.User(apitest.TenantB, "payroll@tenant-b.example", "Payroll B"), "payroll.salary.view")
	if b := apitest.JSON[payrollLoans](t, e.Do(http.MethodGet, "/api/v1/payroll/loans", e.SignIn("payroll@tenant-b.example"), nil), 200); len(b.Requests)+len(b.Active) != 0 {
		t.Fatalf("tenant B sees: %+v", b)
	}

	// Approved: recovered from this month's regular run.
	ok := apitest.JSON[payrollLoan](t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+adv.ID+"/approve", k.pay, nil), 200)
	if ok.Loan.Status != "active" || ok.Loan.StartPeriod == nil || *ok.Loan.StartPeriod != "2026-12" || ok.Loan.Outstanding != "30000.00" {
		t.Fatalf("approved: %+v", ok)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+adv.ID+"/approve", k.pay, nil), 409, "not_pending")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+rej.ID+"/settle", hr, map[string]any{"reason": "Rejected already"}), 409, "not_active")

	dec := k.open("2026-12", "2026-12-30")
	k.compute(dec)
	line := k.ashaLine(dec)
	if !hasItem(line, "ADV", "10000.00") || slices.Contains(line.Flags, "loan_short") {
		t.Fatalf("December line: %+v", line)
	}
	k.approve(dec)
	apitest.Status(t, e.Do(http.MethodPost, k.path(dec)+"/disburse", k.pay, nil), 200, "paid")
	m = me()
	if len(m.Loans) != 1 || m.Loans[0].Recovered != "10000.00" || m.Loans[0].Outstanding != "20000.00" || m.Loans[0].Recoveries != 1 || m.Loans[0].Status != "active" {
		t.Fatalf("after December: %+v", m.Loans)
	}
	l = apitest.JSON[payrollLoans](t, e.Do(http.MethodGet, "/api/v1/payroll/loans", k.pay, nil), 200)
	if l.Counts.Active != 1 || l.Outstanding != "20000.00" || l.RecoveredLast.Period == nil || *l.RecoveredLast.Period != "2026-12" || l.RecoveredLast.Recovered != "10000.00" {
		t.Fatalf("list after December: %+v", l)
	}

	// Settled early: the next run recovers the rest (interest-free, so all of it).
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+adv.ID+"/settle", a, map[string]any{"reason": "Paying it off"}), 403, "not the borrower")
	jan := k.open("2027-01", "2027-01-30")
	k.compute(jan)
	s := apitest.JSON[payrollLoan](t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+adv.ID+"/settle", hr, map[string]any{"reason": "Asked to repay the balance"}), 200)
	if s.Loan.SettleReason == nil {
		t.Fatalf("settling: %+v", s)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+adv.ID+"/settle", hr, map[string]any{"reason": "Again"}), 409, "settling")
	changed := apitest.JSON[runDetail](t, e.Do(http.MethodGet, k.path(jan), k.pay, nil), 200)
	if !slices.Contains(changed.InputsChanged, "loans") {
		t.Fatalf("January after the settlement: %+v", changed.InputsChanged)
	}
	// Not approved as computed: a loan decision since, or another run's recoveries, changes what is due.
	problem(t, e.Do(http.MethodPost, k.path(jan)+"/approve", k.chk, nil), 409, "inputs_changed")
	k.compute(jan)
	if line = k.ashaLine(jan); !hasItem(line, "ADV", "20000.00") {
		t.Fatalf("January line: %+v", line)
	}
	k.approve(jan)
	l = apitest.JSON[payrollLoans](t, e.Do(http.MethodGet, "/api/v1/payroll/loans", k.pay, nil), 200)
	if l.Counts.Active != 0 || l.Outstanding != "0.00" {
		t.Fatalf("closed: %+v", l)
	}
	if m = me(); !m.Advance.Available {
		t.Fatalf("a closed advance is not open: %s %+v", reason(m.Advance), m.Loans)
	}

	var n int
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT count(*) FROM audit_events WHERE action LIKE 'loan.%'`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	// 3 requested, 1 cancelled, 1 rejected, 1 approved, 1 settled, and 4 lists read (one in tenant B).
	if n != 11 {
		t.Fatalf("loan audit events: %d", n)
	}
	// IMP-135: each decision reaches the borrower only; a cancellation nobody.
	e.WantNotified("loan.approved", "asha@tenant-a.example")
	e.WantNotified("loan.rejected", "pay@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type LIKE 'loan.%' AND (title ~ '[0-9]' OR title ILIKE '%appraisal%')`) != 0 {
		t.Fatal("no amount or reason in a loan title")
	}
}
