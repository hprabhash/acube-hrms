//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-146 (ATT-004, ATT-003 marks; BR-ATT-001 provisional defaults): shifts, a branch's shift,
// assignments, the late mark, the daily cap, and women's night work. Synthetic data only.

type shift struct {
	ID, Name, Kind, StartTime, EndTime string
	BreakMinutes, NetMinutes           int
	Weekdays                           []int
	CrossesMidnight, Active            bool
	Source                             *string
	Branches                           []struct{ ID, Name string }
	Version                            string
}
type stateRule struct {
	StateCode, Name, NightStart, NightEnd, Source string
	DailyCapMinutes                               int
}
type shiftList struct {
	Data  []shift
	Rules []stateRule
}
type assignment struct {
	ID, EffectiveFrom string
	EffectiveTo       *string
	Shift             struct{ ID, Name string }
}
type assignments struct {
	Data        []assignment
	Current     *struct{ ID, Name string }
	CurrentFrom string
}
type settings struct {
	GraceMinutes int
	Safeguards   struct {
		Items       []string
		Complete    bool
		ConfirmedBy *string
		Rule        string
	}
	Rules   []stateRule
	Version string
}
type consent struct {
	InForce bool
	History []struct {
		ID, GivenOn string
		RevokedOn   *string
	}
}
type markedDay struct {
	Date          string
	Punches       []punch
	WorkedMinutes int
	Shift         *struct{ ID, Name, StartTime, EndTime string }
	Marks         []string
}
type markedMonth struct {
	Month    string
	LateDays int
	Data     []markedDay
}

var allSafeguards = []string{"transport", "gps", "verified_drivers", "guards", "cctv", "lighting", "emergency_numbers", "icc"}

// shiftSetup: HR manages attendance for all branches; a branch-limited manager covers another
// branch only; Asha works at the head office.
func shiftSetup(t *testing.T) (*apitest.Env, apitest.Session, apitest.Session, apitest.Session) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	e.Exec(`UPDATE branches SET state = NULL WHERE id = $1`, headOffice)
	hr := e.User(apitest.TenantA, "hr@tenant-a.example", "HR person")
	e.Grant(hr, "attendance.manage", "attendance.view")
	ltd := e.User(apitest.TenantA, "branch@tenant-a.example", "Branch person")
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-000000000e21', $1, 'BR-OTHER', 'Other branch')`, apitest.TenantA)
	e.GrantIn(ltd, []string{"00000000-0000-7000-8000-000000000e21"}, "attendance.manage", "attendance.view")
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2026-01-01', $3, $4, $5)`, apitest.TenantA, asha, headOffice, department, designation)
	return e, e.SignIn("hr@tenant-a.example"), e.SignIn("branch@tenant-a.example"), e.SignIn("Asha@tenant-a.example")
}

func createShift(t *testing.T, e *apitest.Env, s apitest.Session, body map[string]any) shift {
	t.Helper()
	return apitest.JSON[shift](t, e.Do(http.MethodPost, "/api/v1/shifts", s, body), 201)
}

func general(t *testing.T, e *apitest.Env, s apitest.Session) shift {
	t.Helper()
	l := apitest.JSON[shiftList](t, e.Do(http.MethodGet, "/api/v1/shifts", s, nil), 200)
	for _, x := range l.Data {
		if x.Name == "General" {
			return x
		}
	}
	t.Fatalf("no General shift: %+v", l)
	return shift{}
}

