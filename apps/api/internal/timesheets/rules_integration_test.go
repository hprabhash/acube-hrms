//go:build integration

package timesheets_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// IMP-160 (owner decision 2026-12-16 item 15; BR-TIM-001 provisional defaults): a week is due on
// Monday at 12:00 company time; reminders on Friday at 16:00 and Monday at 10:00; a day over 9 hours
// needs a note; the approver may reopen an approved week with a reason; Done % is hidden until a
// company turns it on. Every value is an org admin's or HR's setting, versioned and lockable, and a
// change applies to weeks starting after the company's current week. Synthetic data.

type tsSettings struct {
	DeadlineWeekday                   int
	DeadlineTime                      string
	WeekReminderEnabled               bool
	WeekReminderWeekday               int
	WeekReminderTime                  string
	DueReminderEnabled                bool
	DueReminderWeekday                int
	DueReminderTime                   string
	NoteAboveHours                    float64
	ReopenEnabled, DonePercentEnabled bool
	Source, Version, ChangesApplyFrom string
}

type ruledEntry struct {
	ID          string
	Note        *string
	DonePercent *int
}

type ruledWeek struct {
	ID        *string
	Status    string
	WeekStart string
	Late      *bool
	Overdue   bool
	CanReopen bool
	Rules     struct {
		Version                           int
		DeadlineAt                        string
		NoteAboveHours                    float64
		DonePercentEnabled, ReopenEnabled bool
	}
	Reopened *struct {
		At, By, Reason string
	}
	ApprovalRequestID *string
	Entries           []ruledEntry
}

// ist is the fixtures' company zone, Asia/Kolkata.
var ist = time.FixedZone("IST", 5*3600+1800)

// rulesSetup adds an org admin and HR to the timesheet setup. Since Z-34b (owner decision D-23
// (4)) both hold timesheets.settings.manage, as their system roles do by default; before it, the
// settings followed organization.settings.manage or all-branch leave.manage (the rule changed, and
// this setup with it).
func rulesSetup(t *testing.T) (e *apitest.Env, adm, hr, m, a apitest.Session) {
	e, _, m, a = setup(t)
	admin := e.User(apitest.TenantA, "admin@tenant-a.example", "Arun Admin")
	e.Grant(admin, "organization.settings.manage", "organization.settings.view", "timesheets.settings.manage")
	h := e.User(apitest.TenantA, "hrlead@tenant-a.example", "Hema HR")
	e.Grant(h, "leave.manage", "leave.view", "timesheets.settings.manage")
	return e, e.SignIn("admin@tenant-a.example"), e.SignIn("hrlead@tenant-a.example"), m, a
}

func getSettings(t *testing.T, e *apitest.Env, s apitest.Session) tsSettings {
	t.Helper()
	return apitest.JSON[tsSettings](t, e.Do(http.MethodGet, "/api/v1/timesheet-settings", s, nil), 200)
}

func putBody(s tsSettings) map[string]any {
	return map[string]any{
		"deadlineWeekday": s.DeadlineWeekday, "deadlineTime": s.DeadlineTime,
		"weekReminderEnabled": s.WeekReminderEnabled, "weekReminderWeekday": s.WeekReminderWeekday, "weekReminderTime": s.WeekReminderTime,
		"dueReminderEnabled": s.DueReminderEnabled, "dueReminderWeekday": s.DueReminderWeekday, "dueReminderTime": s.DueReminderTime,
		"noteAboveHours": s.NoteAboveHours, "reopenEnabled": s.ReopenEnabled, "donePercentEnabled": s.DonePercentEnabled,
	}
}

func change(t *testing.T, e *apitest.Env, s apitest.Session, edit func(*tsSettings)) tsSettings {
	t.Helper()
	cur := getSettings(t, e, s)
	edit(&cur)
	return apitest.JSON[tsSettings](t, e.Do(http.MethodPut, "/api/v1/timesheet-settings", s, putBody(cur), "If-Match", cur.Version), 200)
}

