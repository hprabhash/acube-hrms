//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-32f (owner decision D-22b (4)): in a month whose payroll is approved, a flag left open is still
// decided, once (the next monthly run charges a confirmed day: TestLateFlagCharged); a decided flag
// is final; a day never listed is flagged late, and an open flag that no longer applies is removed.
// Synthetic data only.
func TestFlagsAfterApproval(t *testing.T) {
	e, h, _, _ := flagWeek(t)
	week := "/api/v1/attendance/flags?from=2026-11-03&to=2026-11-04&employeeId=" + asha
	l := flagsOf(t, e, h, week)
	if len(l.Data) != 2 || l.Data[0].Kind != "absent" || l.Data[1].Kind != "half_day" {
		t.Fatalf("Wed 4 absent, Tue 3 half day: %+v", l.Data)
	}
	absent, half := l.Data[0].ID, l.Data[1].ID
	decide := func(id, decision, reason string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/attendance/flags/"+id+"/decision", h, map[string]any{"decision": decision, "reason": reason})
	}
	apitest.Status(t, decide(absent, "dismiss", "Client visit, agreed"), 200, "Wed 4 dismissed before approval")

	// November's payroll is approved with Tue 3 still open.
	e.Exec(`INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by)
		VALUES ($1, '2026-11-01', '2026-11-30', 'approved', now(), (SELECT id FROM users WHERE tenant_id = $1 ORDER BY id LIMIT 1), now(),
			(SELECT id FROM users WHERE tenant_id = $1 ORDER BY id OFFSET 1 LIMIT 1))`, apitest.TenantA)
	l = flagsOf(t, e, h, week)
	if len(l.Data) != 2 || !l.Data[0].Frozen || !l.Data[1].Frozen || l.Data[1].Status != "open" {
		t.Fatalf("both in the approved month, Tue 3 still open: %+v", l.Data)
	}
	if f := apitest.JSON[attendanceFlag](t, decide(half, "confirm_lop", "Left without a word"), 200); f.Status != "confirmed_lop" || !f.Frozen {
		t.Fatalf("decided late: %+v", f)
	}
	problem(t, decide(half, "dismiss", "Changed my mind"), 409, "period_closed")
	problem(t, decide(absent, "confirm_lop", "Changed my mind"), 409, "period_closed")

	// Thu 12 (no punches) was never listed: flagged late, open; work from home approved later removes it.
	thu := "/api/v1/attendance/flags?from=2026-11-12&to=2026-11-12&employeeId=" + asha
	if l := flagsOf(t, e, h, thu); len(l.Data) != 1 || l.Data[0].Kind != "absent" || l.Data[0].Status != "open" || !l.Data[0].Frozen {
		t.Fatalf("Thu 12 flagged late: %+v", l.Data)
	}
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES ($1, $2, '2026-11-12', '2026-11-12', 1, 'Home', 'approved')`, apitest.TenantA, asha)
	if l := flagsOf(t, e, h, thu); len(l.Data) != 0 {
		t.Fatalf("an open flag that no longer applies is removed: %+v", l.Data)
	}

	// A dismissed flag of the approved month is final, even when its day now qualifies as the other
	// kind (it is not raised again there, unlike an open month: TestFlagReraised).
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', '2026-11-04 03:30Z'), ($1, $2, 'out', '2026-11-04 05:30Z')`, apitest.TenantA, asha)
	if l := flagsOf(t, e, h, week+"&status=dismissed"); len(l.Data) != 1 || l.Data[0].ID != absent || l.Data[0].Kind != "absent" {
		t.Fatalf("Wed 4 stays dismissed as Absent?: %+v", l.Data)
	}
}
