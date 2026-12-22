//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type rosterDay struct{ ID, Name string }
type roster struct {
	ID, StartsOn string
	EndsOn       *string
	Weeks        [][]*rosterDay
}
type rosterSet struct {
	Roster   roster
	Warnings []struct{ Code, Message string }
}

// Z-32h (owner decision D-22b (6)): weekly rotating rosters per employee. A roster of one to four
// weeks repeats from its first Monday; while in force it decides each day's shift, before the
// assignment and the branch default, and a rest day has none (no marks, no flags). A new roster
// ends the one in force the day before; less than 21 days' notice warns but is not blocked; rosters
// never start in an approved payroll month; night shifts in them need safeguards and consent.
// Synthetic data only.
func TestRosters(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	g := general(t, e, h)
	late := createShift(t, e, h, map[string]any{"name": "Late", "kind": "fixed", "startTime": "13:00", "endTime": "21:00", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5}})
	path := "/api/v1/employees/" + asha + "/rosters"
	set := func(s apitest.Session, starts string, weeks ...[]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, path, s, map[string]any{"startsOn": starts, "weeks": weeks})
	}
	wk := func(days ...string) []any {
		out := make([]any, 7)
		for i, d := range days {
			switch d {
			case "G":
				out[i] = g.ID
			case "L":
				out[i] = late.ID
			}
		}
		return out
	}
	// Two weeks rotating from Monday 2 November: General Mon-Fri, then Late Mon-Wed; weekends rest.
	week1, week2 := wk("G", "G", "G", "G", "G", "", ""), wk("L", "L", "L", "", "", "", "")
	problem(t, set(h, "2026-11-03", week1), 422, "not_monday")
	problem(t, set(h, "2026-11-02", wk("", "", "", "", "", "", "")), 422, "no_working_day")
	apitest.Status(t, set(ltd, "2026-11-02", week1, week2), 404, "a manager not covering her")
	apitest.Status(t, set(a, "2026-11-02", week1, week2), 403, "nor herself")
	got := apitest.JSON[rosterSet](t, set(h, "2026-11-02", week1, week2), 200)
	if len(got.Roster.Weeks) != 2 || got.Roster.Weeks[0][0].Name != "General" || got.Roster.Weeks[1][0].Name != "Late" || got.Roster.Weeks[0][5] != nil {
		t.Fatalf("roster: %+v", got.Roster)
	}
	if len(got.Warnings) != 1 || got.Warnings[0].Code != "short_notice" {
		t.Fatalf("a past start warns: %+v", got.Warnings)
	}
	// The days follow the roster, round and round; rest days have no shift.
	m := apitest.JSON[struct {
		Data []struct {
			Date  string
			Shift *struct{ Name string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/attendance/days?month=2026-11", h, nil), 200)
	want := map[string]string{"2026-11-02": "General", "2026-11-06": "General", "2026-11-07": "", "2026-11-09": "Late", "2026-11-12": "", "2026-11-16": "General", "2026-11-23": "Late"}
	for _, d := range m.Data {
		if w, ok := want[d.Date]; ok {
			name := ""
			if d.Shift != nil {
				name = d.Shift.Name
			}
			if name != w {
				t.Fatalf("%s: shift %q, want %q", d.Date, name, w)
			}
		}
	}
	// A later roster ends this one the day before; one starting earlier than the latest is refused.
	start := time.Now().AddDate(0, 0, 35)
	for start.Weekday() != time.Monday {
		start = start.AddDate(0, 0, 1)
	}
	next := apitest.JSON[rosterSet](t, set(h, start.Format(time.DateOnly), week1), 200)
	if len(next.Warnings) != 0 {
		t.Fatalf("five weeks' notice: %+v", next.Warnings)
	}
	l := apitest.JSON[struct{ Data []roster }](t, e.Do(http.MethodGet, path, h, nil), 200)
	if len(l.Data) != 2 || l.Data[1].EndsOn == nil || *l.Data[1].EndsOn != start.AddDate(0, 0, -1).Format(time.DateOnly) {
		t.Fatalf("the first ends the day before: %+v", l.Data)
	}
	problem(t, set(h, start.AddDate(0, 0, -7).Format(time.DateOnly), week1), 409, "roster_scheduled")
	// Ending: not before its start, never later once ended.
	end := e.Do(http.MethodPost, path+"/"+next.Roster.ID+"/end", h, map[string]any{"endsOn": start.AddDate(0, 0, -1).Format(time.DateOnly)})
	problem(t, end, 422, "invalid")
	apitest.Status(t, e.Do(http.MethodPost, path+"/"+next.Roster.ID+"/end", h, map[string]any{"endsOn": start.AddDate(0, 0, 27).Format(time.DateOnly)}), 200, "ended")
	problem(t, e.Do(http.MethodPost, path+"/"+next.Roster.ID+"/end", h, map[string]any{"endsOn": start.AddDate(0, 0, 30).Format(time.DateOnly)}), 422, "later")
	// November's payroll is approved: a roster cannot start in it, nor end inside it.
	e.Exec(`INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by)
		VALUES ($1, '2026-11-01', '2026-11-30', 'approved', now(), (SELECT id FROM users WHERE tenant_id = $1 ORDER BY id LIMIT 1), now(),
		(SELECT id FROM users WHERE tenant_id = $1 ORDER BY id OFFSET 1 LIMIT 1))`, apitest.TenantA)
	problem(t, e.Do(http.MethodPost, path+"/"+got.Roster.ID+"/end", h, map[string]any{"endsOn": "2026-11-20"}), 409, "period_closed")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('attendance.roster_set', 'attendance.roster_ended')`); n != 3 {
		t.Fatalf("audited %d", n)
	}

	// Women at night: a roster with a night shift needs the safeguards and her consent; revoking
	// consent ends it.
	e.Exec(`UPDATE employees SET gender = 'female' WHERE id = $1`, asha)
	us := createShift(t, e, h, map[string]any{"name": "US support", "kind": "fixed", "startTime": "18:30", "endTime": "03:30", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5}})
	night := start.AddDate(0, 0, 28)
	nightWeek := []any{us.ID, nil, nil, nil, nil, nil, nil}
	problem(t, set(h, night.Format(time.DateOnly), nightWeek), 409, "night_safeguards_missing")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings/night-safeguards", h, map[string]any{"items": allSafeguards}), 200, "safeguards")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "give", "date": "2026-12-01"}), 200, "consent")
	n := apitest.JSON[rosterSet](t, set(h, night.Format(time.DateOnly), nightWeek), 200)
	revoke := night.AddDate(0, 0, 10).Format(time.DateOnly)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "revoke", "date": revoke}), 200, "revoked")
	l = apitest.JSON[struct{ Data []roster }](t, e.Do(http.MethodGet, path, h, nil), 200)
	if l.Data[0].ID != n.Roster.ID || l.Data[0].EndsOn == nil || *l.Data[0].EndsOn != night.AddDate(0, 0, 9).Format(time.DateOnly) {
		t.Fatalf("revoking consent ends the night roster: %+v", l.Data[0])
	}
}