// Shifts: the General default, the state rules, the spread-over, names, rights, and isolation.
func TestShifts(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	l := apitest.JSON[shiftList](t, e.Do(http.MethodGet, "/api/v1/shifts", h, nil), 200)
	g := general(t, e, h)
	if g.StartTime != "09:00" || g.EndTime != "18:00" || g.BreakMinutes != 60 || g.NetMinutes != 480 || !slices.Equal(g.Weekdays, []int{1, 2, 3, 4, 5}) ||
		g.Source == nil || *g.Source != "Provisional default (BR-ATT-001)" || g.CrossesMidnight {
		t.Fatalf("General: %+v", g)
	}
	if len(l.Rules) != 5 || l.Rules[len(l.Rules)-1].StateCode != "*" || l.Rules[len(l.Rules)-1].Name != "State not set" {
		t.Fatalf("rules: %+v", l.Rules)
	}
	for _, r := range l.Rules {
		if r.StateCode == "IN-TN" && (r.DailyCapMinutes != 480 || r.NightStart != "20:00" || r.NightEnd != "06:00") {
			t.Fatalf("TN: %+v", r)
		}
	}
	us := createShift(t, e, h, map[string]any{"name": "US support", "kind": "fixed", "startTime": "18:30", "endTime": "03:30", "breakMinutes": 60, "weekdays": []int{5, 1, 2, 3, 4}})
	if !us.CrossesMidnight || us.NetMinutes != 480 || !slices.Equal(us.Weekdays, []int{1, 2, 3, 4, 5}) || us.Source != nil || !us.Active {
		t.Fatalf("US support: %+v", us)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/shifts", h, map[string]any{"name": "Long", "kind": "fixed", "startTime": "08:00", "endTime": "20:30", "breakMinutes": 60, "weekdays": []int{1}}), 422, "spread_over")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/shifts", h, map[string]any{"name": "Twelve", "kind": "fixed", "startTime": "08:00", "endTime": "20:00", "breakMinutes": 60, "weekdays": []int{1}}), 201, "exactly 12 hours")
	problem(t, e.Do(http.MethodPost, "/api/v1/shifts", h, map[string]any{"name": "us SUPPORT", "kind": "fixed", "startTime": "18:00", "endTime": "02:00", "weekdays": []int{1}}), 409, "duplicate_name")
	problem(t, e.Do(http.MethodPost, "/api/v1/shifts", h, map[string]any{"name": "Flex", "kind": "flexi", "startTime": "08:00", "endTime": "20:00", "weekdays": []int{1}}), 422, "required")
	problem(t, e.Do(http.MethodPost, "/api/v1/shifts", h, map[string]any{"name": "Flex", "kind": "flexi", "startTime": "08:00", "endTime": "12:00", "coreStart": "09:00", "coreEnd": "11:00", "netMinutes": 300, "weekdays": []int{1}}), 422, "invalid")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/shifts", ltd, map[string]any{"name": "Early", "kind": "fixed", "startTime": "06:00", "endTime": "14:00", "weekdays": []int{1}}), 403, "branch-limited")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/shifts", a, nil), 403, "no attendance rights")
	// Change: the version guards it; inactive stays listed.
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/shifts/"+us.ID, h, map[string]any{"active": false}, "If-Match", `"1"`), 412, "stale")
	off := apitest.JSON[shift](t, e.Do(http.MethodPatch, "/api/v1/shifts/"+us.ID, h, map[string]any{"active": false, "breakMinutes": 45}, "If-Match", us.Version), 200)
	if off.Active || off.NetMinutes != 495 {
		t.Fatalf("patched: %+v", off)
	}
	// Another company sees and changes none of it.
	bID := e.User(apitest.TenantB, "hr@tenant-b.example", "HR B")
	e.Grant(bID, "attendance.manage", "attendance.view")
	b := e.SignIn("hr@tenant-b.example")
	lb := apitest.JSON[shiftList](t, e.Do(http.MethodGet, "/api/v1/shifts", b, nil), 200)
	if len(lb.Data) != 1 || lb.Data[0].Name != "General" || lb.Data[0].ID == g.ID {
		t.Fatalf("tenant B: %+v", lb.Data)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/shifts/"+g.ID, b, map[string]any{"name": "Taken"}, "If-Match", g.Version), 404, "tenant B")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", b, map[string]any{"shiftId": nil}), 404, "tenant B branch")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/shift-assignments", b, nil), 404, "tenant B employee")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('shift.created', 'shift.updated')`); n != 3 {
		t.Fatalf("audited %d", n)
	}
}

