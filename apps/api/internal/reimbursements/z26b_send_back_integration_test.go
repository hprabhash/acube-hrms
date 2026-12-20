//go:build integration

package reimbursements_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type sentBack struct {
	ID, Number, Status string
	SentBack           *struct {
		Note, At     string
		ClaimedAgain *string
	}
	Replaces *string
}

// Z-26b (owner decision D-18 (2)): payroll sends a claim back with a note; the employee is told,
// the claim no longer counts against the limit, and the employee claims again, once, naming it.
func TestClaimSendBack(t *testing.T) {
	e := apitest.New(t)
	pay := e.User(apitest.TenantA, "sendback-pay@tenant-a.example", "Payroll person")
	e.Grant(pay, "payroll.settings.manage", "payroll.salary.manage")
	p := e.SignIn("sendback-pay@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")

	cs := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, map[string]any{"billThreshold": "1000000.00", "managerFirst": false,
		"benefitTypesEnabled": false}, "If-Match", cs.Version), 200, "claims straight to payroll")
	ty := apitest.JSON[claimType](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, map[string]any{"code": "TAXI", "name": "Taxi", "group": "business",
		"limit": "1000.00", "period": "year", "limitNote": "", "proof": "Receipt", "billRequired": false, "managerStep": false, "taxTreatment": "exempt",
		"active": true, "sortOrder": 1}, "Idempotency-Key", "sb-type"), 201)

	submit := func(key, value string, replaces string, want int) sentBack {
		t.Helper()
		body := map[string]any{"typeId": ty.ID, "expenseDate": "2026-11-21", "value": value, "purpose": "Client visit", "billKept": true}
		if replaces != "" {
			body["replacesClaimId"] = replaces
		}
		w := e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, body, "Idempotency-Key", key)
		if want != 201 {
			apitest.Status(t, w, want, key)
			return sentBack{Status: w.Body.String()}
		}
		return apitest.JSON[sentBack](t, w, 201)
	}
	first := submit("s1", "800.00", "", 201)
	other := submit("s2", "100.00", "", 201)
	if got := submit("s3", "200.00", "", 422); !has(got.Status, "over_limit") {
		t.Fatalf("the limit counts both: %s", got.Status)
	}

	back := "/api/v1/payroll/reimbursements/" + first.ID + "/send-back"
	if body := apitest.Status(t, e.Do(http.MethodPost, back, p, map[string]any{"note": "x"}), 422, "a short note"); !has(body, "/note") {
		t.Fatalf("note: %s", body)
	}
	apitest.Status(t, e.Do(http.MethodPost, back, a, map[string]any{"note": "My own"}), 403, "not the claimant")
	got := apitest.JSON[struct{ Claim sentBack }](t, e.Do(http.MethodPost, back, p, map[string]any{"note": "Attach the cab receipt"}), 200)
	if got.Claim.Status != "sent_back" || got.Claim.SentBack == nil || got.Claim.SentBack.Note != "Attach the cab receipt" || got.Claim.SentBack.ClaimedAgain != nil {
		t.Fatalf("sent back: %+v", got.Claim)
	}
	if body := apitest.Status(t, e.Do(http.MethodPost, back, p, map[string]any{"note": "Again"}), 409, "only a claim waiting for payroll"); !has(body, "not_pending") {
		t.Fatalf("twice: %s", body)
	}
	e.WantNotified("claim.sent_back", "asha@tenant-a.example")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'reimbursement.sent_back'`) != 1 {
		t.Fatal("audited once")
	}

	// The limit no longer counts it; the employee claims again, once, naming it.
	if got := submit("s4", "300.00", other.ID, 422); !has(got.Status, "/replacesClaimId") {
		t.Fatalf("only a claim that was sent back: %s", got.Status)
	}
	again := submit("s5", "850.00", first.ID, 201)
	if again.Replaces == nil || *again.Replaces != first.Number {
		t.Fatalf("claimed again: %+v", again)
	}
	if got := submit("s6", "10.00", first.ID, 409); !has(got.Status, "claimed_again") {
		t.Fatalf("once: %s", got.Status)
	}
	mine := apitest.JSON[struct{ Claims []sentBack }](t, e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil), 200)
	for _, c := range mine.Claims {
		if c.ID == first.ID && (c.SentBack == nil || c.SentBack.ClaimedAgain == nil || *c.SentBack.ClaimedAgain != again.Number) {
			t.Fatalf("the claim sent back names the one made again: %+v", c)
		}
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+first.ID+"/withdraw", a, nil), 409, "a claim sent back is final")
	if l := apitest.JSON[struct{ Claims []struct{ Claim sentBack } }](t, e.Do(http.MethodGet, "/api/v1/payroll/reimbursements?status=sent_back", p, nil), 200); len(l.Claims) != 1 {
		t.Fatalf("payroll filters by sent_back: %+v", l)
	}
}
