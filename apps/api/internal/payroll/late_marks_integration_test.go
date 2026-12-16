//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-146 (BR-ATT-001, decisions L196): a late mark is recorded only; it never becomes loss of
// pay. Asha works the General shift in November and checks in late on three days; the run's loss
// of pay stays empty, as it is without the marks.
func TestLateMarksLeaveLossOfPayUnchanged(t *testing.T) {
	e, pay, _, _, a, _ := runSetup(t, "480000.00")
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from)
		SELECT $1, $2, s.id, '2026-11-01' FROM shifts s WHERE s.tenant_id = $1 AND s.name = 'General'`, apitest.TenantA, asha)
	// Tuesday 3, Wednesday 4 and Thursday 5: in at 10:30 IST, out at 18:30.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-03 05:00Z'), ($1, $2, 'out', '2026-11-03 13:00Z'),
		($1, $2, 'in', '2026-11-04 05:00Z'), ($1, $2, 'out', '2026-11-04 13:00Z'),
		($1, $2, 'in', '2026-11-05 05:00Z'), ($1, $2, 'out', '2026-11-05 13:00Z')`, apitest.TenantA, asha)
	m := apitest.JSON[struct{ LateDays int }](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200)
	if m.LateDays != 3 {
		t.Fatalf("late days %d, want 3", m.LateDays)
	}
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	in := apitest.JSON[struct {
		LossOfPay []struct{ Employee runPeople }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+run.ID+"/inputs", pay, nil), 200)
	if len(in.LossOfPay) != 0 {
		t.Fatalf("loss of pay from late marks: %+v", in.LossOfPay)
	}
	if e.Count(`SELECT count(*) FROM leave_requests WHERE employee_id = $1`, asha) != 0 {
		t.Fatal("a late mark made leave")
	}
}