// The daily cap per state: a branch's shift, an assignment, and a change to a shift in use.
func TestDailyCap(t *testing.T) {
	e, h, ltd, _ := shiftSetup(t)
	long := createShift(t, e, h, map[string]any{"name": "Long day", "kind": "fixed", "startTime": "08:00", "endTime": "18:00", "breakMinutes": 30, "weekdays": []int{1, 2, 3, 4, 5}})
	e.Exec(`UPDATE branches SET state = 'Tamil Nadu' WHERE id = $1`, headOffice)
	r := e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": long.ID})
	problem(t, r, 422, "daily_cap")
	if body := r.Body.String(); !strings.Contains(body, "Tamil Nadu") || !strings.Contains(body, "BR-ATT-001") {
		t.Fatalf("names the state and source: %s", body)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/shift-assignments", h, map[string]any{"shiftId": long.ID, "effectiveFrom": "2026-12-21"}), 422, "daily_cap")
	e.Exec(`UPDATE branches SET state = 'Maharashtra' WHERE id = $1`, headOffice)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", ltd, map[string]any{"shiftId": long.ID}), 403, "branch-limited")
	type branch struct {
		ID, StateCode  string
		DefaultShiftID *string
	}
	br := apitest.JSON[branch](t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": long.ID}), 200)
	if br.StateCode != "IN-MH" || br.DefaultShiftID == nil || *br.DefaultShiftID != long.ID {
		t.Fatalf("branch: %+v", br)
	}
	l := apitest.JSON[shiftList](t, e.Do(http.MethodGet, "/api/v1/shifts", h, nil), 200)
	for _, x := range l.Data {
		if x.Name == "Long day" {
			if len(x.Branches) != 1 || x.Branches[0].ID != headOffice {
				t.Fatalf("branches: %+v", x)
			}
			// 07:30 to 18:30 less 30 minutes is 10 h 30 min, over Maharashtra's 10 h.
			problem(t, e.Do(http.MethodPatch, "/api/v1/shifts/"+x.ID, h, map[string]any{"startTime": "07:30", "endTime": "18:30"}, "If-Match", x.Version), 422, "daily_cap")
			apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/shifts/"+x.ID, h, map[string]any{"startTime": "08:00", "endTime": "18:30"}, "If-Match", x.Version), 200, "10 h exactly")
		}
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": nil}), 200, "cleared")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'branch.default_shift_set'`) != 2 {
		t.Fatal("audited")
	}
}

// Women at night: refused until the safeguards are confirmed and her consent recorded; revoking
// ends the night assignment in progress.
func TestNightWork(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	e.Exec(`UPDATE employees SET gender = 'female' WHERE id = $1`, asha)
	us := createShift(t, e, h, map[string]any{"name": "US support", "kind": "fixed", "startTime": "18:30", "endTime": "03:30", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5}})
	assign := func(s apitest.Session, from string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/shift-assignments", s, map[string]any{"shiftId": us.ID, "effectiveFrom": from})
	}
	r := assign(h, "2026-12-21")
	problem(t, r, 409, "night_safeguards_missing")
	if b := strings.ToLower(r.Body.String()); strings.Contains(b, "female") || strings.Contains(b, "gender") || strings.Contains(b, "woman") || strings.Contains(b, " her ") {
		t.Fatalf("the refusal names no gender: %s", r.Body.String())
	}
	apitest.Status(t, assign(ltd, "2026-12-21"), 404, "a manager not covering her")
	apitest.Status(t, assign(a, "2026-12-21"), 403, "nor herself, without attendance rights")
	st := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200)
	if st.GraceMinutes != 15 || st.Safeguards.Complete || len(st.Safeguards.Items) != 0 || st.Safeguards.Rule == "" || len(st.Rules) != 5 {
		t.Fatalf("settings: %+v", st)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings/night-safeguards", ltd, map[string]any{"items": allSafeguards}), 403, "branch-limited")
	st = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/attendance-settings/night-safeguards", h, map[string]any{"items": allSafeguards[:7]}), 200)
	if st.Safeguards.Complete || st.Safeguards.ConfirmedBy == nil || *st.Safeguards.ConfirmedBy != "HR person" {
		t.Fatalf("seven of eight: %+v", st.Safeguards)
	}
	problem(t, assign(h, "2026-12-21"), 409, "night_safeguards_missing")
	st = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/attendance-settings/night-safeguards", h, map[string]any{"items": allSafeguards}), 200)
	if !st.Safeguards.Complete {
		t.Fatalf("all eight: %+v", st.Safeguards)
	}
	problem(t, assign(h, "2026-12-21"), 409, "night_safeguards_missing") // no consent yet
	c := apitest.JSON[consent](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "give", "date": "2026-12-01"}), 200)
	if !c.InForce || len(c.History) != 1 {
		t.Fatalf("consent: %+v", c)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "give", "date": "2026-12-02"}), 409, "already_given")
	got := apitest.JSON[assignment](t, assign(h, "2026-12-21"), 201)
	if got.Shift.Name != "US support" || got.EffectiveTo != nil {
		t.Fatalf("assigned: %+v", got)
	}
	// Revoking ends it on that date.
	c = apitest.JSON[consent](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "revoke", "date": "2027-01-10"}), 200)
	if c.InForce || c.History[0].RevokedOn == nil || *c.History[0].RevokedOn != "2027-01-10" {
		t.Fatalf("revoked: %+v", c)
	}
	l := apitest.JSON[assignments](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/shift-assignments", h, nil), 200)
	if len(l.Data) != 1 || l.Data[0].EffectiveTo == nil || *l.Data[0].EffectiveTo != "2027-01-10" {
		t.Fatalf("ended: %+v", l)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "revoke", "date": "2027-01-11"}), 409, "not_given")
	problem(t, assign(h, "2027-01-12"), 409, "night_safeguards_missing")
	// A night shift starting after the revoke date holds the revoke back.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "give", "date": "2027-01-11"}), 200, "again")
	apitest.JSON[assignment](t, assign(h, "2027-02-01"), 201)
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/night-consent", h, map[string]any{"action": "revoke", "date": "2027-01-20"}), 409, "night_assignment_scheduled")
	// A day shift needs neither.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('attendance.night_safeguards_confirmed', 'attendance.night_consent_recorded', 'attendance.night_consent_revoked', 'shift.assigned')`); n != 7 {
		t.Fatalf("audited %d", n)
	}
}

