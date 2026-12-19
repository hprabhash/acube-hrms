//go:build integration

package projects_test

import (
	"net/http"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-131: the project manager dashboard and the project settings. Fictional data.

type pmPerson struct {
	Employee           struct{ ID, EmployeeCode, DisplayName string }
	TimesheetStatus    string
	LoggedHours        *string
	AvailableHours     string
	LeaveDays          float64
	UtilisationPercent *int
}

type pmFlag struct {
	Kind, Name                       string
	EmployeeID, ProjectID, RequestID *string
	Percent, Days                    *int
}

type pmDashboard struct {
	Week struct {
		IsoWeek, Start, End string
		Ended               bool
	}
	Settings struct {
		WeeklyHours, LeaveDayHours float64
		IsDefault                  bool
		Source, Version            string
	}
	Kpis struct {
		TeamSize, ProjectCount, SubmittedCount, NotSubmittedCount, PendingApprovals, ProjectsAtWarn int
		TeamUtilisationPercent                                                                      *int
		LoggedHours, AvailableHours                                                                 string
	}
	People   []pmPerson
	Flags    []pmFlag
	Trend    []struct{ WeekStart, SubmittedHours, ApprovedHours, PendingHours string }
	Projects []struct {
		ID, Code, Name, Status, ApprovedHours, MonthApprovedHours string
		EstimatedHours                                            *string
		UsedPercent                                               *int
		AtWarn                                                    bool
		WarnAtPercent                                             int
		Client                                                    ref
	}
	Month struct{ Start, ApprovedHours, BillableHours string }
	Queue []struct {
		RequestID, RequestedBy, SubmittedAt string
		WeekStart, Hours                    *string
		WaitingDays                         int
	}
}

type projectSettings struct {
	WeeklyHours, LeaveDayHours                                        float64
	UnderUtilisationPercent, OverUtilisationPercent, ApprovalWaitDays int
	IsDefault                                                         bool
	Source, Version                                                   string
}

const (
	raviEmployee  = "00000000-0000-7000-8000-000000001311"
	divyaEmployee = "00000000-0000-7000-8000-000000001312"
	meenaEmployee = "00000000-0000-7000-8000-000000001313"
	pmLeaveType   = "00000000-0000-7000-8000-000000001314"
)

func isoWeek(d time.Time) string {
	y, w := d.ISOWeek()
	return strconv.Itoa(y) + "-W" + pad2(w)
}

func pad2(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}

// timesheetWeek records an employee's week on a project, one entry a day from Monday, in the
// status given (draft, submitted or approved), submitted the given days ago, and when approver
// is not empty a pending step for that user.
func timesheetWeek(e *apitest.Env, n int, employee, requester, project string, monday time.Time, status string, daysAgo int, approver string, hours ...float64) {
	week := "00000000-0000-7000-8000-0000000014" + pad2(n)
	e.Exec(`INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start) VALUES ($1, $2, $3, $4)`, week, apitest.TenantA, employee, monday.Format(time.DateOnly))
	for i, h := range hours {
		e.Exec(`INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
			VALUES ($1, $2, $3, $4::date + $5::int, $6, 'Build the search API', $7, $7)`, apitest.TenantA, week, employee, monday.Format(time.DateOnly), i, project, h)
	}
	if status == "draft" {
		return
	}
	request := "00000000-0000-7000-8000-0000000015" + pad2(n)
	e.Exec(`INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id, submitted_at)
		VALUES ($1, $2, 'timesheet.week', $3, $4, now() - make_interval(days => $5::int))`, request, apitest.TenantA, week, requester, daysAgo)
	if approver != "" {
		e.Exec(`INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`, apitest.TenantA, request, approver)
	}
	e.Exec(`UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = $2, submitted_at = now() - make_interval(days => $3::int) WHERE id = $1`, week, request, daysAgo)
	if status == "approved" {
		e.Exec(`UPDATE timesheet_weeks SET status = 'approved' WHERE id = $1`, week)
	}
}

// pmFixture: the project manager manages P1 (estimate 60 h); Asha, Ravi and Divya are on it,
// Meena only on P2. Last complete week (W): Asha submitted 46 h (her manager is the project
// manager, who has her step, waiting 3 days), Divya's 10 h are approved, Ravi's week is a draft
// and he had a day of approved leave. The week before, Asha's 40 h were approved.
func pmFixture(t *testing.T, e *apitest.Env, s apitest.Session) (w time.Time, pmUser string, p1, p2 project) {
	t.Helper()
	today := istToday()
	w = today.AddDate(0, 0, -int((today.Weekday()+6)%7)-7)
	pmUser = e.User(apitest.TenantA, "pm@tenant-a.example", "Karthik Raman")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ($1, $2, $3, 'ATS-000133', 'Karthik', 'Raman', '2026-01-01')`, pmEmployee, apitest.TenantA, pmUser)
	e.GrantIn(pmUser, []string{headOffice}, "projects.master.view", "projects.master.manage", "projects.assignments.view", "projects.assignments.manage")
	for _, p := range []struct{ id, code, first, last string }{{raviEmployee, "ATS-000311", "Ravi", "Shankar"}, {divyaEmployee, "ATS-000312", "Divya", "Natarajan"}, {meenaEmployee, "ATS-000313", "Meena", "Krishnan"}} {
		e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES ($1, $2, $3, $4, $5, '2025-01-01')`, p.id, apitest.TenantA, p.code, p.first, p.last)
	}
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2025-01-01', $3, $4, $5, $6)`, apitest.TenantA, asha, headOffice, department, designation, pmEmployee)
	c := newClient(t, e, s, "KAVERI")
	start := day(w, -60)
	p1, _ = newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "POS", "name": "POS Modernisation", "startDate": start, "billable": true, "estimatedHours": "60", "managerEmployeeId": pmEmployee})
	p2, _ = newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "WH", "name": "Warehouse App", "startDate": start, "billable": false})
	for _, a := range []struct{ project, employee string }{{p1.ID, asha}, {p1.ID, raviEmployee}, {p1.ID, divyaEmployee}, {p2.ID, meenaEmployee}} {
		apitest.JSON[assignment](t, e.Do(http.MethodPost, "/api/v1/projects/"+a.project+"/assignments", s,
			map[string]any{"employeeId": a.employee, "startDate": day(w, -30), "allocationPercent": "100", "billable": true}), 201)
	}
	timesheetWeek(e, 1, asha, apitest.UserA1, p1.ID, w, "submitted", 3, pmUser, 10, 9, 9, 9, 9)
	timesheetWeek(e, 2, divyaEmployee, apitest.UserA1, p1.ID, w, "approved", 1, "", 5, 5)
	timesheetWeek(e, 3, raviEmployee, apitest.UserA1, p1.ID, w, "draft", 0, "", 6)
	timesheetWeek(e, 4, asha, apitest.UserA1, p1.ID, w.AddDate(0, 0, -7), "approved", 8, "", 8, 8, 8, 8, 8)
	timesheetWeek(e, 5, meenaEmployee, apitest.UserA1, p2.ID, w, "approved", 1, "", 8)
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ($1, $2, 'PMD', 'Casual leave', true, 12)`, pmLeaveType, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) VALUES ($1, $2, $3, $4, $4, 1, 'approved')`,
		apitest.TenantA, raviEmployee, pmLeaveType, day(w, 2))
	return w, pmUser, p1, p2
}

