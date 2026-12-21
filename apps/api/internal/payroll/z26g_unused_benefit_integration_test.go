//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// unusedOf is a line's unused-benefit payout of a claim type, in paise; ok is false without one.
func unusedOf(t *testing.T, l runLine, code string) (v int64, name string, ok bool) {
	t.Helper()
	for _, i := range l.Items {
		if i.Code == "UB_"+code {
			return money(t, i.Value), i.Name, true
		}
	}
	return 0, "", false
}

// Z-26g (owner decision D-18 (8)): a benefit type set to pay out its unused yearly limit is paid
// with the tax year's last monthly run (March): the limit for the months of the tax year employed,
// less what was claimed of it. Off by default, per type, and only while benefit types are on.
func TestUnusedBenefitsArePaidWithMarchsRun(t *testing.T) {
	k := newRunKit(t)
	k.e.Exec(`UPDATE claim_settings SET benefit_types_enabled = true, bill_threshold = 1000000 WHERE tenant_id = $1`, apitest.TenantA)
	k.e.Exec(`INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment, source, pay_unused)
		VALUES ($1, 'LTA_U', 'Leave travel', 'benefit', 30000, 'year', false, false, 'old_regime', 'test', true),
		       ($1, 'BOOK_U', 'Books', 'benefit', 6000, 'year', false, false, 'taxable', 'test', false)`, apitest.TenantA)
	a := k.e.SignIn("asha@tenant-a.example")
	var typeID string
	for _, ty := range apitest.JSON[struct {
		Types []struct{ Type struct{ ID, Code string } }
	}](t, k.e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil), 200).Types {
		if ty.Type.Code == "LTA_U" {
			typeID = ty.Type.ID
		}
	}
	apitest.Status(t, k.e.Do(http.MethodPost, "/api/v1/me/reimbursements", a, map[string]any{"typeId": typeID, "expenseDate": "2026-11-21",
		"value": "10000.00", "purpose": "Home town trip", "billKept": true}, "Idempotency-Key", "ub-1"), 201, "Asha's leave travel claim")
	// Months of the 2026-27 tax year Asha was employed, from her joining month.
	joined := k.e.Count(`SELECT (extract(year FROM joining_date) * 100 + extract(month FROM joining_date))::int FROM employees WHERE id = $1`, asha)
	months := int64(12)
	if joined >= 202604 {
		months = int64(12 - ((joined/100-2026)*12 + joined%100 - 4))
	}
	want := (3000000*months+6)/12 - 1000000

	feb := k.open("2027-02", "2027-02-26")
	k.compute(feb)
	if _, _, ok := unusedOf(t, k.ashaLine(feb), "LTA_U"); ok {
		t.Fatal("February pays the unused benefit")
	}
	mar := k.open("2027-03", "2027-03-31")
	k.compute(mar)
	v, name, ok := unusedOf(t, k.ashaLine(mar), "LTA_U")
	if !ok || v != want || name != "Unused Leave travel, tax year 2026-27" {
		t.Fatalf("Asha's March payout %d %q (found %v), want %d", v, name, ok, want)
	}
	if _, _, ok := unusedOf(t, k.ashaLine(mar), "BOOK_U"); ok {
		t.Fatal("a type without the payout paid out")
	}
	lines := apitest.JSON[list[runLine]](t, k.e.Do(http.MethodGet, k.path(mar)+"/lines", k.fin, nil), 200).Data
	pav := apitest.JSON[runLine](t, k.e.Do(http.MethodGet, k.path(mar)+"/lines/"+findLine(t, lines, "ATS-000077").ID, k.fin, nil), 200)
	if v, _, ok := unusedOf(t, pav, "LTA_U"); !ok || v != 3000000 {
		t.Fatalf("a whole year employed and nothing claimed: %d (found %v), want the limit", v, ok)
	}
	k.e.Exec(`UPDATE claim_settings SET benefit_types_enabled = false WHERE tenant_id = $1`, apitest.TenantA)
	k.compute(mar)
	if _, _, ok := unusedOf(t, k.ashaLine(mar), "LTA_U"); ok {
		t.Fatal("benefit types off, nothing is paid out")
	}
}
