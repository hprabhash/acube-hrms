//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// leaveAdjustment is a line's LOP_ADJ item, in paise, and its name; ok is false when it has none.
func leaveAdjustment(t *testing.T, l runLine) (v int64, name string, ok bool) {
	t.Helper()
	for _, i := range l.Items {
		if i.Code == "LOP_ADJ" {
			if i.Kind != "earning" {
				t.Fatalf("LOP_ADJ is a %s, want an earning", i.Kind)
			}
			return signedMoney(t, i.Value), i.Name, true
		}
	}
	return 0, "", false
}

func signedMoney(t *testing.T, s string) int64 {
	t.Helper()
	if len(s) > 0 && s[0] == '-' {
		return -money(t, s[1:])
	}
	return money(t, s)
}

// days is the salary's pay for n days of a 31-day month, component by component, rounded to the
// rupee half up as the run prorates.
func days(items map[string]int64, n int64) int64 {
	var sum int64
	for _, v := range items {
		sum += (v*n*10 + 310*50) / (310 * 100) * 100
	}
	return sum
}

// PAY-005 (Z-23b; owner decision D-16 (1)): unpaid leave approved after October's run was approved
// is charged in November's run as its own payslip line, at October's salary; cancelling a day of it
// after November is approved refunds that day in December; a run that worked out its adjustment
// before another run's was approved is not approved until computed again.
func TestLateUnpaidLeaveAdjusted(t *testing.T) {
	k := newRunKit(t)
	const lwp = "00000000-0000-7000-8000-00000000c231"
	k.e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES
		($1, $2, 'LWP', 'Leave without pay', false, NULL)`, lwp, apitest.TenantA)

	oct := k.open("2026-10", "2026-10-31")
	k.compute(oct)
	k.approve(oct)
	octItems := salaryItems(t, k.ashaLine(oct))
	if _, _, ok := leaveAdjustment(t, k.ashaLine(oct)); ok {
		t.Fatal("October has a late leave line before any leave")
	}

	// Thursday 15 and Friday 16 October, approved after October was paid.
	k.e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, end_half, days, status)
		VALUES ($1, $2, $3, '2026-10-15', '2026-10-16', 'full', 2, 'approved')`, apitest.TenantA, asha, lwp)

	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	line := k.ashaLine(nov)
	v, name, ok := leaveAdjustment(t, line)
	if !ok || v != -days(octItems, 2) || name != "Unpaid leave charged for Oct 2026" {
		t.Fatalf("November's late leave %v %q (found %v), want -%v charged for October", v, name, ok, days(octItems, 2))
	}
	if line.LopDays != 0 {
		t.Fatalf("November's own loss of pay %v, want none: October's leave is charged as October's", line.LopDays)
	}

	// December worked out before November is approved: its refund assumes nothing was charged yet.
	k.e.Exec(`UPDATE leave_requests SET end_date = '2026-10-15', days = 1 WHERE leave_type_id = $1`, lwp)
	dec := k.open("2026-12", "2026-12-31")
	k.compute(dec)
	if v, _, _ := leaveAdjustment(t, k.ashaLine(dec)); v != -days(octItems, 1) {
		t.Fatalf("December before November is approved: %v, want October's one day charged", v)
	}
	// November, computed again, charges the one day left, and is approved.
	k.compute(nov)
	if v, _, _ := leaveAdjustment(t, k.ashaLine(nov)); v != -days(octItems, 1) {
		t.Fatalf("November computed again: %v, want one day charged", v)
	}
	k.approve(nov)
	problem(t, k.e.Do(http.MethodPost, k.path(dec)+"/approve", k.chk, nil), 409, "leave_adjusted")
	k.compute(dec)
	if _, _, ok := leaveAdjustment(t, k.ashaLine(dec)); ok {
		t.Fatal("December computed again still adjusts October, which November settled")
	}

	// The day is cancelled after November was approved: December refunds it.
	k.e.Exec(`UPDATE leave_requests SET status = 'cancelled' WHERE leave_type_id = $1`, lwp)
	k.compute(dec)
	v, name, _ = leaveAdjustment(t, k.ashaLine(dec))
	if v != days(octItems, 1) || name != "Unpaid leave refunded for Oct 2026" {
		t.Fatalf("December's late leave %v %q, want %v refunded for October", v, name, days(octItems, 1))
	}
	k.approve(dec)

	// January: October is square.
	jan := k.open("2027-01", "2027-01-29")
	k.compute(jan)
	if _, _, ok := leaveAdjustment(t, k.ashaLine(jan)); ok {
		t.Fatal("January adjusts October again")
	}
}
