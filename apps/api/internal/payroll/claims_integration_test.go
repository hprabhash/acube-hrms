//go:build integration

package payroll_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type paidClaim struct {
	ID, Number, Status, Value string
	PaidPeriod                *string
}

// IMP-112 (CLM-001): verified claims are paid with the next regular run, taxed by treatment and
// regime, never twice; a claim verified after computing makes the run stale; paid once the run is.
func TestClaimsPaidWithSalary(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	a := e.SignIn("Asha@tenant-a.example")

	// The tax treatments under test are the IMP-111 benefit types, added as the company's own (the
	// suggested set is the owner's business types since 2026-12-16), with the company's claim
	// settings (IMP-166) out of the way: benefit types on, no bill upload in reach, the type decides
	// the manager step.
	type claimType struct{ ID, Code string }
	var types []claimType
	for _, ty := range []map[string]any{
		{"code": "FUEL", "name": "Fuel & vehicle upkeep", "limit": "1600.00", "period": "month", "taxTreatment": "exempt"},
		{"code": "BOOKS", "name": "Books & learning", "limit": "6000.00", "period": "year", "taxTreatment": "taxable"},
		{"code": "LTA", "name": "Leave travel (LTA)", "limit": "30000.00", "period": "year", "taxTreatment": "old_regime"},
	} {
		ty["group"], ty["limitNote"], ty["proof"], ty["billRequired"], ty["managerStep"], ty["active"], ty["sortOrder"] = "benefit", "", "Bills", true, false, true, 1
		types = append(types, apitest.JSON[claimType](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", k.pay, ty, "Idempotency-Key", "t-"+ty["code"].(string)), 201))
	}
	cs := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/claim-settings", k.pay, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", k.pay, map[string]any{"billThreshold": "1000000.00", "managerFirst": false,
		"benefitTypesEnabled": true}, "If-Match", cs.Version), 200, "the claim settings out of the way")
	typeID := func(code string) string {
		for _, x := range types {
			if x.Code == code {
				return x.ID
			}
		}
		t.Fatalf("no type %s", code)
		return ""
	}
	n := 0
	claim := func(code, day, value string) paidClaim {
		t.Helper()
		n++
		return apitest.JSON[paidClaim](t, e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{
			"typeId": typeID(code), "expenseDate": day, "value": value, "purpose": "Claim for the test", "billKept": true,
		}, "Idempotency-Key", "k"+string(rune('a'+n))), 201)
	}
	verify := func(c paidClaim) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+c.ID+"/verify", k.pay, nil), 200, "verify "+c.Number)
	}
	mine := func() map[string]paidClaim {
		out := map[string]paidClaim{}
		for _, c := range apitest.JSON[struct{ Claims []paidClaim }](t, e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil), 200).Claims {
			out[c.ID] = c
		}
		return out
	}

	// November computed before any claim is verified.
	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	base := k.ashaLine(nov)

	fuel := claim("FUEL", "2026-11-10", "1600.00")
	books := claim("BOOKS", "2026-11-12", "6000.00")
	lta := claim("LTA", "2026-11-15", "20000.00")
	waiting := claim("FUEL", "2026-11-20", "500.00")
	december := claim("FUEL", "2026-12-02", "1200.00")
	if fuel.Status != "approved" || fuel.PaidPeriod != nil {
		t.Fatalf("a fuel claim goes to payroll, unpaid: %+v", fuel)
	}
	for _, c := range []paidClaim{fuel, books, lta, december} {
		verify(c)
	}

	// Verified since computing: November is stale until computed again.
	changed := apitest.JSON[runDetail](t, e.Do(http.MethodGet, k.path(nov), k.pay, nil), 200)
	if !slices.Contains(changed.InputsChanged, "claims") {
		t.Fatalf("inputs changed: %+v", changed.InputsChanged)
	}
	problem(t, e.Do(http.MethodPost, k.path(nov)+"/approve", k.chk, nil), 409, "inputs_changed")
	k.compute(nov)
	line := k.ashaLine(nov)
	if !hasItem(line, "RB_FUEL", "1600.00") || !hasItem(line, "RB_BOOKS", "6000.00") || !hasItem(line, "RB_LTA", "20000.00") {
		t.Fatalf("November items: %+v", line.Items)
	}
	// Books and leave travel (new regime) are taxed, fuel is not; none counts for PF, ESI or PT.
	if got, want := money(t, line.Gross)-money(t, base.Gross), int64(2760000); got != want {
		t.Errorf("gross rose by %d paise, want %d", got, want)
	}
	if got, want := money(t, line.ProjectedTaxable)-money(t, base.ProjectedTaxable), int64(2600000); got != want {
		t.Errorf("projected taxable rose by %d paise, want %d (once, not every month)", got, want)
	}
	if line.Epf != base.Epf || line.Esi != base.Esi || line.Pt != base.Pt {
		t.Errorf("statutory changed: %+v, was %+v", line, base)
	}
	// Asha's November projection stays under the new regime's rebate with or without the claims, so
	// TDS is unchanged here; payrun's TestTaxableClaimTaxedOnce shows it rising above the rebate.
	if line.Tds != base.Tds {
		t.Errorf("tds %s, was %s", line.Tds, base.Tds)
	}

	// Approved is not yet paid; paid once disbursed.
	k.approve(nov)
	if m := mine(); m[fuel.ID].PaidPeriod != nil {
		t.Fatalf("paid before disbursing: %+v", m[fuel.ID])
	}
	apitest.Status(t, e.Do(http.MethodPost, k.path(nov)+"/disburse", k.pay, nil), 200, "November paid")
	m := mine()
	for _, c := range []paidClaim{fuel, books, lta} {
		if p := m[c.ID].PaidPeriod; p == nil || *p != "2026-11" {
			t.Errorf("%s paid: %v", c.Number, p)
		}
	}
	if m[december.ID].PaidPeriod != nil || m[waiting.ID].PaidPeriod != nil {
		t.Errorf("unpaid claims: %+v %+v", m[december.ID], m[waiting.ID])
	}
	pl := apitest.JSON[struct {
		Claims []struct{ Claim paidClaim }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/reimbursements?status=verified", k.pay, nil), 200)
	for _, c := range pl.Claims {
		if c.Claim.ID == fuel.ID && (c.Claim.PaidPeriod == nil || *c.Claim.PaidPeriod != "2026-11") {
			t.Errorf("payroll sees: %+v", c.Claim)
		}
	}

	// December pays December's claim and nothing paid before.
	dec := k.open("2026-12", "2026-12-30")
	k.compute(dec)
	line = k.ashaLine(dec)
	if !hasItem(line, "RB_FUEL", "1200.00") || hasItem(line, "RB_BOOKS", "6000.00") || hasItem(line, "RB_LTA", "20000.00") {
		t.Fatalf("December items: %+v", line.Items)
	}

	var rows int
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT count(*) FROM payroll_run_claim_payments`).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 4 {
		t.Fatalf("payment rows: %d", rows)
	}
}
