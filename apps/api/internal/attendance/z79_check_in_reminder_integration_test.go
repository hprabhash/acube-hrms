//go:build integration

package attendance_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-C-030 (D-80 (7)): a manager reminds a report who has not checked in on a working day of
// theirs, in the app and by email, at most once a day whoever sends it; someone checked in, off
// shift or not their report is not reminded. Audited. Synthetic data only.
func TestCheckInReminder(t *testing.T) {
	e, _, m, a := setup(t)
	type result struct{ Reminded, AlreadyToday, NotPending int }
	remind := func(s apitest.Session, ids ...string) result {
		return apitest.JSON[result](t, e.Do(http.MethodPost, "/api/v1/attendance/team/reminders", s, map[string]any{"employeeIds": ids}), 200)
	}
	if got := remind(m, asha); got != (result{NotPending: 1}) {
		t.Fatalf("no shift, no working day: %+v", got)
	}
	e.Exec(`WITH s AS (INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays)
	    VALUES ($1, 'Every day Z79', 'fixed', '09:30', '18:30', 60, '{1,2,3,4,5,6,7}') RETURNING id)
	  UPDATE branches SET default_shift_id = (SELECT id FROM s) WHERE id = $2`, apitest.TenantA, headOffice)
	if got := remind(a, asha); got != (result{NotPending: 1}) {
		t.Fatalf("Asha has no reports: %+v", got)
	}
	if got := remind(m, asha, "00000000-0000-7000-8000-000000000e01"); got != (result{Reminded: 1, NotPending: 1}) {
		t.Fatalf("Asha, not the manager himself: %+v", got)
	}
	e.WantNotified("attendance.check_in_reminder", "asha@tenant-a.example")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'reminder.sent' AND details->>'kind' = 'check_in' AND details->>'people' = '1'`); n != 1 {
		t.Fatalf("audited %d", n)
	}
	if got := remind(m, asha); got != (result{AlreadyToday: 1}) {
		t.Fatalf("once a day: %+v", got)
	}
	e.WantNotified("attendance.check_in_reminder", "asha@tenant-a.example")
	e.Exec(`DELETE FROM reminders_sent`)
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', $3)`, apitest.TenantA, asha, time.Now().UTC())
	if got := remind(m, asha); got != (result{NotPending: 1}) {
		t.Fatalf("checked in: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/team/reminders", m, map[string]any{"employeeIds": []string{}}), 422, "nobody named")
}
