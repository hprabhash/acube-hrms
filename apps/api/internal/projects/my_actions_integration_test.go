//go:build integration

package projects_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type myActions struct {
	MyActions *struct {
		MonthStart                  string
		RejectedWeeks, EntryQueries int
	}
}

// PRJ-005: the dashboard counts the caller's own actions in the company's current month: the
// timesheet weeks they rejected (an approval step of theirs, rejected) and the questions they
// asked on entries. Only their own, only this month, only timesheets.
func TestPmDashboardMyActions(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	w, pmUser, p1, _ := pmFixture(t, e, s)
	pm := e.SignIn("pm@tenant-a.example")
	get := func(s apitest.Session) (string, int, int) {
		t.Helper()
		d := apitest.JSON[myActions](t, e.Do(http.MethodGet, "/api/v1/pm/dashboard", s, nil), 200)
		if d.MyActions == nil {
			t.Fatal("no myActions")
		}
		return d.MyActions.MonthStart, d.MyActions.RejectedWeeks, d.MyActions.EntryQueries
	}
	today := istToday()
	monthStart := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC).Format(time.DateOnly)
	if m, r, q := get(pm); m != monthStart || r != 0 || q != 0 {
		t.Fatalf("before: %s %d %d, month %s", m, r, q, monthStart)
	}

	const (
		thisMonth = `now()`
		lastMonth = `(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') - interval '1 second'`
	)
	n := 0
	// decide adds a decided step to a request: by whom, how, and when (SQL).
	decide := func(tenant, request, user, status, at string) {
		t.Helper()
		n++
		e.Exec(`INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id, status, decided_by_user_id, decided_at)
			VALUES ($1, $2, $3, $4, $5, $4, `+at+`)`, tenant, request, 10+n, user, status)
	}
	// request adds a decided approval request of a type for a subject and returns its id (a subject
	// has one pending request at most).
	request := func(tenant, typ, subject, by string) string {
		t.Helper()
		var id string
		if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id, status, decided_at)
			VALUES ($1, $2, $3, $4, 'rejected', now()) RETURNING id`, tenant, typ, subject, by).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	const (
		divyaWeek, divyaRequest = "00000000-0000-7000-8000-000000001402", "00000000-0000-7000-8000-000000001502"
		ashaWeek, ashaRequest   = "00000000-0000-7000-8000-000000001404", "00000000-0000-7000-8000-000000001504"
		meenaRequest            = "00000000-0000-7000-8000-000000001505"
		raviWeek                = "00000000-0000-7000-8000-000000001403"
	)
	decide(apitest.TenantA, divyaRequest, pmUser, "rejected", thisMonth) // one week
	decide(apitest.TenantA, ashaRequest, pmUser, "rejected", thisMonth)  // a second week,
	again := request(apitest.TenantA, "timesheet.week", ashaWeek, apitest.UserA1)
	decide(apitest.TenantA, again, pmUser, "rejected", thisMonth)                                                                        // rejected again after a resubmission: still one week
	decide(apitest.TenantA, meenaRequest, pmUser, "rejected", lastMonth)                                                                 // last month
	decide(apitest.TenantA, request(apitest.TenantA, "timesheet.week", raviWeek, apitest.UserA1), pmUser, "approved", thisMonth)         // approved, not rejected
	decide(apitest.TenantA, request(apitest.TenantA, "timesheet.week", raviWeek, apitest.UserA1), apitest.UserA1, "rejected", thisMonth) // somebody else's decision
	decide(apitest.TenantA, request(apitest.TenantA, "wfh.request", raviWeek, apitest.UserA1), pmUser, "rejected", thisMonth)            // not a timesheet
	decide(apitest.TenantB, request(apitest.TenantB, "timesheet.week", raviWeek, apitest.UserB1), apitest.UserB1, "rejected", thisMonth)

	// ask adds a question on the first entry of a week, by whom and when (SQL).
	ask := func(week, user, at string) {
		t.Helper()
		e.Exec(`INSERT INTO timesheet_queries (tenant_id, week_id, entry_id, project_id, employee_id, asked_by_user_id, note, sent_back, created_at)
			SELECT te.tenant_id, te.week_id, te.id, te.project_id, te.employee_id, $2, 'Which ticket is this?', false, `+at+`
			  FROM timesheet_entries te WHERE te.week_id = $1 ORDER BY te.work_date LIMIT 1`, week, user)
	}
	ask(divyaWeek, pmUser, thisMonth)
	ask(ashaWeek, pmUser, thisMonth)
	ask(raviWeek, pmUser, thisMonth)
	ask(raviWeek, pmUser, lastMonth)
	ask(raviWeek, apitest.UserA1, thisMonth) // somebody else's question

	if m, r, q := get(pm); m != monthStart || r != 2 || q != 3 {
		t.Fatalf("the project manager: %s, %d weeks rejected, %d questions", m, r, q)
	}
	// The week asked for does not change the month's figures: they are the caller's this month.
	d := apitest.JSON[myActions](t, e.Do(http.MethodGet, "/api/v1/pm/dashboard?week="+isoWeek(w.AddDate(0, 0, -7*10)), pm, nil), 200)
	if d.MyActions == nil || d.MyActions.RejectedWeeks != 2 || d.MyActions.EntryQueries != 3 || d.MyActions.MonthStart != monthStart {
		t.Fatalf("an older week: %+v", d.MyActions)
	}
	// Another reader of the dashboard counts their own actions, not the project manager's.
	if _, r, q := get(s); r != 0 || q != 0 {
		t.Fatalf("the projects admin: %d weeks rejected, %d questions", r, q)
	}
	_ = p1
}
