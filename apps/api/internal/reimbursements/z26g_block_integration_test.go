//go:build integration

package reimbursements_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-26g (owner decision D-18 (8)): a benefit type's journey block, off by default, and the payout of
// its unused yearly limit, allowed only on a benefit type with a yearly limit.
func TestLeaveTravelJourneyBlock(t *testing.T) {
	e := apitest.New(t)
	pay := e.User(apitest.TenantA, "block-pay@tenant-a.example", "Payroll person")
	e.Grant(pay, "payroll.settings.manage", "payroll.salary.manage")
	p := e.SignIn("block-pay@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")
	cs := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, map[string]any{"billThreshold": "500.00", "managerFirst": false,
		"benefitTypesEnabled": true}, "If-Match", cs.Version), 200, "benefit types on, no manager step")

	body := func(code, group, period string, limit any, extra map[string]any) map[string]any {
		m := map[string]any{"code": code, "name": code + " type", "group": group, "limit": limit, "period": period, "limitNote": "", "proof": "Tickets",
			"billRequired": false, "managerStep": false, "taxTreatment": "old_regime", "active": true, "sortOrder": 1}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}
	create := func(key string, b map[string]any, want int) string {
		t.Helper()
		return apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, b, "Idempotency-Key", key), want, key)
	}
	plain := apitest.JSON[claimType](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, body("LTA_P", "benefit", "year", "30000.00", nil),
		"Idempotency-Key", "lta-p"), 201)
	if w := e.Do(http.MethodGet, "/api/v1/payroll/claim-types", p, nil); !has(w.Body.String(), `"journeyBlock":null`) || !has(w.Body.String(), `"payUnused":false`) {
		t.Fatalf("no block and no payout by default: %s", w.Body)
	}
	if b := create("bad1", body("BAD_A", "business", "none", nil, map[string]any{"payUnused": true}), 422); !has(b, "/payUnused") {
		t.Fatalf("no payout on a business type: %s", b)
	}
	if b := create("bad2", body("BAD_B", "benefit", "month", "1000.00", map[string]any{"payUnused": true}), 422); !has(b, "/payUnused") {
		t.Fatalf("no payout without a yearly limit: %s", b)
	}
	if b := create("bad3", body("BAD_C", "benefit", "year", "30000.00", map[string]any{"journeyBlock": map[string]any{"journeys": 0, "years": 4, "firstYear": 2026}}), 422); !has(b, "/journeyBlock") {
		t.Fatalf("a block allows a journey: %s", b)
	}
	lta := apitest.JSON[claimType](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, body("LTA_B", "benefit", "year", "30000.00",
		map[string]any{"journeyBlock": map[string]any{"journeys": 1, "years": 4, "firstYear": 2026}, "payUnused": true}), "Idempotency-Key", "lta-b"), 201)
	if w := e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil); !has(w.Body.String(), `"journeyBlock":{"firstYear":2026,"journeys":1,"years":4}`) {
		t.Fatalf("the employee sees the block: %s", w.Body)
	}

	submit := func(key, typeID, day string, want int) string {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{"typeId": typeID, "expenseDate": day, "value": "400.00",
			"purpose": "Home town trip", "billKept": true}, "Idempotency-Key", key)
		return apitest.Status(t, w, want, key)
	}
	submit("j1", lta.ID, "2025-12-20", 201) // the 2022 to 2025 block
	submit("j2", lta.ID, "2026-05-10", 201) // the 2026 to 2029 block's one journey
	if b := submit("j3", lta.ID, "2026-10-02", 422); !has(b, "/expenseDate") || !has(b, "block_used") || !has(b, "2026 to 2029") {
		t.Fatalf("a second journey in the block: %s", b)
	}
	submit("j4", plain.ID, "2026-05-10", 201)
	submit("j5", plain.ID, "2026-10-02", 201) // no block on the plain type
}
