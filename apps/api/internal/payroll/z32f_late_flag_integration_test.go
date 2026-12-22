//go:build integration

package payroll_test

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-32f (owner decision D-22b (4); D-16 (1)): a flag still open when October's payroll was approved,
// raised and confirmed by HR afterwards, is charged in November's run as late unpaid leave on its own
// payslip line, at October's salary, as late leave is (Z-23b).
func TestLateFlagCharged(t *testing.T) {
	k := newRunKit(t)
	oct := k.open("2026-10", "2026-10-31")
	k.compute(oct)
	k.approve(oct)
	octItems := salaryItems(t, k.ashaLine(oct))

	// Thursday 15 October: raised after approval, open, then confirmed as loss of pay.
	k.e.Exec(`INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind, worked_minutes) VALUES ($1, $2, '2026-10-15', 'absent', 0)`, apitest.TenantA, asha)
	k.e.Exec(`UPDATE attendance_flags SET status = 'confirmed_lop', decided_by = (SELECT id FROM users WHERE tenant_id = $1 ORDER BY id LIMIT 1),
		decided_at = now(), reason = 'No word from her' WHERE tenant_id = $1 AND work_date = '2026-10-15'`, apitest.TenantA)

	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	line := k.ashaLine(nov)
	v, name, ok := leaveAdjustment(t, line)
	if !ok || v != -days(octItems, 1) || name != "Unpaid leave charged for Oct 2026" {
		t.Fatalf("November's late flag %v %q (found %v), want -%v charged for October", v, name, ok, days(octItems, 1))
	}
	if line.LopDays != 0 {
		t.Fatalf("November's own loss of pay %v, want none", line.LopDays)
	}
}
