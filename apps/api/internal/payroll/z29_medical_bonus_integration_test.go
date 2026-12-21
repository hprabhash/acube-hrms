//go:build integration

package payroll_test

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-29a (KL-141; owner decision 2026-12-16 F3; Code on Social Security 2020 s.64): the regular run of
// the month a birth's approved maternity leave starts pays the leave policy's medical bonus once, not
// when the leave policy records free pre-natal and post-natal care, and never again in a later run.
// Fictional data.
func TestTheMaternityMedicalBonus(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	const ml = "00000000-0000-7000-8000-0000000e1a29"
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days, kind, accrual) VALUES ($1, $2, 'ML', 'Maternity leave', true, NULL, 'maternity', 'none')`, ml, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, end_half, days, status, maternity_case, surviving_children, expected_delivery_date)
		VALUES ($1, $2, $3, '2026-12-20', '2027-06-18', 'full', 181, 'approved', 'birth', 0, '2027-01-10')`, apitest.TenantA, asha, ml)
	bonus := func(id string) string {
		t.Helper()
		for _, i := range k.ashaLine(id).Items {
			if i.Code == "MMB_20270110" {
				if i.Kind != "earning" || i.Name != "Maternity medical bonus (expected delivery 10 Jan 2027)" {
					t.Fatalf("the item: %+v", i)
				}
				return i.Value
			}
		}
		return ""
	}

	november := k.open("2026-11", "2026-11-30")
	k.compute(november)
	if got := bonus(november); got != "" {
		t.Fatalf("the leave starts in December, November paid %s", got)
	}
	k.approve(november)

	december := k.open("2026-12", "2026-12-31")
	e.Exec(`UPDATE leave_policy_settings SET medical_bonus_free_care = true WHERE tenant_id = $1`, apitest.TenantA)
	k.compute(december)
	if got := bonus(december); got != "" {
		t.Fatalf("free care: no bonus, got %s", got)
	}
	e.Exec(`UPDATE leave_policy_settings SET medical_bonus_free_care = false, medical_bonus = 4000 WHERE tenant_id = $1`, apitest.TenantA)
	k.compute(december)
	if got := bonus(december); got != "4000.00" {
		t.Fatalf("December pays the leave policy's amount: %q", got)
	}

	// January, computed while December is not yet approved, and again after: never a second time.
	january := k.open("2027-01", "2027-01-31")
	k.compute(january)
	if got := bonus(january); got != "" {
		t.Fatalf("December's run carries it: January paid %s", got)
	}
	k.approve(december)
	k.compute(january)
	if got := bonus(january); got != "" {
		t.Fatalf("paid in December: January paid %s", got)
	}
}
