//go:build integration

package attendance_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-023 (D-80 (11); 00277): approving a month's payroll locks its attendance: no correction for
// a day in it is asked for or approved until HR (attendance.manage, all branches) unlocks it with a
// reason; locked again, none. Both audited. The run carries its reference and the lock.
func TestAttendanceLock(t *testing.T) {
	e, h, m, a := setup(t)
	now := time.Now().In(ist)
	month := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, ist).AddDate(0, -1, 0)
	day := func(n int) string { return month.AddDate(0, 0, n-1).Format(time.DateOnly) }
	ask := func(date string) int {
		return e.Do(http.MethodPost, "/api/v1/me/attendance/corrections", a, map[string]any{"workDate": date, "checkIn": "09:00", "checkOut": "18:00", "reason": "Forgot to check out"}).Code
	}
	// A correction asked for before the payroll is approved, waiting for the manager.
	c := apitest.JSON[correction](t, e.Do(http.MethodPost, "/api/v1/me/attendance/corrections", a, map[string]any{"workDate": day(18), "checkIn": "09:00", "checkOut": "18:00", "reason": "Forgot"}), 201)

	// The month's payroll approved (as stored: its computation has tests of its own).
	var hrID, mgrID string
	owner := e.D.Owner(t)
	if err := owner.QueryRow(t.Context(), `SELECT (SELECT id FROM users WHERE email = 'hr@tenant-a.example'), (SELECT id FROM users WHERE email = 'manager@tenant-a.example')`).Scan(&hrID, &mgrID); err != nil {
		t.Fatal(err)
	}
	var runID string
	if err := owner.QueryRow(t.Context(), `INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by)
		VALUES ($1, $2, ($2::date + interval '1 month' - interval '1 day')::date, 'approved', now() - interval '1 hour', $3, now(), $4) RETURNING id`,
		apitest.TenantA, month.Format(time.DateOnly), hrID, mgrID).Scan(&runID); err != nil {
		t.Fatal(err)
	}
	e.Grant(hrID, "payroll.runs.view")
	type lock struct {
		LockedAt string
		Unlock   *struct{ Reason, UnlockedBy string }
	}
	type run struct {
		Reference      string
		AttendanceLock *lock
	}
	r := apitest.JSON[run](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+runID, h, nil), 200)
	if r.Reference != "PR-"+month.Format("2006-01")+"-01" || r.AttendanceLock == nil || r.AttendanceLock.Unlock != nil {
		t.Fatalf("the run: %+v", r)
	}

	// Locked: no correction asked for, none approved.
	if got := ask(day(20)); got != 409 {
		t.Fatalf("asked in a locked month: %d", got)
	}
	ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+*c.ApprovalRequestID, m, nil), 200)
	decide := "/api/v1/approvals/requests/" + ap.ID + "/steps/" + ap.Steps[0].ID + "/decision"
	w := e.Do(http.MethodPost, decide, m, map[string]any{"decision": "approve"})
	apitest.Status(t, w, 409, "approved in a locked month")
	if p := apitest.JSON[struct{ Code string }](t, w, 409); p.Code != "period_closed" {
		t.Fatalf("code %q", p.Code)
	}

	// Only HR with attendance.manage for all branches unlocks, with a reason.
	period := month.Format("2006-01")
	unlock := "/api/v1/attendance/locks/" + period + "/unlock"
	relock := "/api/v1/attendance/locks/" + period + "/relock"
	apitest.Status(t, e.Do(http.MethodPost, unlock, h, map[string]any{"reason": "Late device data"}), 403, "attendance.view only")
	att := e.User(apitest.TenantA, "att@tenant-a.example", "Attendance HR")
	e.Grant(att, "attendance.manage")
	s := e.SignIn("att@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, unlock, s, map[string]any{"reason": "  "}), 422, "no reason")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/locks/"+now.AddDate(0, 1, 0).Format("2006-01")+"/unlock", s, map[string]any{"reason": "x"}), 409, "a month not locked")
	apitest.Status(t, e.Do(http.MethodPost, relock, s, nil), 409, "nothing to lock again")
	apitest.Status(t, e.Do(http.MethodPost, unlock, s, map[string]any{"reason": "Late device data"}), 204, "unlocked")
	apitest.Status(t, e.Do(http.MethodPost, unlock, s, map[string]any{"reason": "Again"}), 409, "already unlocked")
	r = apitest.JSON[run](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+runID, h, nil), 200)
	if r.AttendanceLock == nil || r.AttendanceLock.Unlock == nil || r.AttendanceLock.Unlock.Reason != "Late device data" || r.AttendanceLock.Unlock.UnlockedBy != "Attendance HR" {
		t.Fatalf("the unlock on the run: %+v", r.AttendanceLock)
	}
	// Unlocked: corrections again.
	if got := ask(day(20)); got != 201 {
		t.Fatalf("asked in an unlocked month: %d", got)
	}
	apitest.JSON[approval](t, e.Do(http.MethodPost, decide, m, map[string]any{"decision": "approve"}), 200)

	// Locked again: none.
	apitest.Status(t, e.Do(http.MethodPost, relock, s, nil), 204, "locked again")
	if got := ask(day(21)); got != 409 {
		t.Fatalf("asked after locking again: %d", got)
	}
	for action, want := range map[string]int{"attendance.unlocked": 1, "attendance.relocked": 1} {
		if got := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = $2`, apitest.TenantA, action); got != want {
			t.Fatalf("%s audited %d times", action, got)
		}
	}
}