func myWeek(t *testing.T, e *apitest.Env, a apitest.Session, ws string) ruledWeek {
	t.Helper()
	return apitest.JSON[ruledWeek](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+ws, a, nil), 200)
}

func submit(e *apitest.Env, a apitest.Session, ws string) *httptest.ResponseRecorder {
	return e.Do(http.MethodPost, "/api/v1/me/timesheets/"+ws+"/submit", a, nil)
}

// approveWeek has the manager approve a submitted week.
func approveWeek(t *testing.T, e *apitest.Env, m apitest.Session, apr string) {
	t.Helper()
	ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+apr, m, nil), 200)
	apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+ap.ID+"/steps/"+ap.Steps[0].ID+"/decision", m, map[string]any{"decision": "approve"}), 200)
}

func reopen(e *apitest.Env, s apitest.Session, id, reason string) *httptest.ResponseRecorder {
	return e.Do(http.MethodPost, "/api/v1/timesheets/weeks/"+id+"/reopen", s, map[string]any{"reason": reason})
}

func dayAfter(d string, n int) string {
	x, _ := time.Parse(time.DateOnly, d)
	return x.AddDate(0, 0, n).Format(time.DateOnly)
}

func TestTimesheetSettings(t *testing.T) {
	e, adm, hr, m, a := rulesSetup(t)
	s := getSettings(t, e, adm)
	if s.DeadlineWeekday != 1 || s.DeadlineTime != "12:00" || !s.WeekReminderEnabled || s.WeekReminderWeekday != 5 || s.WeekReminderTime != "16:00" ||
		!s.DueReminderEnabled || s.DueReminderWeekday != 1 || s.DueReminderTime != "10:00" || s.NoteAboveHours != 9 || !s.ReopenEnabled || s.DonePercentEnabled ||
		!strings.Contains(s.Source, "item 15") {
		t.Fatalf("defaults: %+v", s)
	}
	// A change applies from the Monday after the company's current week.
	from, err := time.Parse(time.DateOnly, s.ChangesApplyFrom)
	if today := time.Now().In(ist).Format(time.DateOnly); err != nil || from.Weekday() != time.Monday || s.ChangesApplyFrom <= today || s.ChangesApplyFrom > dayAfter(today, 7) {
		t.Fatalf("changes apply from %q", s.ChangesApplyFrom)
	}
	getSettings(t, e, hr)
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/timesheet-settings", m, nil), 403, "an approver does not own the settings")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/timesheet-settings", a, nil), 403, "nor an employee")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/timesheet-settings", a, putBody(s), "If-Match", s.Version), 403, "employee")
	// Z-34b (D-23 (4)): the settings follow their own permission only.
	other := e.User(apitest.TenantA, "leaveonly@tenant-a.example", "Leave only")
	e.Grant(other, "leave.manage", "organization.settings.manage")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/timesheet-settings", e.SignIn("leaveonly@tenant-a.example"), nil), 403, "leave.manage or organization.settings.manage alone")
	for _, c := range []struct {
		edit  func(*tsSettings)
		field string
	}{
		{func(x *tsSettings) { x.DueReminderTime = "12:30" }, "/dueReminderTime"},
		{func(x *tsSettings) { x.NoteAboveHours = 9.1 }, "/noteAboveHours"},
		{func(x *tsSettings) { x.NoteAboveHours = 13 }, "/noteAboveHours"},
		{func(x *tsSettings) { x.DeadlineTime = "25:00" }, "/deadlineTime"},
		{func(x *tsSettings) { x.WeekReminderWeekday = 8 }, "/weekReminderWeekday"},
	} {
		bad := s
		c.edit(&bad)
		if w := e.Do(http.MethodPut, "/api/v1/timesheet-settings", hr, putBody(bad), "If-Match", s.Version); w.Code != 422 || !strings.Contains(w.Body.String(), c.field) {
			t.Fatalf("%s: %d %s", c.field, w.Code, w.Body.String())
		}
	}
	u := s
	u.NoteAboveHours, u.DonePercentEnabled, u.DueReminderEnabled, u.DueReminderTime = 10, true, false, "13:00"
	got := apitest.JSON[tsSettings](t, e.Do(http.MethodPut, "/api/v1/timesheet-settings", hr, putBody(u), "If-Match", s.Version), 200)
	if got.NoteAboveHours != 10 || !got.DonePercentEnabled || got.DueReminderEnabled || got.DueReminderTime != "13:00" || got.Source != "Company setting" {
		t.Fatalf("saved (a due reminder after the deadline is fine while it is off): %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/timesheet-settings", hr, putBody(s), "If-Match", s.Version), 412, "stale")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'timesheet.settings_updated'`) != 1 {
		t.Fatal("audited")
	}
	if e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'timesheets' AND tenant_id = $1`, apitest.TenantA) != 2 {
		t.Fatal("a new version")
	}
	// The area is on Policy settings; an org admin locks it and HR's change is refused.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/timesheets/lock", adm, map[string]any{"reason": "Agreed with the delivery leads"}), 200, "locked")
	w := e.Do(http.MethodPut, "/api/v1/timesheet-settings", hr, putBody(got), "If-Match", got.Version)
	if apitest.Status(t, w, 409, "locked"); !strings.Contains(w.Body.String(), "setting_locked") {
		t.Fatalf("lock code: %s", w.Body.String())
	}
}

