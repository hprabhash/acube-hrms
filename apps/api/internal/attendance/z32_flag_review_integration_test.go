//go:build integration

package attendance_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Z-32e (KL-127, IMP-307): a dismissed flag whose day later qualifies as the other kind is raised
// again, open, as that kind, for HR to decide; the same kind stays dismissed. Synthetic data only.
func TestFlagReraised(t *testing.T) {
	e, h, _, _ := flagWeek(t)
	l := flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-03&to=2026-11-04&employeeId="+asha)
	if len(l.Data) != 2 || l.Data[0].Kind != "absent" || l.Data[1].Kind != "half_day" {
		t.Fatalf("Wed 4 absent, Tue 3 half day: %+v", l.Data)
	}
	absent, half := l.Data[0].ID, l.Data[1].ID
	for _, id := range []string{absent, half} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+id+"/decision", h, map[string]any{"decision": "dismiss", "reason": "Client visit, agreed"}), 200, "dismissed")
	}
	// Wed 4 now has two hours (a short day, the other kind); Tue 3 another short stretch (still a half day).
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-04 03:30Z'), ($1, $2, 'out', '2026-11-04 05:30Z'),
		($1, $2, 'in', '2026-11-03 09:00Z'), ($1, $2, 'out', '2026-11-03 09:10Z')`, apitest.TenantA, asha)
	l = flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-03&to=2026-11-04&employeeId="+asha)
	if len(l.Data) != 2 {
		t.Fatalf("two flags: %+v", l.Data)
	}
	byID := map[string]attendanceFlag{}
	for _, f := range l.Data {
		byID[f.ID] = f
	}
	if f := byID[absent]; f.Kind != "half_day" || f.Status != "open" || f.WorkedMinutes != 120 || f.Reason != nil || f.DecidedBy != nil {
		t.Fatalf("Wed 4 raised again as a half day: %+v", f)
	}
	if f := byID[half]; f.Kind != "half_day" || f.Status != "dismissed" {
		t.Fatalf("Tue 3 stays dismissed: %+v", f)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance_flag.reraised' AND entity_id = $1
		AND details->>'from' = 'absent' AND details->>'to' = 'half_day'`, absent); n != 1 {
		t.Fatalf("%d reraised audit rows", n)
	}
	// Listing again changes nothing.
	l = flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-03&to=2026-11-04&employeeId="+asha+"&status=open")
	if len(l.Data) != 1 || l.Data[0].ID != absent {
		t.Fatalf("open: %+v", l.Data)
	}
}

// Z-32e (KL-126, IMP-307): once a month, on the company's flag review day (the 1st by default, in its
// own time zone), every active holder of attendance.manage is reminded once to decide last month's
// flags; 0 turns it off. A changed day is used from then on. Synthetic data only.
func TestFlagReviewReminder(t *testing.T) {
	e, h, _, _ := shiftSetup(t)
	run := func(at time.Time) {
		t.Helper()
		if _, err := jobs.AttendanceFlagReviews(t.Context(), e.D.Pool(t, testdb.Worker), at); err != nil {
			t.Fatal(err)
		}
	}
	titles := func() string {
		t.Helper()
		var s string
		if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT coalesce(string_agg(DISTINCT title, '; ' ORDER BY title), '') FROM notifications
			WHERE tenant_id = $1 AND notification_type = 'attendance.flags_review_due'`, apitest.TenantA).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	run(time.Date(2026, 11, 30, 23, 30, 0, 0, ist))
	if got := titles(); got != "Decide the attendance flags for October 2026" {
		t.Fatalf("on or after the 1st, last month: %q", got)
	}
	n := e.Count(`SELECT count(*) FROM notifications WHERE tenant_id = $1 AND notification_type = 'attendance.flags_review_due'`, apitest.TenantA)
	run(time.Date(2026, 11, 30, 23, 55, 0, 0, ist))
	if m := e.Count(`SELECT count(*) FROM notifications WHERE tenant_id = $1 AND notification_type = 'attendance.flags_review_due'`, apitest.TenantA); m != n {
		t.Fatalf("once a month: %d, then %d", n, m)
	}
	run(time.Date(2026, 12, 1, 0, 1, 0, 0, ist))
	if got := titles(); got != "Decide the attendance flags for November 2026; Decide the attendance flags for October 2026" {
		t.Fatalf("the 1st of December, in the company's time: %q", got)
	}
	notified := e.Notified("attendance.flags_review_due")
	for _, who := range []string{"hr@tenant-a.example", "branch@tenant-a.example"} {
		if !strings.Contains(notified, who) {
			t.Fatalf("%s not reminded: %q", who, notified)
		}
	}
	if strings.Contains(notified, "asha@tenant-a.example") {
		t.Fatalf("only attendance managers: %q", notified)
	}

	// The 5th: December's reminder waits until then.
	s := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "flagReviewDay": 5}, "If-Match", s.Version), 200, "the 5th")
	if got := apitest.JSON[struct{ FlagReviewDay int }](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200); got.FlagReviewDay != 5 {
		t.Fatalf("flagReviewDay %d", got.FlagReviewDay)
	}
	run(time.Date(2027, 1, 4, 12, 0, 0, 0, ist))
	if strings.Contains(titles(), "December") {
		t.Fatal("not before the 5th")
	}
	run(time.Date(2027, 1, 5, 9, 0, 0, 0, ist))
	if !strings.Contains(titles(), "December 2026") {
		t.Fatal("on the 5th")
	}
	// Off: nothing for January.
	s = apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "flagReviewDay": 29}, "If-Match", s.Version), 422, "0 to 28")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "flagReviewDay": 0}, "If-Match", s.Version), 200, "off")
	run(time.Date(2027, 2, 10, 9, 0, 0, 0, ist))
	if strings.Contains(titles(), "January") {
		t.Fatal("off")
	}
}
