//go:build integration

package reimbursements_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type rated struct {
	ID, Status string
	Limit      *struct {
		Unit, PerUnit, Quantity, Allowed, Excess string
		ManagerReason, PayrollReason             *string
	} `json:"businessLimit"`
}

// Z-26a (owner decision D-18 (1)): a claim type's business limit per km, night or day. A claim
// gives the quantity; above the rate it is flagged, not refused; the manager approves the excess
// only with a reason in the comment, and payroll verifies it only with a reason.
func TestClaimRates(t *testing.T) {
	e := apitest.New(t)
	pay := e.User(apitest.TenantA, "rates-pay@tenant-a.example", "Payroll person")
	e.Grant(pay, "payroll.settings.manage", "payroll.salary.manage")
	hr := e.User(apitest.TenantA, "rates-hr@tenant-a.example", "HR person")
	e.Grant(hr, "leave.manage")
	p := e.SignIn("rates-pay@tenant-a.example")
	h := e.SignIn("rates-hr@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")

	cs := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, map[string]any{"billThreshold": "1000000.00", "managerFirst": false,
		"benefitTypesEnabled": false}, "If-Match", cs.Version), 200, "no bill uploads in reach; the type decides the manager step")

	newType := func(code string, manager bool, rate any, want int) claimType {
		t.Helper()
		body := map[string]any{"code": code, "name": code + " type", "group": "business", "limit": nil, "period": "none", "limitNote": "",
			"proof": "Bills", "billRequired": false, "managerStep": manager, "taxTreatment": "exempt", "active": true, "sortOrder": 1, "businessLimit": rate}
		w := e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, body, "Idempotency-Key", "rt-"+code)
		if want != 201 {
			apitest.Status(t, w, want, code)
			return claimType{}
		}
		return apitest.JSON[claimType](t, w, 201)
	}
	hotel := newType("HOTEL_N", true, map[string]any{"unit": "night", "perUnit": "3000.00"}, 201)
	car := newType("OWN_CAR", false, map[string]any{"unit": "km", "perUnit": "11.50"}, 201)
	plain := newType("TAXI", false, nil, 201)
	newType("BAD_UNIT", false, map[string]any{"unit": "week", "perUnit": "10.00"}, 422)
	newType("BAD_RATE", false, map[string]any{"unit": "day", "perUnit": "0.00"}, 422)
	if got := apitest.JSON[types](t, e.Do(http.MethodGet, "/api/v1/payroll/claim-types", p, nil), 200); len(got.Data) != 3 {
		t.Fatalf("types: %+v", got)
	} else if w := e.Do(http.MethodGet, "/api/v1/payroll/claim-types", p, nil); !has(w.Body.String(), `"businessLimit":{"perUnit":"3000.00","unit":"night"}`) || !has(w.Body.String(), `"businessLimit":null`) {
		t.Fatalf("a type's rate: %s", w.Body)
	}

	submit := func(key, typeID, value string, qty any, want int) rated {
		t.Helper()
		body := map[string]any{"typeId": typeID, "expenseDate": "2026-11-21", "value": value, "purpose": "Client workshop", "billKept": true}
		if qty != nil {
			body["quantity"] = qty
		}
		w := e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, body, "Idempotency-Key", key)
		if want != 201 {
			apitest.Status(t, w, want, key)
			return rated{Status: w.Body.String()}
		}
		return apitest.JSON[rated](t, w, 201)
	}
	if got := submit("q1", hotel.ID, "8000.00", nil, 422); !has(got.Status, "/quantity") || !has(got.Status, "required") {
		t.Fatalf("a rated type needs the quantity: %s", got.Status)
	}
	if got := submit("q2", plain.ID, "800.00", "2", 422); !has(got.Status, "not_rated") {
		t.Fatalf("an unrated type takes none: %s", got.Status)
	}
	over := submit("q3", hotel.ID, "8000.00", "2", 201)
	if over.Status != "submitted" || over.Limit == nil || over.Limit.Allowed != "6000.00" || over.Limit.Excess != "2000.00" || over.Limit.Quantity != "2.00" {
		t.Fatalf("two nights at Rs 4,000: flagged, not refused: %+v", over.Limit)
	}
	within := submit("q4", car.ID, "1420.25", "123.5", 201)
	if within.Status != "approved" || within.Limit == nil || within.Limit.Excess != "0.00" || within.Limit.Allowed != "1420.25" {
		t.Fatalf("123.5 km at Rs 11.50: %+v", within.Limit)
	}
	overCar := submit("q5", car.ID, "2000.00", "100", 201)

	// The manager: the comment is the reason for the excess.
	tm := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/reimbursements", h, nil), 200)
	if len(tm.Claims) != 1 {
		t.Fatalf("team: %+v", tm)
	}
	step := "/api/v1/approvals/requests/" + tm.Claims[0].Approval.RequestID + "/steps/" + tm.Claims[0].Approval.StepID + "/decision"
	if body := apitest.Status(t, e.Do(http.MethodPost, step, h, map[string]any{"decision": "approve"}), 422, "no reason for the excess"); !has(body, "excess_reason") {
		t.Fatalf("the manager's reason: %s", body)
	}
	apitest.Status(t, e.Do(http.MethodPost, step, h, map[string]any{"decision": "approve", "comment": "Only hotel near the site"}), 200, "approved with the reason")

	// Payroll: the excess needs a reason; within the rate none.
	verify := func(id string, body any, want int) string {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+id+"/verify", p, body)
		apitest.Status(t, w, want, "verify "+id)
		return w.Body.String()
	}
	if got := verify(over.ID, nil, 422); !has(got, "/excessReason") {
		t.Fatalf("payroll's reason: %s", got)
	}
	verify(over.ID, map[string]any{"excessReason": "Agreed with the client"}, 200)
	verify(within.ID, nil, 200)
	verify(overCar.ID, map[string]any{}, 422)
	if got := verify(overCar.ID, map[string]any{"excessReason": "x"}, 422); !has(got, "/excessReason") {
		t.Fatalf("a short reason: %s", got)
	}
	list := apitest.JSON[struct{ Claims []struct{ Claim rated } }](t, e.Do(http.MethodGet, "/api/v1/payroll/reimbursements", p, nil), 200)
	for _, c := range list.Claims {
		if c.Claim.ID == over.ID && (c.Claim.Status != "verified" || c.Claim.Limit.ManagerReason == nil || *c.Claim.Limit.ManagerReason != "Only hotel near the site" ||
			c.Claim.Limit.PayrollReason == nil || *c.Claim.Limit.PayrollReason != "Agreed with the client") {
			t.Fatalf("both reasons kept: %+v", c.Claim)
		}
	}

	// A type's rate can be removed by leaving it out of an update.
	upd := map[string]any{"name": "Hotel", "group": "business", "limit": nil, "period": "none", "limitNote": "", "proof": "Bills", "billRequired": false,
		"managerStep": true, "taxTreatment": "exempt", "active": true, "sortOrder": 1}
	if got := apitest.JSON[struct{ BusinessLimit *struct{ Unit string } }](t, e.Do(http.MethodPut, "/api/v1/payroll/claim-types/"+hotel.ID, p, upd, "If-Match", hotel.Version), 200); got.BusinessLimit != nil {
		t.Fatalf("the rate removed: %+v", got)
	}
}