// TIME-006: the deadline in the company's time zone; a late week is flagged, never blocked.
func TestDeadlineAndLate(t *testing.T) {
	e, _, _, _, a := rulesSetup(t)
	w := myWeek(t, e, a, week)
	if w.Rules.DeadlineAt != "2026-12-07T06:30:00Z" || w.Rules.NoteAboveHours != 9 || w.Rules.DonePercentEnabled || !w.Rules.ReopenEnabled || w.Rules.Version != 1 {
		t.Fatalf("the week of 30 Nov is due Monday 7 Dec at 12:00 IST: %+v", w.Rules)
	}
	if w.Late != nil || !w.Overdue {
		t.Fatalf("not submitted and past its deadline: overdue, not yet late: %+v", w)
	}
	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 201)
	w = apitest.JSON[ruledWeek](t, submit(e, a, week), 200)
	if w.Status != "submitted" || w.Late == nil || !*w.Late || w.Overdue {
		t.Fatalf("submitted after the deadline: late, and still submitted: %+v", w)
	}
	// A week two weeks ahead is on time.
	today := time.Now().In(ist)
	ahead := today.AddDate(0, 0, 14-(int(today.Weekday())+6)%7).Format(time.DateOnly)
	apitest.JSON[entry](t, add(e, a, ahead, body(ahead, pos, 8, 8)), 201)
	if f := apitest.JSON[ruledWeek](t, submit(e, a, ahead), 200); f.Late == nil || *f.Late {
		t.Fatalf("on time: %+v", f)
	}
	l := apitest.JSON[struct {
		Data []struct {
			WeekStart string
			Late      *bool
		}
	}](t, e.Do(http.MethodGet, "/api/v1/me/timesheets", a, nil), 200)
	if len(l.Data) != 2 || l.Data[1].WeekStart != week || l.Data[1].Late == nil || !*l.Data[1].Late || *l.Data[0].Late {
		t.Fatalf("the list flags the late week: %+v", l.Data)
	}
}

