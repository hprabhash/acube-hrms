//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-32g3 (owner decision D-22b (5); research 2026-12-15 section 2.2, provisional): the month's run
// pays the overtime the manager approved (Z-32g2) at twice the ordinary hourly rate, the month's
// "wages" (basic, with excluded pay above half counted back) / 26 / 8 hours, as taxable one-time pay
// coded with the minutes. Approving the run refuses when an approval changed after computing; the
// rate is the attendance area's setting. Synthetic data only.
func TestOvertimePaid(t *testing.T) {
	k := newRunKit(t)
	approve := func(minutes int) {
		k.e.Exec(`INSERT INTO overtime_approvals (tenant_id, employee_id, month, minutes, counted_minutes, approved_by_user_id)
			VALUES ($1, $2, '2026-11-01', $3, $3, (SELECT id FROM users WHERE tenant_id = $1 ORDER BY id LIMIT 1))
			ON CONFLICT (tenant_id, employee_id, month) DO UPDATE SET minutes = EXCLUDED.minutes, counted_minutes = EXCLUDED.counted_minutes`, apitest.TenantA, asha, minutes)
	}
	approve(90)
	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	line := k.ashaLine(nov)
	items := salaryItems(t, line)
	// Code on Wages "wages": basic, with the excluded pay above half of the total counted back.
	wages, excluded := items["BASIC"], int64(0)
	for c, v := range items {
		if c != "BASIC" && c[:3] != "OT_" {
			excluded += v
		}
	}
	if limit := (wages + excluded) / 2; excluded > limit {
		wages += excluded - limit
	}
	price := func(minutes, percent int64) int64 { // in paise, rounded half up
		num, den := wages*minutes*percent, int64(100*26*480)
		return (2*num + den) / (2 * den)
	}
	if got := items["OT_90"]; got != price(90, 200) {
		t.Fatalf("overtime %d, want %d (wages %d): %+v", got, price(90, 200), wages, line.Items)
	}
	for _, i := range line.Items {
		if i.Code == "OT_90" && i.Name != "Overtime (1 h 30 m)" {
			t.Fatalf("name %q", i.Name)
		}
	}

	// The manager changes the approval after computing: approval refuses until computed again.
	approve(120)
	problem(t, k.e.Do(http.MethodPost, k.path(nov)+"/approve", k.chk, nil), 409, "overtime_changed")
	// The rate is a setting (150%), read when computing.
	k.e.Exec(`UPDATE attendance_settings SET overtime_rate_percent = 150 WHERE tenant_id = $1`, apitest.TenantA)
	k.compute(nov)
	if got := salaryItems(t, k.ashaLine(nov))["OT_120"]; got != price(120, 150) {
		t.Fatalf("two hours at 150%%: %d, want %d", got, price(120, 150))
	}
	k.approve(nov)
}