// The late mark after the grace, the daily cap mark for HR, the flexi core, and a night shift's
// punches kept on its start date. Late marks never become leave or loss of pay.
func TestDayMarks(t *testing.T) {
	e, h, _, a := shiftSetup(t)
	g := general(t, e, h)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": g.ID}), 200, "General for the head office")
	// November 2026 (IST): Mon 2 in at 09:15 (start + grace: not late), out at 19:00 (9 h 45 min,
	// over the 8 h of a branch without a state); Tue 3 in at 09:16 (late); Sat 7 in at 10:00 (not
	// a working day of the shift).
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-02 03:45Z'), ($1, $2, 'out', '2026-11-02 13:30Z'),
		($1, $2, 'in', '2026-11-03 03:46Z'), ($1, $2, 'out', '2026-11-03 12:00Z'),
		($1, $2, 'in', '2026-11-07 04:30Z'), ($1, $2, 'out', '2026-11-07 06:30Z')`, apitest.TenantA, asha)
	mine := apitest.JSON[markedMonth](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200)
	hr := apitest.JSON[markedMonth](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/attendance/days?month=2026-11", h, nil), 200)
	if mine.LateDays != 1 || hr.LateDays != 1 {
		t.Fatalf("late days: %d %d", mine.LateDays, hr.LateDays)
	}
	if d := mine.Data[1]; d.Shift == nil || d.Shift.Name != "General" || len(d.Marks) != 0 {
		t.Fatalf("Mon 2, mine: %+v", d)
	}
	if d := hr.Data[1]; !slices.Equal(d.Marks, []string{"over_daily_limit"}) {
		t.Fatalf("Mon 2, HR: %+v", d)
	}
	// Z-32a (owner decision D-22b (1)): out at 17:30, 30 minutes before the end, is early leave too.
	if d := mine.Data[2]; !slices.Equal(d.Marks, []string{"late", "early_leave"}) {
		t.Fatalf("Tue 3: %+v", d)
	}
	if d := mine.Data[6]; d.Shift != nil || len(d.Marks) != 0 || len(d.Punches) != 2 {
		t.Fatalf("Sat 7: %+v", d)
	}
	// No grace: 09:15 is late too.
	st := e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 0}), 428, "If-Match required")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 0}, "If-Match", st.Header().Get("ETag")), 200, "grace 0")
	// IMP-152 (owner directive 2026-12-16): a change takes effect from today as a new version and
	// never rewrites a past day's late mark.
	if m := apitest.JSON[markedMonth](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200); m.LateDays != 1 {
		t.Fatalf("a grace change rewrote November: %d", m.LateDays)
	}
	// A version dated from 1 November (as if changed in October) applies to November's days.
	e.Exec(`INSERT INTO policy_setting_versions (tenant_id, area, version, value, effective_from, source)
		SELECT $1, 'attendance', max(version) + 1, jsonb_build_object('grace_minutes', 0), '2026-11-01', 'Company setting'
		FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'attendance'`, apitest.TenantA)
	if m := apitest.JSON[markedMonth](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200); m.LateDays != 2 {
		t.Fatalf("no grace from 1 November: %d", m.LateDays)
	}
	// Flexi from Mon 9: late after the core start plus grace (11:00 + 0).
	fl := createShift(t, e, h, map[string]any{"name": "Flexi core", "kind": "flexi", "startTime": "08:00", "endTime": "20:00", "coreStart": "11:00", "coreEnd": "16:00", "netMinutes": 480, "weekdays": []int{1, 2, 3, 4, 5}})
	apitest.JSON[assignment](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/shift-assignments", h, map[string]any{"shiftId": fl.ID, "effectiveFrom": "2026-11-09"}), 201)
	// A night shift from Mon 16, which ends the flexi assignment there.
	us := createShift(t, e, h, map[string]any{"name": "US support", "kind": "fixed", "startTime": "18:30", "endTime": "03:30", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5}})
	apitest.JSON[assignment](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/shift-assignments", h, map[string]any{"shiftId": us.ID, "effectiveFrom": "2026-11-16"}), 201)
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/shift-assignments", h, map[string]any{"shiftId": g.ID, "effectiveFrom": "2026-11-16"}), 422, "overlap")
	// Mon 9 in at 11:00 (not late), Tue 10 at 11:01 (late); Mon 16 in at 18:30, out Tue 17 at 03:30.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-09 05:30Z'), ($1, $2, 'out', '2026-11-09 13:30Z'),
		($1, $2, 'in', '2026-11-10 05:31Z'), ($1, $2, 'out', '2026-11-10 13:30Z'),
		($1, $2, 'in', '2026-11-16 13:00Z'), ($1, $2, 'out', '2026-11-16 22:00Z')`, apitest.TenantA, asha)
	m := apitest.JSON[markedMonth](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200)
	if d := m.Data[8]; d.Shift == nil || d.Shift.Name != "Flexi core" || len(d.Marks) != 0 {
		t.Fatalf("Mon 9: %+v", d)
	}
	if d := m.Data[9]; !slices.Equal(d.Marks, []string{"late"}) {
		t.Fatalf("Tue 10: %+v", d)
	}
	if d := m.Data[15]; d.Shift == nil || d.Shift.Name != "US support" || len(d.Punches) != 2 || d.WorkedMinutes != 540 || len(d.Marks) != 0 {
		t.Fatalf("Mon 16, the night kept on its start date: %+v", d)
	}
	if d := m.Data[16]; len(d.Punches) != 0 {
		t.Fatalf("Tue 17 has none of Monday's night: %+v", d)
	}
	if m.LateDays != 3 {
		t.Fatalf("late days: %d", m.LateDays)
	}
	cur := apitest.JSON[assignments](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/shift-assignments", h, nil), 200)
	if len(cur.Data) != 2 || cur.CurrentFrom != "assignment" || cur.Current == nil || cur.Current.Name != "US support" ||
		cur.Data[1].EffectiveTo == nil || *cur.Data[1].EffectiveTo != "2026-11-16" {
		t.Fatalf("assignments: %+v", cur)
	}
	// Recorded only: nothing becomes leave or loss of pay.
	if e.Count(`SELECT count(*) FROM leave_requests WHERE employee_id = $1`, asha) != 0 {
		t.Fatal("a late mark made leave")
	}
}