// TIME-006: a day over the threshold needs a note before the week goes; a changed threshold is the
// check for the weeks after the change.
func TestDailyNote(t *testing.T) {
	e, _, hr, _, a := rulesSetup(t)
	x := apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", pos, 8, 9.25)), 201)
	if w := submit(e, a, week); w.Code != 422 || !strings.Contains(w.Body.String(), "note_required") || !strings.Contains(w.Body.String(), "/entries") {
		t.Fatalf("9.25 hours without a note: %d %s", w.Code, w.Body.String())
	}
	b := body("2026-12-01", pos, 8, 9.25)
	b["note"] = "  "
	if y := apitest.JSON[ruledEntry](t, e.Do(http.MethodPut, "/api/v1/me/timesheet-entries/"+x.ID, a, b), 200); y.Note != nil {
		t.Fatalf("a blank note is no note: %+v", y)
	}
	problem(t, submit(e, a, week), 422, "note_required")
	b["note"] = strings.Repeat("n", 501)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/timesheet-entries/"+x.ID, a, b), 422, "a note of up to 500 characters")
	b["note"] = "Release night for the POS rollout"
	if y := apitest.JSON[ruledEntry](t, e.Do(http.MethodPut, "/api/v1/me/timesheet-entries/"+x.ID, a, b), 200); y.Note == nil || *y.Note != "Release night for the POS rollout" {
		t.Fatalf("noted: %+v", y)
	}
	apitest.JSON[ruledWeek](t, submit(e, a, week), 200)

	// HR raises the threshold to 10 hours: from the next week on, 9.25 needs no note; 10.5 does.
	s := change(t, e, hr, func(x *tsSettings) { x.NoteAboveHours = 10 })
	later := s.ChangesApplyFrom
	if w := myWeek(t, e, a, later); w.Rules.NoteAboveHours != 10 || w.Rules.Version != 2 {
		t.Fatalf("the later week follows the change: %+v", w.Rules)
	}
	if w := myWeek(t, e, a, week); w.Rules.NoteAboveHours != 9 {
		t.Fatalf("the submitted week keeps its rules: %+v", w.Rules)
	}
	apitest.JSON[entry](t, add(e, a, later, body(later, pos, 8, 9.25)), 201)
	y := apitest.JSON[entry](t, add(e, a, later, body(dayAfter(later, 1), pos, 8, 10.5)), 201)
	if w := submit(e, a, later); w.Code != 422 || !strings.Contains(w.Body.String(), "note_required") {
		t.Fatalf("10.5 hours: %d %s", w.Code, w.Body.String())
	}
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/timesheet-entries/"+y.ID, a, nil), 204, "removed")
	apitest.JSON[ruledWeek](t, submit(e, a, later), 200)
}