func dashboard(t *testing.T, e *apitest.Env, s apitest.Session, q string) pmDashboard {
	t.Helper()
	return apitest.JSON[pmDashboard](t, e.Do(http.MethodGet, "/api/v1/pm/dashboard"+q, s, nil), 200)
}

func flagLine(fs []pmFlag) string {
	out := ""
	for _, f := range fs {
		out += f.Kind + ":" + f.Name
		if f.Percent != nil {
			out += ":" + strconv.Itoa(*f.Percent) + "%"
		}
		if f.Days != nil {
			out += ":" + strconv.Itoa(*f.Days) + "d"
		}
		out += ";"
	}
	return out
}

// PRJ-005 (IMP-131): a week on the manager's projects: utilisation, flags, trend, budget and
// the manager's own approvals; nobody from another manager's project or another company.
func TestPmDashboard(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	w, pmUser, p1, _ := pmFixture(t, e, s)
	pm := e.SignIn("pm@tenant-a.example")

	d := dashboard(t, e, pm, "")
	if d.Week.Start != w.Format(time.DateOnly) || d.Week.End != day(w, 6) || !d.Week.Ended || d.Week.IsoWeek != isoWeek(w) {
		t.Fatalf("the last complete week by default: %+v", d.Week)
	}
	if !d.Settings.IsDefault || d.Settings.WeeklyHours != 40 || d.Settings.LeaveDayHours != 8 || d.Settings.Version != `"0"` {
		t.Fatalf("the provisional settings: %+v", d.Settings)
	}
	got := ""
	for _, p := range d.People {
		got += p.Employee.DisplayName + " " + p.TimesheetStatus + " " + deref(p.LoggedHours) + "/" + p.AvailableHours + " " + strconv.FormatFloat(p.LeaveDays, 'f', 1, 64) + " " + intOr(p.UtilisationPercent) + "; "
	}
	if got != "Asha A submitted 46.00/40.00 0.0 115%; Divya Natarajan approved 10.00/40.00 0.0 25%; Ravi Shankar draft -/32.00 1.0 -; " {
		t.Fatalf("people by name, a draft's hours never shown, leave taken from the week: %s", got)
	}
	k := d.Kpis
	if k.TeamSize != 3 || k.ProjectCount != 1 || k.SubmittedCount != 2 || k.NotSubmittedCount != 1 || intOr(k.TeamUtilisationPercent) != "70%" ||
		k.LoggedHours != "56.00" || k.AvailableHours != "80.00" || k.PendingApprovals != 1 || k.ProjectsAtWarn != 1 {
		t.Fatalf("the KPIs: %+v", k)
	}
	if f := flagLine(d.Flags); f != "missing_timesheet:Ravi Shankar;over_utilised:Asha A:115%;under_utilised:Divya Natarajan:25%;budget:POS Modernisation:83%;approval_waiting:Asha A:3d;" {
		t.Fatalf("the flags: %s", f)
	}
	if len(d.Trend) != 6 || d.Trend[0].WeekStart != day(w, -35) || d.Trend[5].WeekStart != w.Format(time.DateOnly) {
		t.Fatalf("six weeks to W: %+v", d.Trend)
	}
	if tr := d.Trend[4]; tr.SubmittedHours != "40.00" || tr.ApprovedHours != "40.00" || tr.PendingHours != "0.00" {
		t.Fatalf("the week before: %+v", tr)
	}
	if tr := d.Trend[5]; tr.SubmittedHours != "56.00" || tr.ApprovedHours != "10.00" || tr.PendingHours != "46.00" {
		t.Fatalf("W, drafts left out: %+v", tr)
	}
	if len(d.Projects) != 1 || d.Projects[0].ID != p1.ID || d.Projects[0].ApprovedHours != "50.00" || d.Projects[0].UsedPercent == nil || *d.Projects[0].UsedPercent != 83 ||
		!d.Projects[0].AtWarn || d.Projects[0].Client.Name != "Client KAVERI" {
		t.Fatalf("the manager's projects against budget: %+v", d.Projects)
	}
	// The month W starts in: the approved hours on days of that month.
	want := 0.0
	for i := 0; i < 5; i++ {
		if w.AddDate(0, 0, -7+i).Month() == w.Month() {
			want += 8 // Asha's approved week before W
		}
		if i < 2 && w.AddDate(0, 0, i).Month() == w.Month() {
			want += 5 // Divya's approved days of W
		}
	}
	month := time.Date(w.Year(), w.Month(), 1, 0, 0, 0, 0, time.UTC).Format(time.DateOnly)
	if wantS := strconv.FormatFloat(want, 'f', 2, 64); d.Month.Start != month || d.Month.ApprovedHours != wantS || d.Month.BillableHours != wantS || d.Projects[0].MonthApprovedHours != wantS {
		t.Fatalf("the month's approved and billable hours (want %s): %+v %+v", wantS, d.Month, d.Projects[0])
	}
	if len(d.Queue) != 1 || d.Queue[0].RequestedBy != "Asha A" || deref(d.Queue[0].WeekStart) != w.Format(time.DateOnly) || deref(d.Queue[0].Hours) != "46.00" || d.Queue[0].WaitingDays != 3 {
		t.Fatalf("the manager's approvals: %+v", d.Queue)
	}

	// Another week; the current week (not over: no missing timesheet); weeks out of range.
	prev := dashboard(t, e, pm, "?week="+isoWeek(w.AddDate(0, 0, -7)))
	if prev.Week.Start != day(w, -7) || len(prev.People) != 3 || prev.People[0].TimesheetStatus != "approved" || deref(prev.People[0].LoggedHours) != "40.00" {
		t.Fatalf("the week before: %+v", prev.People)
	}
	cur := dashboard(t, e, pm, "?week="+isoWeek(w.AddDate(0, 0, 7)))
	if cur.Week.Ended || len(cur.People) != 3 {
		t.Fatalf("the current week: %+v", cur.Week)
	}
	for _, f := range cur.Flags {
		if f.Kind == "missing_timesheet" {
			t.Fatalf("no missing timesheet before the week ends: %+v", cur.Flags)
		}
	}
	for _, q := range []string{"?week=" + isoWeek(w.AddDate(0, 0, 14)), "?week=" + isoWeek(w.AddDate(0, 0, -7*53)), "?week=2026-W60", "?week=2026-W00"} {
		problemAt(t, apitest.Status(t, e.Do(http.MethodGet, "/api/v1/pm/dashboard"+q, pm, nil), 422, q), "/week")
	}

	// All scope covers every project; no permission is 403; another company sees nobody, as [].
	all := dashboard(t, e, s, "")
	if all.Kpis.TeamSize != 4 || all.Kpis.ProjectCount != 2 || all.Kpis.PendingApprovals != 0 || len(all.Queue) != 0 {
		t.Fatalf("all scope: %+v", all.Kpis)
	}
	// KL-129: the manager's delegate today counts and lists the waiting week too.
	del := e.User(apitest.TenantA, "pm-delegate@tenant-a.example", "PM delegate")
	e.Grant(del, "projects.master.view", "approvals.decide")
	e.Exec(`INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
		VALUES ($1, $2, $3, current_date - 1, current_date + 1, 'Fictional: on leave')`, apitest.TenantA, pmUser, del)
	if dd := dashboard(t, e, e.SignIn("pm-delegate@tenant-a.example"), ""); dd.Kpis.PendingApprovals != 1 || len(dd.Queue) != 1 || dd.Queue[0].RequestedBy != "Asha A" {
		t.Fatalf("the delegate's approvals: %+v %+v", dd.Kpis, dd.Queue)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/pm/dashboard", e.SignIn("asha@tenant-a.example"), nil), 403, "no permission")
	b := e.User(apitest.TenantB, "projects@tenant-b.example", "Projects B")
	e.Grant(b, "projects.master.view")
	nb := dashboard(t, e, e.SignIn("projects@tenant-b.example"), "")
	if nb.People == nil || nb.Flags == nil || nb.Projects == nil || nb.Queue == nil || len(nb.People)+len(nb.Flags)+len(nb.Projects)+len(nb.Queue) != 0 ||
		nb.Kpis.TeamSize != 0 || nb.Kpis.TeamUtilisationPercent != nil || len(nb.Trend) != 6 || nb.Trend[5].SubmittedHours != "0.00" {
		t.Fatalf("another company, empty lists as []: %+v", nb)
	}
}

// IMP-131: the settings: provisional defaults until saved; all-branch managers save them with
// If-Match; audited; checked field by field; the dashboard uses them.
func TestProjectSettings(t *testing.T) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	s := admin(e)
	_, _, _, _ = pmFixture(t, e, s)
	pm := e.SignIn("pm@tenant-a.example")
	st := apitest.JSON[projectSettings](t, e.Do(http.MethodGet, "/api/v1/project-settings", pm, nil), 200)
	if !st.IsDefault || st.Version != `"0"` || st.WeeklyHours != 40 || st.LeaveDayHours != 8 || st.UnderUtilisationPercent != 60 || st.OverUtilisationPercent != 110 ||
		st.ApprovalWaitDays != 2 || st.Source != "Provisional default (IMP-131, owner directive 2026-12-13)" {
		t.Fatalf("the defaults: %+v", st)
	}
	body := map[string]any{"weeklyHours": 37.5, "leaveDayHours": 7.5, "underUtilisationPercent": 50, "overUtilisationPercent": 120, "approvalWaitDays": 3}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/project-settings", pm, body, "If-Match", `"0"`), 403, "a project-scope manager")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/project-settings", s, body), 428, "no If-Match")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/project-settings", s, body, "If-Match", `"1"`), 412, "a stale version")
	for pointer, bad := range map[string]map[string]any{
		"/weeklyHours":             {"weeklyHours": 37.3},
		"/leaveDayHours":           {"leaveDayHours": 0},
		"/underUtilisationPercent": {"underUtilisationPercent": 120},
		"/overUtilisationPercent":  {"overUtilisationPercent": 100},
		"/approvalWaitDays":        {"approvalWaitDays": 0},
	} {
		b := map[string]any{}
		for k, v := range body {
			b[k] = v
		}
		for k, v := range bad {
			b[k] = v
		}
		problemAt(t, apitest.Status(t, e.Do(http.MethodPut, "/api/v1/project-settings", s, b, "If-Match", `"0"`), 422, pointer), pointer)
	}
	saved := apitest.JSON[projectSettings](t, e.Do(http.MethodPut, "/api/v1/project-settings", s, body, "If-Match", `"0"`), 200)
	if saved.IsDefault || saved.Version != `"1"` || saved.WeeklyHours != 37.5 || saved.Source != "Company setting" {
		t.Fatalf("saved: %+v", saved)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'project.settings_updated'`); n != 1 {
		t.Fatalf("audited once: %d", n)
	}
	// The dashboard uses them: 37.5 h a week, a leave day of 7.5 h; Asha's 46 h are now 123%.
	d := dashboard(t, e, pm, "")
	got := ""
	for _, p := range d.People {
		got += p.AvailableHours + " " + intOr(p.UtilisationPercent) + "; "
	}
	if got != "37.50 123%; 37.50 27%; 30.00 -; " || d.Settings.IsDefault {
		t.Fatalf("the saved settings in use: %s", got)
	}
	// A wait of 3 days: Asha's 3-day-old week is no longer flagged.
	if f := flagLine(d.Flags); f != "missing_timesheet:Ravi Shankar;over_utilised:Asha A:123%;under_utilised:Divya Natarajan:27%;budget:POS Modernisation:83%;" {
		t.Fatalf("bands from the settings: %s", f)
	}
	// Another company still has the defaults.
	b := e.User(apitest.TenantB, "projects@tenant-b.example", "Projects B")
	e.Grant(b, "projects.master.view")
	if o := apitest.JSON[projectSettings](t, e.Do(http.MethodGet, "/api/v1/project-settings", e.SignIn("projects@tenant-b.example"), nil), 200); !o.IsDefault {
		t.Fatalf("another company: %+v", o)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/project-settings", e.SignIn("asha@tenant-a.example"), nil), 403, "no permission")
}

// Codex IMP-131 (High): racing first saves from the defaults (If-Match "0", no row yet): exactly
// one wins, the rest are stale (412), and only one change is audited.
func TestProjectSettingsRace(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	body := map[string]any{"weeklyHours": 40, "leaveDayHours": 8, "underUtilisationPercent": 60, "overUtilisationPercent": 110, "approvalWaitDays": 2}
	codes := make([]int, 8)
	var wg sync.WaitGroup
	for i := range codes {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes[i] = e.Do(http.MethodPut, "/api/v1/project-settings", s, body, "If-Match", `"0"`).Code
		}()
	}
	wg.Wait()
	won := 0
	for _, c := range codes {
		switch c {
		case 200:
			won++
		case 412:
		default:
			t.Fatalf("a racing save answered %d: %v", c, codes)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'project.settings_updated'`); won != 1 || n != 1 {
		t.Fatalf("racing saves from version 0: %d won (%v), %d audited", won, codes, n)
	}
}

func deref(s *string) string {
	if s == nil {
		return "-"
	}
	return *s
}

func intOr(n *int) string {
	if n == nil {
		return "-"
	}
	return strconv.Itoa(*n) + "%"
}
