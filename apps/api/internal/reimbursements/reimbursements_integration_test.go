//go:build integration

package reimbursements_test

import (
	"maps"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type claimType struct {
	ID, Code, Name, Group, Period, TaxTreatment, Version, Source string
	Limit                                                        *string
	BillRequired, ManagerStep, Active                            bool
}
type claim struct {
	ID, Number, Status, Value, ExpenseDate string
	Type                                   struct{ Code string }
	Approver, RejectReason                 *string
	Project                                *struct{ Name string }
	BillKept                               bool
}
type mine struct {
	TaxYear  struct{ Start, End string }
	Approver *string
	Types    []struct {
		Type            claimType
		YearLimit, Left *string
		Used            string
	}
	Claims []claim
	Totals struct {
		Claimed, Waiting, Verified            string
		Claims, WaitingClaims, VerifiedClaims int
	}
}
type person struct{ Code string }
type payrollClaim struct {
	Employee person
	Claim    claim
}
type team struct {
	Waiting      int
	WaitingTotal string
	Claims       []struct {
		Employee person
		Claim    claim
		Approval struct {
			RequestID, StepID string
			Pending           bool
		}
	}
}
type types struct {
	Suggested struct {
		Source  string
		Missing int
	}
	Data []claimType
}

func has(body, want string) bool { return strings.Contains(body, want) }

// IMP-111 (CLM-001): claim types, claims within the provisional rules, the manager step through
// the approvals inbox, payroll's verification (never one's own), withdrawal and isolation.
func TestReimbursements(t *testing.T) {
	e := apitest.New(t)
	pay := e.User(apitest.TenantA, "claims-pay@tenant-a.example", "Payroll person")
	e.Grant(pay, "payroll.settings.manage", "payroll.salary.manage")
	e.Exec(`INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000150', 'Pay', 'Person', '2025-01-06', 'active')`, apitest.TenantA, pay)
	hr := e.User(apitest.TenantA, "claims-hr@tenant-a.example", "HR person")
	e.Grant(hr, "leave.manage")
	p := e.SignIn("claims-pay@tenant-a.example")
	h := e.SignIn("claims-hr@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")

	// Types: none until payroll adds them; the suggested set once, from its source.
	if got := apitest.JSON[types](t, e.Do(http.MethodGet, "/api/v1/payroll/claim-types", p, nil), 200); len(got.Data) != 0 || got.Suggested.Missing != 6 || got.Suggested.Source == "" {
		t.Fatalf("a new company: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/claim-types", a, nil), 403, "an employee does not manage types")
	// Empty lists are [] as the contract says, never null (IMP-113 found the web crashing on null).
	if w := e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil); !has(w.Body.String(), `"types":[]`) {
		t.Errorf("no types yet: %s", w.Body)
	}
	if w := e.Do(http.MethodGet, "/api/v1/team/reimbursements", a, nil); !has(w.Body.String(), `"claims":[]`) {
		t.Errorf("no team claims: %s", w.Body)
	}
	added := apitest.JSON[types](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types/suggested", p, nil), 200)
	// The owner's six types since 2026-12-16 (IMP-166).
	if len(added.Data) != 6 || added.Suggested.Missing != 0 {
		t.Fatalf("suggested: %+v", added)
	}
	byCode := map[string]claimType{}
	for _, ty := range added.Data {
		byCode[ty.Code] = ty
	}
	if again := apitest.JSON[types](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types/suggested", p, nil), 200); len(again.Data) != 6 {
		t.Fatalf("adding again adds nothing: %d", len(again.Data))
	}
	// This test keeps to the IMP-111 rules: the earlier suggested FUEL, PHONE and HOTEL are added as
	// the company's own, and the company's claim settings (IMP-166; TestClaimSettings) are set out of
	// the way: no bill upload threshold in reach, benefit types on, the type decides the manager step.
	for _, ty := range []map[string]any{
		{"code": "FUEL", "name": "Fuel & vehicle upkeep", "group": "benefit", "limit": "1600.00", "period": "month", "billRequired": true, "managerStep": false},
		{"code": "PHONE", "name": "Phone & internet", "group": "benefit", "limit": "1000.00", "period": "month", "billRequired": true, "managerStep": false},
		{"code": "HOTEL", "name": "Hotel stay", "group": "business", "limit": nil, "period": "none", "billRequired": false, "managerStep": true},
	} {
		ty["limitNote"], ty["proof"], ty["taxTreatment"], ty["active"], ty["sortOrder"] = "", "Bills", "exempt", true, 15
		c := apitest.JSON[claimType](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, ty, "Idempotency-Key", "own-"+ty["code"].(string)), 201)
		byCode[c.Code] = c
	}
	cs := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, map[string]any{"billThreshold": "1000000.00", "managerFirst": false,
		"benefitTypesEnabled": true}, "If-Match", cs.Version), 200, "the claim settings out of the way")
	gift := map[string]any{"code": "GIFT", "name": "Festival gift", "group": "benefit", "limit": "5000.00", "period": "year", "limitNote": "",
		"proof": "Invoice", "billRequired": true, "managerStep": false, "taxTreatment": "taxable", "active": true, "sortOrder": 20}
	g := apitest.JSON[claimType](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, gift, "Idempotency-Key", "t1"), 201)
	if w := e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, gift, "Idempotency-Key", "t2"); apitest.Status(t, w, 409, "one code") != "" && !has(w.Body.String(), "code_taken") {
		t.Fatalf("code: %s", w.Body.String())
	}
	long := maps.Clone(gift)
	long["code"] = "FESTIVAL_GIFT_2026"
	if w := e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, long, "Idempotency-Key", "t2b"); apitest.Status(t, w, 422, "a code over 17 characters") != "" && !has(w.Body.String(), "/code") {
		t.Fatalf("long code: %s", w.Body.String())
	}
	bad := map[string]any{}
	for k, v := range gift {
		bad[k] = v
	}
	bad["code"], bad["limit"] = "GIFT2", nil
	if w := e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, bad, "Idempotency-Key", "t3"); apitest.Status(t, w, 422, "a period needs a limit") != "" && !has(w.Body.String(), "/limit") {
		t.Fatalf("limit: %s", w.Body.String())
	}
	upd := map[string]any{}
	for k, v := range gift {
		if k != "code" {
			upd[k] = v
		}
	}
	upd["active"] = false
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/claim-types/"+g.ID, p, upd), 428, "If-Match needed")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/claim-types/"+g.ID, p, upd, "If-Match", `"1"`), 412, "a stale version")
	if g2 := apitest.JSON[claimType](t, e.Do(http.MethodPut, "/api/v1/payroll/claim-types/"+g.ID, p, upd, "If-Match", g.Version), 200); g2.Active || g2.Code != "GIFT" {
		t.Fatalf("changed: %+v", g2)
	}

	// The employee's view: active types with the year's limit, the approver (HR, the fallback).
	m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil), 200)
	if len(m.Types) != 9 || m.Approver == nil || *m.Approver != "HR person" || m.TaxYear.Start != "2026-04-01" || m.TaxYear.End != "2027-03-31" {
		t.Fatalf("mine: %+v", m)
	}
	for _, x := range m.Types {
		if x.Type.Code == "FUEL" && (x.YearLimit == nil || *x.YearLimit != "19200.00" || x.Used != "0.00" || *x.Left != "19200.00") {
			t.Fatalf("fuel: %+v", x)
		}
	}

	submit := func(s apitest.Session, key, typ, date, value string, bill bool, want int) claim {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/me/reimbursements", s, map[string]any{"typeId": byCode[typ].ID, "expenseDate": date, "value": value,
			"purpose": "Workshop travel", "billKept": bill}, "Idempotency-Key", key)
		if want != 201 {
			apitest.Status(t, w, want, typ+" "+value)
			return claim{Status: w.Body.String()}
		}
		return apitest.JSON[claim](t, w, 201)
	}
	// Business expenses go to the approver; tax-free benefits straight to payroll.
	hotel := submit(a, "c1", "HOTEL", "2026-11-21", "8900.00", false, 201)
	if hotel.Status != "submitted" || hotel.Approver == nil || !strings.HasPrefix(hotel.Number, "RC-2026-") {
		t.Fatalf("hotel: %+v", hotel)
	}
	fuel := submit(a, "c2", "FUEL", "2026-11-02", "12800.00", true, 201)
	if fuel.Status != "approved" || fuel.Approver != nil {
		t.Fatalf("fuel: %+v", fuel)
	}
	for _, c := range []struct {
		key, typ, date, value string
		bill                  bool
		want                  string
	}{
		{"c3", "FUEL", "2026-11-03", "6401.00", true, "over_limit"},
		{"c4", "PHONE", "2026-11-03", "500.00", false, "bill_required"},
		{"c5", "HOTEL", "2099-01-01", "500.00", true, "/expenseDate"},
		{"c6", "HOTEL", "2024-03-31", "500.00", true, "/expenseDate"},
		{"c7", "HOTEL", "2026-11-03", "0.00", true, "/value"},
	} {
		if got := submit(a, c.key, c.typ, c.date, c.value, c.bill, 422); !has(got.Status, c.want) {
			t.Fatalf("%s %s: %s", c.typ, c.value, got.Status)
		}
	}
	if w := e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{"typeId": g.ID, "expenseDate": "2026-11-03", "value": "100.00",
		"purpose": "Gift", "billKept": true}, "Idempotency-Key", "c8"); apitest.Status(t, w, 422, "inactive type") != "" && !has(w.Body.String(), "/typeId") {
		t.Fatalf("inactive: %s", w.Body.String())
	}
	if w := e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{"typeId": byCode["HOTEL"].ID, "expenseDate": "2026-11-03", "value": "100.00",
		"purpose": "Hotel", "billKept": true, "projectId": "00000000-0000-7000-8000-00000000ffff"}, "Idempotency-Key", "c9"); apitest.Status(t, w, 422, "not my project") != "" && !has(w.Body.String(), "/projectId") {
		t.Fatalf("project: %s", w.Body.String())
	}
	if m = apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil), 200); m.Totals.Claimed != "21700.00" || m.Totals.WaitingClaims != 2 || len(m.Claims) != 2 {
		t.Fatalf("totals: %+v", m.Totals)
	}
	for _, x := range m.Types {
		if x.Type.Code == "FUEL" && (x.Used != "12800.00" || *x.Left != "6400.00") {
			t.Fatalf("fuel used: %+v", x)
		}
	}

	// The approver: the claim in the team list and the inbox; payroll cannot skip the step.
	tm := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/reimbursements", h, nil), 200)
	if tm.Waiting != 1 || tm.WaitingTotal != "8900.00" || len(tm.Claims) != 1 || tm.Claims[0].Claim.ID != hotel.ID || !tm.Claims[0].Approval.Pending {
		t.Fatalf("team: %+v", tm)
	}
	if mineTeam := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/reimbursements", a, nil), 200); len(mineTeam.Claims) != 0 {
		t.Fatalf("Asha approves nothing: %+v", mineTeam)
	}
	// KL-129: the approver's delegate today sees the waiting claim too, with the step to decide.
	del := e.User(apitest.TenantA, "claims-delegate@tenant-a.example", "Delegate person")
	e.Grant(del, "approvals.decide")
	e.Exec(`INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
		VALUES ($1, $2, $3, current_date - 1, current_date + 1, 'Fictional: on leave')`, apitest.TenantA, hr, del)
	if dt := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/reimbursements", e.SignIn("claims-delegate@tenant-a.example"), nil), 200); dt.Waiting != 1 ||
		len(dt.Claims) != 1 || dt.Claims[0].Approval.StepID != tm.Claims[0].Approval.StepID || !dt.Claims[0].Approval.Pending {
		t.Fatalf("the delegate's team list: %+v", dt)
	}
	if w := e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+hotel.ID+"/verify", p, nil); apitest.Status(t, w, 409, "not yet approved") != "" && !has(w.Body.String(), "not_pending") {
		t.Fatalf("skip: %s", w.Body.String())
	}
	step := "/api/v1/approvals/requests/" + tm.Claims[0].Approval.RequestID + "/steps/" + tm.Claims[0].Approval.StepID + "/decision"
	apitest.Status(t, e.Do(http.MethodPost, step, h, map[string]any{"decision": "approve"}), 200, "the approver approves in the inbox")
	if m = apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil), 200); m.Claims[0].Status != "approved" && m.Claims[1].Status != "approved" {
		t.Fatalf("after the manager: %+v", m.Claims)
	}

	// Payroll verifies or rejects with a reason; withdrawals; never one's own.
	list := apitest.JSON[struct {
		ToVerify, Verified, MissingBills int
		ToVerifyTotal                    string
		Claims                           []payrollClaim
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/reimbursements", p, nil), 200)
	if list.ToVerify != 2 || list.ToVerifyTotal != "21700.00" || list.MissingBills != 1 || len(list.Claims) != 2 || list.Claims[0].Employee.Code != "ATS-000001" {
		t.Fatalf("payroll list: %+v", list)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'reimbursement.list_viewed'`) != 1 {
		t.Fatal("reading the list is audited")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/reimbursements", a, nil), 403, "an employee does not read everyone's")
	if w := e.Do(http.MethodGet, "/api/v1/payroll/reimbursements?status=paid", p, nil); apitest.Status(t, w, 422, "an unknown status") != "" && !has(w.Body.String(), "/status") {
		t.Errorf("unknown status: %s", w.Body)
	}
	if v := apitest.JSON[payrollClaim](t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+hotel.ID+"/verify", p, nil), 200); v.Claim.Status != "verified" {
		t.Fatalf("verified: %+v", v)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+hotel.ID+"/withdraw", a, nil), 409, "a verified claim is not withdrawn")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+fuel.ID+"/reject", p, map[string]any{"reason": "x"}), 422, "a reason")
	if r := apitest.JSON[payrollClaim](t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+fuel.ID+"/reject", p, map[string]any{"reason": "Bills are for a personal car"}), 200); r.Claim.Status != "rejected" || r.Claim.RejectReason == nil {
		t.Fatalf("rejected: %+v", r)
	}
	phone := submit(a, "c10", "PHONE", "2026-11-10", "1000.00", true, 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+phone.ID+"/withdraw", p, nil), 404, "only one's own")
	if wd := apitest.JSON[claim](t, e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+phone.ID+"/withdraw", a, nil), 200); wd.Status != "withdrawn" {
		t.Fatalf("withdrawn: %+v", wd)
	}
	hotel2 := submit(a, "c11", "HOTEL", "2026-11-22", "3000.00", true, 201)
	if wd := apitest.JSON[claim](t, e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+hotel2.ID+"/withdraw", a, nil), 200); wd.Status != "withdrawn" {
		t.Fatalf("withdrawn before the manager: %+v", wd)
	}
	if e.Count(`SELECT count(*) FROM approval_requests r JOIN reimbursement_claims c ON c.approval_request_id = r.id WHERE c.id = $1 AND r.status = 'cancelled'`, hotel2.ID) != 1 {
		t.Fatal("its approval request is withdrawn too")
	}
	own := submit(p, "c12", "FUEL", "2026-11-05", "500.00", true, 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+own.ID+"/verify", p, nil), 403, "never one's own")

	// Isolation: another company sees none of it.
	o := e.User(apitest.TenantB, "claims-pay@tenant-b.example", "Other payroll")
	e.Grant(o, "payroll.salary.manage", "payroll.settings.manage")
	ob := e.SignIn("claims-pay@tenant-b.example")
	if got := apitest.JSON[struct{ Claims []payrollClaim }](t, e.Do(http.MethodGet, "/api/v1/payroll/reimbursements", ob, nil), 200); len(got.Claims) != 0 {
		t.Fatalf("another company: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+fuel.ID+"/verify", ob, nil), 404, "nor decides it")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('reimbursement.submitted', 'reimbursement.verified', 'reimbursement.rejected', 'reimbursement.withdrawn', 'claim_type.suggested_added', 'claim_type.created', 'claim_type.updated')`) != 15 {
		t.Fatal("decisions are audited")
	}
	// IMP-135: the approver hears of each business claim; payroll of each claim that reaches it
	// (never its own); Asha of each decision; another company of nothing. No amount in a title.
	e.WantNotified("claim.approval_requested", "claims-hr@tenant-a.example,claims-hr@tenant-a.example")
	e.WantNotified("claim.manager_approved", "asha@tenant-a.example")
	e.WantNotified("claim.submitted", "claims-pay@tenant-a.example,claims-pay@tenant-a.example,claims-pay@tenant-a.example")
	e.WantNotified("claim.approved", "asha@tenant-a.example")
	e.WantNotified("claim.rejected", "asha@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE title ~ '[0-9]' OR title ILIKE '%personal car%'`) != 0 {
		t.Fatal("no amount or reason in a title")
	}
}