// The approver reopens an approved week with a reason; never the employee; while the week's rules
// allow it. In-app notice only.
func TestReopen(t *testing.T) {
	e, _, hr, m, a := rulesSetup(t)
	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 201)
	w := apitest.JSON[ruledWeek](t, submit(e, a, week), 200)
	problem(t, reopen(e, m, *w.ID, "Wrong project"), 409, "not_approved")
	approveWeek(t, e, m, *w.ApprovalRequestID)
	if got := apitest.JSON[ruledWeek](t, e.Do(http.MethodGet, "/api/v1/timesheets/"+*w.ID, m, nil), 200); !got.CanReopen {
		t.Fatalf("the approver may reopen: %+v", got)
	}
	if got := myWeek(t, e, a, week); got.CanReopen {
		t.Fatal("the employee may not")
	}
	apitest.Status(t, reopen(e, a, *w.ID, "I made a mistake"), 403, "never the employee")
	e.User(apitest.TenantA, "other@tenant-a.example", "Other person")
	apitest.Status(t, reopen(e, e.SignIn("other@tenant-a.example"), *w.ID, "Looks wrong"), 404, "someone who cannot see it")
	if r := reopen(e, m, *w.ID, " x "); r.Code != 422 || !strings.Contains(r.Body.String(), "/reason") {
		t.Fatalf("a reason: %d %s", r.Code, r.Body.String())
	}
	got := apitest.JSON[ruledWeek](t, reopen(e, m, *w.ID, "Monday belongs to the Claims project"), 200)
	if got.Status != "draft" || got.Reopened == nil || got.Reopened.Reason != "Monday belongs to the Claims project" || got.Reopened.By != "Manager person" ||
		got.Late == nil || !*got.Late || got.CanReopen {
		t.Fatalf("reopened: %+v", got)
	}
	e.WantNotified("timesheet.reopened", "asha@tenant-a.example")
	// Z-45 (00146) changed this rule: these notices are now emailed under the usual switches, so each
	// has exactly one email delivery (queued or suppressed); before, none had any.
	if n := e.Count(`SELECT count(*) FROM notifications n WHERE n.notification_type = 'timesheet.reopened' AND (SELECT count(*) FROM notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'email') <> 1`); n != 0 {
		t.Fatalf("%d reopened notices without exactly one email delivery", n)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'timesheet.week_reopened'`) != 1 {
		t.Fatal("audited")
	}
	// Asha corrects and resubmits; the week goes back to the approver.
	apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", claims, 1, 1)), 201)
	if r := apitest.JSON[ruledWeek](t, submit(e, a, week), 200); r.Status != "submitted" || r.ApprovalRequestID == nil {
		t.Fatalf("resubmitted: %+v", r)
	}

	// HR turns reopening off: weeks after the change cannot be reopened.
	s := change(t, e, hr, func(x *tsSettings) { x.ReopenEnabled = false })
	later := s.ChangesApplyFrom
	apitest.JSON[entry](t, add(e, a, later, body(later, pos, 8, 8)), 201)
	l := apitest.JSON[ruledWeek](t, submit(e, a, later), 200)
	approveWeek(t, e, m, *l.ApprovalRequestID)
	if g := apitest.JSON[ruledWeek](t, e.Do(http.MethodGet, "/api/v1/timesheets/"+*l.ID, m, nil), 200); g.CanReopen || g.Rules.ReopenEnabled {
		t.Fatalf("reopen off for the later week: %+v", g)
	}
	problem(t, reopen(e, m, *l.ID, "Wrong project"), 409, "reopen_off")
}

// Codex (IMP-160 review, Medium): an approver who does not manage the employee (a step assigned to
// someone else) finds the week they approved in the team list, so they can reopen it.
func TestReopenFromTeamList(t *testing.T) {
	e, _, _, _, a := rulesSetup(t)
	d := e.User(apitest.TenantA, "deputy@tenant-a.example", "Deputy approver")
	e.Grant(d, "approvals.decide")
	dep := e.SignIn("deputy@tenant-a.example")
	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 201)
	w := apitest.JSON[ruledWeek](t, submit(e, a, week), 200)
	team := func() string {
		r := e.Do(http.MethodGet, "/api/v1/timesheets?team=true", dep, nil)
		if r.Code != 200 {
			t.Fatalf("team list: %d %s", r.Code, r.Body.String())
		}
		return r.Body.String()
	}
	if strings.Contains(team(), *w.ID) {
		t.Fatal("not before they are the week's approver")
	}
	e.Exec(`UPDATE approval_steps SET approver_user_id = $1 WHERE approval_request_id = $2`, d, *w.ApprovalRequestID)
	approveWeek(t, e, dep, *w.ApprovalRequestID)
	if !strings.Contains(team(), *w.ID) {
		t.Fatal("the approver finds the week they approved in the team list")
	}
	if got := apitest.JSON[ruledWeek](t, reopen(e, dep, *w.ID, "Monday belongs to the Claims project"), 200); got.Status != "draft" ||
		got.Reopened == nil || got.Reopened.By != "Deputy approver" || got.ApprovalRequestID != nil || got.CanReopen {
		t.Fatalf("reopened, answered from the view before (the draft is no longer theirs to read): %+v", got)
	}
	if r := myWeek(t, e, a, week); r.Status != "draft" || r.Reopened == nil || r.Reopened.By != "Deputy approver" {
		t.Fatalf("the employee sees the reopened week: %+v", r)
	}
}

// TIME-007: Done % is hidden until a company turns it on (for the weeks after the change).
func TestDonePercent(t *testing.T) {
	e, _, hr, _, a := rulesSetup(t)
	b := body("2026-11-30", pos, 8, 8)
	b["donePercent"] = 40
	problem(t, add(e, a, week, b), 422, "done_percent_off")
	x := apitest.JSON[ruledEntry](t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 201)
	if x.DonePercent != nil {
		t.Fatalf("hidden: %+v", x)
	}
	s := change(t, e, hr, func(x *tsSettings) { x.DonePercentEnabled = true })
	later := s.ChangesApplyFrom
	if w := myWeek(t, e, a, later); !w.Rules.DonePercentEnabled {
		t.Fatalf("shown for the later week: %+v", w.Rules)
	}
	b = body(later, pos, 8, 8)
	b["donePercent"] = 101
	apitest.Status(t, add(e, a, later, b), 422, "0 to 100")
	b["donePercent"] = 40
	if y := apitest.JSON[ruledEntry](t, add(e, a, later, b), 201); y.DonePercent == nil || *y.DonePercent != 40 {
		t.Fatalf("kept: %+v", y)
	}
	if w := myWeek(t, e, a, week); w.Rules.DonePercentEnabled {
		t.Fatal("the earlier week keeps it hidden")
	}
}

// TIME-006: reminders on Friday 16:00 and Monday 10:00 IST, once each, in-app only; a changed time
// is used for the weeks after the change.
func TestReminderJob(t *testing.T) {
	e, _, hr, _, _ := rulesSetup(t)
	run := func(at time.Time) [2]int {
		t.Helper()
		wk, due, err := jobs.TimesheetReminders(t.Context(), e.D.Pool(t, testdb.Worker), at)
		if err != nil {
			t.Fatal(err)
		}
		return [2]int{wk, due}
	}
	// The week of 9 Nov 2026: Asha is on POS and has saved nothing.
	for _, c := range []struct {
		at   time.Time
		want [2]int
		what string
	}{
		{time.Date(2026, 11, 13, 15, 59, 0, 0, ist), [2]int{0, 0}, "Friday 15:59"},
		{time.Date(2026, 11, 13, 16, 0, 0, 0, ist), [2]int{1, 0}, "Friday 16:00"},
		{time.Date(2026, 11, 13, 17, 0, 0, 0, ist), [2]int{0, 0}, "once"},
		{time.Date(2026, 11, 16, 10, 0, 0, 0, ist), [2]int{0, 1}, "Monday 10:00"},
		{time.Date(2026, 11, 16, 11, 0, 0, 0, ist), [2]int{0, 0}, "once"},
	} {
		if got := run(c.at); got != c.want {
			t.Fatalf("%s: %v, want %v", c.what, got, c.want)
		}
	}
	e.WantNotified("timesheet.reminder_week", "asha@tenant-a.example")
	e.WantNotified("timesheet.reminder_due", "asha@tenant-a.example")
	// Z-45 (00146) changed this rule: these notices are now emailed under the usual switches, so each
	// has exactly one email delivery (queued or suppressed); before, none had any.
	if n := e.Count(`SELECT count(*) FROM notifications n WHERE n.notification_type LIKE 'timesheet.reminder%' AND (SELECT count(*) FROM notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'email') <> 1`); n != 0 {
		t.Fatalf("%d timesheet reminders without exactly one email delivery", n)
	}
	// HR moves the Friday reminder to 17:00: the next week's Friday follows it.
	s := change(t, e, hr, func(x *tsSettings) { x.WeekReminderTime = "17:00" })
	mon, _ := time.ParseInLocation(time.DateOnly, s.ChangesApplyFrom, ist)
	fri := mon.AddDate(0, 0, 4)
	if got := run(fri.Add(16*time.Hour + 30*time.Minute)); got != [2]int{0, 0} {
		t.Fatalf("16:30 after the change: %v", got)
	}
	if got := run(fri.Add(17 * time.Hour)); got != [2]int{1, 0} {
		t.Fatalf("17:00 after the change: %v", got)
	}
}
