//go:build integration

package reimbursements_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-26c (owner decision D-18 (3)): a claim type's own bill threshold, falling back to the
// company's Rs 500.
func TestClaimTypeBillThreshold(t *testing.T) {
	e := apitest.New(t)
	pay := e.User(apitest.TenantA, "threshold-pay@tenant-a.example", "Payroll person")
	e.Grant(pay, "payroll.settings.manage", "payroll.salary.manage")
	p := e.SignIn("threshold-pay@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")
	cs := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, map[string]any{"billThreshold": "500.00", "managerFirst": false,
		"benefitTypesEnabled": false}, "If-Match", cs.Version), 200, "the company's Rs 500, no manager step")

	newType := func(code string, threshold any, want int) claimType {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, map[string]any{"code": code, "name": code + " type", "group": "business", "limit": nil,
			"period": "none", "limitNote": "", "proof": "Bills", "billRequired": false, "managerStep": false, "taxTreatment": "exempt", "active": true,
			"sortOrder": 1, "billThreshold": threshold}, "Idempotency-Key", "bt-"+code)
		if want != 201 {
			apitest.Status(t, w, want, code)
			return claimType{}
		}
		return apitest.JSON[claimType](t, w, 201)
	}
	hotel := newType("HOTEL_T", "2000.00", 201)
	taxi := newType("TAXI_T", nil, 201)
	newType("BAD_T", "-5.00", 422)
	if w := e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil); !has(w.Body.String(), `"billThreshold":"2000.00"`) || !has(w.Body.String(), `"billThreshold":null`) {
		t.Fatalf("the employee sees each type's threshold: %s", w.Body)
	}
	submit := func(key, typeID, value string, want int) string {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{"typeId": typeID, "expenseDate": "2026-11-21", "value": value,
			"purpose": "Client visit", "billKept": true}, "Idempotency-Key", key)
		return apitest.Status(t, w, want, key)
	}
	submit("b1", hotel.ID, "1500.00", 201)
	if body := submit("b2", hotel.ID, "2000.01", 422); !has(body, "/billFileIds") || !has(body, "₹2000.00") {
		t.Fatalf("above the hotel's own threshold: %s", body)
	}
	submit("b3", taxi.ID, "500.00", 201)
	if body := submit("b4", taxi.ID, "500.01", 422); !has(body, "₹500.00") {
		t.Fatalf("the company's for the taxi: %s", body)
	}
}
