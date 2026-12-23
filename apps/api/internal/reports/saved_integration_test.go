//go:build integration

package reports_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

const teamRole = "00000000-0000-7000-8000-00000000e1a1"

type savedReport struct {
	ID, Name, ReportKey, Period, Version string
	Mine                                 bool
	Branch                               *ref
	SharedWith                           []ref
	Owner                                struct{ ID, DisplayName string }
	Schedule                             *struct {
		Cadence    string
		DayOfMonth *int
		NextRunOn  string
		Recipients *[]struct{ ID, DisplayName string }
	}
}

type savedRun struct {
	From, To  string
	Headcount *headcount
	Leave     *struct {
		Rows []struct{ ApprovedDays float64 }
	}
	SavedReport savedReport
}

// savedSetup is setup's people and users, plus a team role (no codes of its own) held by the
// Coimbatore reporter and the reporter without the directory, so a share reaches them without
// giving them anything more.
func savedSetup(t *testing.T) (e *apitest.Env, hr, cbe, noDir, other apitest.Session) {
	e, hr, cbe, noDir, other = setup(t)
	e.Exec(`INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ($1, $2, 'report_team', 'Report team', false, false)`, teamRole, apitest.TenantA)
	e.Exec(`INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
		SELECT u.tenant_id, u.id, $1, true, u.id FROM users u WHERE lower(u.email) IN ('cbe@tenant-a.example', 'nodir@tenant-a.example')`, teamRole)
	return
}

func userID(t *testing.T, e *apitest.Env, email string) string {
	t.Helper()
	var id string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id FROM users WHERE email = $1`, email).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func save(t *testing.T, e *apitest.Env, s apitest.Session, body map[string]any) savedReport {
	t.Helper()
	return apitest.JSON[savedReport](t, e.Do(http.MethodPost, "/api/v1/reports/saved", s, body), 201)
}

// RPT-002, IMP-180: a saved report keeps its definition, not its figures. Shared with a role, it runs
// again under each viewer's own scope and codes, so sharing never widens what a viewer sees; only the
// owner changes or deletes it; another company sees nothing.
func TestSavedReportsRunUnderTheViewer(t *testing.T) {
	e, hr, cbe, noDir, other := savedSetup(t)
	r := save(t, e, hr, map[string]any{"name": "Headcount on 1 Dec", "reportKey": "headcount", "period": "fixed_dates",
		"from": "2026-12-01", "to": "2026-12-01", "sharedRoleIds": []string{teamRole}})
	if !r.Mine || r.Owner.DisplayName != "HR person" || len(r.SharedWith) != 1 || r.SharedWith[0].Name != "Report team" || r.Version != `"1"` {
		t.Fatalf("saved: %+v", r)
	}
	path := "/api/v1/reports/saved/" + r.ID

	// The owner runs it: everyone her grant covers.
	run := apitest.JSON[savedRun](t, e.Do(http.MethodGet, path+"/run", hr, nil), 200)
	if run.Headcount == nil || run.Headcount.Total != 3 || run.Headcount.On != "2026-12-01" || run.Leave != nil {
		t.Fatalf("owner's run: %+v", run)
	}
	// The Coimbatore reporter holds the shared role: the same saved report counts Coimbatore only.
	list := apitest.JSON[struct{ Data []savedReport }](t, e.Do(http.MethodGet, "/api/v1/reports/saved", cbe, nil), 200)
	if len(list.Data) != 1 || list.Data[0].Mine || list.Data[0].ID != r.ID {
		t.Fatalf("Coimbatore's list: %+v", list)
	}
	if run := apitest.JSON[savedRun](t, e.Do(http.MethodGet, path+"/run", cbe, nil), 200); run.Headcount.Total != 1 {
		t.Fatalf("a viewer's run must stay in their scope: %+v", run.Headcount)
	}
	// A saved branch the viewer does not cover gives them nothing, never more.
	hoReport := save(t, e, hr, map[string]any{"name": "Head office", "reportKey": "headcount", "period": "fixed_dates",
		"from": "2026-12-01", "to": "2026-12-01", "branchId": headOffice, "sharedRoleIds": []string{teamRole}})
	if run := apitest.JSON[savedRun](t, e.Do(http.MethodGet, "/api/v1/reports/saved/"+hoReport.ID+"/run", cbe, nil), 200); run.Headcount.Total != 0 {
		t.Fatalf("head office for a Coimbatore reporter: %+v", run.Headcount)
	}
	// The shared role without the directory: listed, but the report's codes are the viewer's own.
	problem(t, e, path+"/run", noDir, 403, "")
	// Nobody else opens it: no codes at all is 403; another company's user is 404.
	problem(t, e, "/api/v1/reports/saved", other, 403, "")
	e.Grant(e.User(apitest.TenantA, "rep2@tenant-a.example", "Second reporter"), "reports.view", "employees.directory.view")
	rep2 := e.SignIn("rep2@tenant-a.example")
	problem(t, e, path, rep2, 404, "")
	problem(t, e, path+"/run", rep2, 404, "")
	e.Grant(e.User(apitest.TenantB, "rep@tenant-b.example", "Tenant B reporter"), "reports.view", "employees.directory.view")
	b := e.SignIn("rep@tenant-b.example")
	problem(t, e, path, b, 404, "")
	problem(t, e, path+"/run", b, 404, "")
	if l := apitest.JSON[struct{ Data []savedReport }](t, e.Do(http.MethodGet, "/api/v1/reports/saved", b, nil), 200); len(l.Data) != 0 {
		t.Fatalf("another company lists none: %+v", l)
	}

	// Only the owner changes, schedules or deletes it.
	upd := map[string]any{"name": "Mine now", "period": "last_month", "sharedRoleIds": []string{}}
	apitest.Status(t, e.Do(http.MethodPut, path, cbe, upd, "If-Match", r.Version), 403, "a viewer changes nothing")
	apitest.Status(t, e.Do(http.MethodDelete, path, cbe, nil), 403, "a viewer deletes nothing")
	apitest.Status(t, e.Do(http.MethodPut, path+"/schedule", cbe, map[string]any{"cadence": "weekly", "weekday": 1, "sendTime": "09:00", "recipientIds": []string{r.Owner.ID}}), 403, "a viewer schedules nothing")
	apitest.Status(t, e.Do(http.MethodPut, path, b, upd, "If-Match", r.Version), 404, "another company")
	apitest.Status(t, e.Do(http.MethodPut, path, hr, upd, "If-Match", `"9"`), 412, "a stale version")
	apitest.Status(t, e.Do(http.MethodPut, path, hr, upd), 428, "no version")
	u := apitest.JSON[savedReport](t, e.Do(http.MethodPut, path, hr, upd, "If-Match", r.Version), 200)
	if u.Name != "Mine now" || u.Period != "last_month" || len(u.SharedWith) != 0 || u.ReportKey != "headcount" || u.Version != `"2"` {
		t.Fatalf("changed: %+v", u)
	}
	// Unshared, the viewer no longer opens it.
	problem(t, e, path+"/run", cbe, 404, "")
	apitest.Status(t, e.Do(http.MethodDelete, path, hr, nil), 204, "the owner deletes it")
	problem(t, e, path, hr, 404, "")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('report.saved_created', 'report.saved_updated', 'report.saved_deleted') AND entity_id = $1`, r.ID); n != 3 {
		t.Fatalf("audited %d changes, want 3", n)
	}
}

// IMP-180: the checks on what is saved, and that the owner must be able to run the report.
func TestSavedReportChecks(t *testing.T) {
	e, hr, _, noDir, _ := savedSetup(t)
	save(t, e, hr, map[string]any{"name": "Leave this year", "reportKey": "leave", "period": "this_financial_year"})
	for _, c := range []struct {
		body       map[string]any
		want       int
		code, what string
	}{
		{map[string]any{"name": "LEAVE THIS YEAR", "reportKey": "movement", "period": "this_month"}, 409, "name_taken", "a name is unique per owner whatever the case"},
		{map[string]any{"name": "  ", "reportKey": "movement", "period": "this_month"}, 422, "/name", "a name is needed"},
		{map[string]any{"name": "Long", "reportKey": "movement", "period": "fixed_dates", "from": "2025-01-01", "to": "2026-01-02"}, 422, "too_long", "at most 366 days"},
		{map[string]any{"name": "Half", "reportKey": "movement", "period": "fixed_dates", "from": "2025-01-01"}, 422, "/from", "fixed needs both days"},
		{map[string]any{"name": "B branch", "reportKey": "movement", "period": "this_month", "branchId": "00000000-0000-7000-8000-0000000000b2"}, 422, "/branchId", "a branch of the company"},
		{map[string]any{"name": "B role", "reportKey": "movement", "period": "this_month", "sharedRoleIds": []string{"00000000-0000-7000-8000-0000000000b9"}}, 422, "/sharedRoleIds", "roles of the company"},
	} {
		body := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/reports/saved", hr, c.body), c.want, c.what)
		if !strings.Contains(body, c.code) {
			t.Fatalf("%s: want %s in %s", c.what, c.code, body)
		}
	}
	// Someone who cannot run a report cannot save it.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/reports/saved", noDir, map[string]any{"name": "Mine", "reportKey": "headcount", "period": "this_month"}), 403, "without the directory")
	e.Grant(e.User(apitest.TenantA, "dir180@tenant-a.example", "Directory only"), "reports.view", "employees.directory.view")
	d := e.SignIn("dir180@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/reports/saved", d, map[string]any{"name": "Mine", "reportKey": "leave", "period": "this_month"}), 403, "without leave.view")
	save(t, e, d, map[string]any{"name": "Leave this year", "reportKey": "headcount", "period": "this_month"}) // another owner may use the same name
}

// IMP-180, Z-09b (D-08): an export is the saved report run under the viewer, as CSV, and every
// export is audited with the report, period and row count, never the figures. It needs
// reports.export besides reports.view, and makes a private export file of the viewer's: only they
// download it, through a short link, and the export limits hold (one running export a company,
// daily starts, the row limit).
func TestSavedReportExport(t *testing.T) {
	e, hr, cbe, _, _ := savedSetup(t)
	r := save(t, e, hr, map[string]any{"name": "Headcount", "reportKey": "headcount", "period": "fixed_dates", "from": "2026-12-01", "to": "2026-12-01",
		"sharedRoleIds": []string{teamRole}})
	path := "/api/v1/reports/saved/" + r.ID + "/export"
	apitest.Status(t, e.Do(http.MethodPost, path, cbe, nil), 403, "reports.view alone does not export")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'report.saved_exported'`); n != 0 {
		t.Fatalf("a refused export was audited %d times", n)
	}
	e.GrantIn(userID(t, e, "cbe@tenant-a.example"), []string{coimbatore}, "reports.export")
	type export struct {
		ExportID, FileID, FileName, ExpiresAt string
		Rows                                  int
	}
	x := apitest.JSON[export](t, e.Do(http.MethodPost, path, cbe, nil), 200)
	if x.FileName != "headcount-2026-12-01.csv" || x.Rows != 1 || x.ExportID == "" || x.FileID == "" {
		t.Fatalf("export: %+v", x)
	}
	if exp, err := time.Parse(time.RFC3339, x.ExpiresAt); err != nil || exp.Before(time.Now().Add(23*time.Hour)) {
		t.Fatalf("expires %q (%v)", x.ExpiresAt, err)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+x.FileID+"/download-link", hr, nil), 404, "another person cannot download it")
	type link struct{ URL string }
	l := apitest.JSON[link](t, e.Do(http.MethodGet, "/api/v1/files/"+x.FileID+"/download-link", cbe, nil), 200)
	body := e.Raw(http.MethodGet, l.URL, nil)
	if text := body.Body.String(); body.Code != 200 || text != "\ufeffBranch,Department,People\r\nCoimbatore,Sales,1\r\n" {
		t.Fatalf("download %d: %q", body.Code, text)
	}
	var details string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT details::text FROM audit_events WHERE action = 'report.saved_exported' AND entity_id = $1`, r.ID).Scan(&details); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(details, `"rows": "1"`) || !strings.Contains(details, `"reportKey": "headcount"`) || !strings.Contains(details, x.ExportID) || strings.Contains(details, "Coimbatore") {
		t.Fatalf("audit details: %s", details)
	}

	// The limits: another export of the company running holds it; the row limit (1; HR sees more
	// than one row) refuses it and
	// leaves no file; the daily starts end it.
	e.Grant(userID(t, e, "hr@tenant-a.example"), "reports.export")
	e.Exec(`INSERT INTO export_jobs (tenant_id, kind, requested_by, params) SELECT tenant_id, 'audit_export', id, '{}' FROM users WHERE email = 'hr@tenant-a.example'`)
	if p := apitest.JSON[struct{ Code string }](t, e.Do(http.MethodPost, path, hr, nil), 409); p.Code != "export_running" {
		t.Fatalf("while running: %+v", p)
	}
	e.Exec(`DELETE FROM export_jobs WHERE status = 'queued'`)
	e.Exec(`UPDATE app.security_parameters SET value = 1 WHERE key = 'export_max_rows'`)
	if p := apitest.JSON[struct {
		Code   string
		Errors []struct{ Code string }
	}](t, e.Do(http.MethodPost, path, hr, nil), 422); p.Code != "validation_failed" || len(p.Errors) != 1 || p.Errors[0].Code != "too_many_rows" {
		t.Fatalf("over the row limit: %+v", p)
	}
	if n := e.Count(`SELECT count(*) FROM files WHERE purpose = 'export'`); n != 1 {
		t.Fatalf("%d export files", n)
	}
	e.Exec(`UPDATE app.security_parameters SET value = 100000 WHERE key = 'export_max_rows'`)
	e.Exec(`UPDATE app.security_parameters SET value = 1 WHERE key = 'export_daily_starts'`)
	apitest.Status(t, e.Do(http.MethodPost, path, hr, nil), 200, "the owner exports too")
	if p := apitest.JSON[struct{ Code string }](t, e.Do(http.MethodPost, path, hr, nil), 409); p.Code != "export_limit" {
		t.Fatalf("over the daily starts: %+v", p)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'report.saved_exported' AND entity_id = $1`, r.ID); n != 2 {
		t.Fatalf("%d exports audited, want 2", n)
	}
}

// Z-09b3a (D-08): a live report's table is exported by the API like a saved report's: its own
// permission, a private file through the link, the export limits, audited without the figures.
func TestReportExport(t *testing.T) {
	e, hr, cbe, _, _ := savedSetup(t)
	path := "/api/v1/reports/exports"
	headcount := map[string]any{"report": "headcount", "to": "2026-12-01"}
	apitest.Status(t, e.Do(http.MethodPost, path, cbe, headcount), 403, "reports.view alone does not export")
	e.GrantIn(userID(t, e, "cbe@tenant-a.example"), []string{coimbatore}, "reports.export")
	type export struct {
		ExportID, FileID, FileName, ExpiresAt string
		Rows                                  int
	}
	x := apitest.JSON[export](t, e.Do(http.MethodPost, path, cbe, headcount), 200)
	if x.FileName != "headcount-2026-12-01.csv" || x.Rows != 1 || x.ExportID == "" || x.FileID == "" {
		t.Fatalf("export: %+v", x)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+x.FileID+"/download-link", hr, nil), 404, "another person cannot download it")
	if text := string(e.Download(cbe, x.FileID)); text != "\ufeffBranch,Department,People\r\nCoimbatore,Sales,1\r\n" {
		t.Fatalf("download: %q", text)
	}
	var details string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT details::text FROM audit_events WHERE action = 'report.exported'`).Scan(&details); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(details, `"rows": "1"`) || !strings.Contains(details, `"reportKey": "headcount"`) || !strings.Contains(details, x.ExportID) || strings.Contains(details, "Coimbatore") {
		t.Fatalf("audit details: %s", details)
	}

	// A period report needs its first day and at most 366 days; the module's codes still apply.
	e.Grant(userID(t, e, "hr@tenant-a.example"), "reports.export")
	if p := apitest.JSON[struct {
		Errors []struct{ Pointer, Code string }
	}](t, e.Do(http.MethodPost, path, hr, map[string]any{"report": "movement", "to": "2026-12-31"}), 422); len(p.Errors) != 1 || p.Errors[0].Pointer != "/from" {
		t.Fatalf("no first day: %+v", p)
	}
	if p := apitest.JSON[struct {
		Errors []struct{ Code string }
	}](t, e.Do(http.MethodPost, path, hr, map[string]any{"report": "movement", "from": "2025-01-01", "to": "2026-12-31"}), 422); len(p.Errors) != 1 || p.Errors[0].Code != "too_long" {
		t.Fatalf("too long: %+v", p)
	}
	m := apitest.JSON[export](t, e.Do(http.MethodPost, path, hr, map[string]any{"report": "movement", "from": "2026-01-01", "to": "2026-12-31"}), 200)
	if m.FileName != "joiners-leavers-2026-01-01-to-2026-12-31.csv" || !strings.HasPrefix(string(e.Download(hr, m.FileID)), "\ufeffMonth,Joiners,Leavers\r\n") {
		t.Fatalf("movement: %+v", m)
	}
	if n := e.Count(`SELECT count(*) FROM export_jobs WHERE kind = 'report'`); n != 2 {
		t.Fatalf("%d report exports, want 2", n)
	}

	// The limits, as for every export: the daily starts are each person's (cbe has made one).
	e.Exec(`UPDATE app.security_parameters SET value = 1 WHERE key = 'export_daily_starts'`)
	if p := apitest.JSON[struct{ Code string }](t, e.Do(http.MethodPost, path, cbe, headcount), 409); p.Code != "export_limit" {
		t.Fatalf("over the daily starts: %+v", p)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'report.exported'`); n != 2 {
		t.Fatalf("%d exports audited, want 2", n)
	}
}

// IMP-180: a schedule goes to people who can open the report; it waits until the company sends
// email, then tells each recipient once with a link, never the figures.
func TestSavedReportSchedule(t *testing.T) {
	e, hr, cbe, _, _ := savedSetup(t)
	r := save(t, e, hr, map[string]any{"name": "Monthly headcount", "reportKey": "headcount", "period": "last_month", "sharedRoleIds": []string{teamRole}})
	path := "/api/v1/reports/saved/" + r.ID
	people := apitest.JSON[struct {
		Data []struct{ ID, DisplayName string }
	}](t, e.Do(http.MethodGet, path+"/audience", hr, nil), 200)
	names := []string{}
	ids := map[string]string{}
	for _, p := range people.Data {
		names = append(names, p.DisplayName)
		ids[p.DisplayName] = p.ID
	}
	// The reporter without the directory holds the team role and reports.view: they can open the
	// saved report, though running it needs the directory.
	if strings.Join(names, ",") != "CBE reporter,HR person,No directory" {
		t.Fatalf("audience: %v", names)
	}
	apitest.Status(t, e.Do(http.MethodGet, path+"/audience", cbe, nil), 403, "the owner's list only")
	var outsider string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT id::text FROM users WHERE lower(email) = 'other@tenant-a.example'`).Scan(&outsider); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		body       map[string]any
		code, what string
	}{
		{map[string]any{"cadence": "weekly", "sendTime": "09:00", "recipientIds": []string{ids["HR person"]}}, "/weekday", "weekly needs a weekday"},
		// D-42 (2026-12-23): days 29 to 31 are accepted now, so 32 is the refused day (was 29).
		{map[string]any{"cadence": "monthly", "dayOfMonth": 32, "sendTime": "09:00", "recipientIds": []string{ids["HR person"]}}, "dayOfMonth", "days 1 to 31"},
		{map[string]any{"cadence": "monthly", "dayOfMonth": 1, "sendTime": "09:00", "recipientIds": []string{outsider}}, "/recipientIds", "someone who cannot open it"},
	} {
		if body := apitest.Status(t, e.Do(http.MethodPut, path+"/schedule", hr, c.body), 422, c.what); !strings.Contains(body, c.code) {
			t.Fatalf("%s: %s", c.what, body)
		}
	}
	s := apitest.JSON[savedReport](t, e.Do(http.MethodPut, path+"/schedule", hr, map[string]any{"cadence": "monthly", "dayOfMonth": 1, "sendTime": "08:30",
		"recipientIds": []string{ids["HR person"], ids["CBE reporter"]}}), 200)
	if s.Schedule == nil || s.Schedule.Cadence != "monthly" || *s.Schedule.DayOfMonth != 1 || !strings.HasSuffix(s.Schedule.NextRunOn, "-01") ||
		s.Schedule.Recipients == nil || len(*s.Schedule.Recipients) != 2 {
		t.Fatalf("scheduled: %+v", s.Schedule)
	}
	// The schedule is part of the saved report, so changing it gives a new version (Codex, IMP-180).
	if s.Version == r.Version {
		t.Fatalf("setting a schedule kept version %s", s.Version)
	}
	// A viewer sees the schedule but not who receives it.
	v := apitest.JSON[savedReport](t, e.Do(http.MethodGet, path, cbe, nil), 200)
	if v.Schedule == nil || v.Schedule.Recipients != nil {
		t.Fatalf("viewer's schedule: %+v", v.Schedule)
	}
	list := apitest.JSON[struct{ EmailReady bool }](t, e.Do(http.MethodGet, "/api/v1/reports/saved", hr, nil), 200)
	if list.EmailReady {
		t.Fatal("the company does not send email yet")
	}

	pool := e.D.Pool(t, testdb.Worker)
	e.Exec(`UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE saved_report_id = $1`, r.ID)
	if sent, notified, waiting, err := jobs.ReportSchedules(t.Context(), pool, time.Now()); err != nil || sent != 0 || notified != 0 || waiting != 1 {
		t.Fatalf("no email: %d %d %d %v", sent, notified, waiting, err)
	}
	e.WantNotified("report.scheduled", "")
	e.MailerKey()
	e.Exec(`UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = $1`, apitest.TenantA)
	if sent, notified, _, err := jobs.ReportSchedules(t.Context(), pool, time.Now()); err != nil || sent != 1 || notified != 2 {
		t.Fatalf("sent: %d %d %v", sent, notified, err)
	}
	e.WantNotified("report.scheduled", "cbe@tenant-a.example,hr@tenant-a.example")
	if sentV := apitest.JSON[savedReport](t, e.Do(http.MethodGet, path, hr, nil), 200); sentV.Version == s.Version {
		t.Fatalf("a send moved the next day but kept version %s", sentV.Version)
	}
	// Z-40e1 (owner decision D-30 (1), 2026-12-20) changed this rule: the notice names the report and
	// its period and links to the saved report (until then /reports/saved and a fixed title). Still
	// never the figures.
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'report.scheduled' AND link_path = '/reports/saved/' || $1
		AND title ~ '^Monthly headcount, on [0-9]{1,2} [A-Z][a-z]{2} [0-9]{4}$'`, r.ID); n != 2 {
		t.Fatalf("%d notices name the report and its day and link to it, want 2", n)
	}
	if n := e.Count(`SELECT count(*) FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
		WHERE n.notification_type = 'report.scheduled' AND d.status = 'queued'`); n != 2 {
		t.Fatalf("%d emails queued, want 2", n)
	}
	if sent, _, _, err := jobs.ReportSchedules(t.Context(), pool, time.Now()); err != nil || sent != 0 {
		t.Fatalf("again: %d %v", sent, err)
	}
	// Unsharing drops the viewer from the recipients.
	cur := apitest.JSON[savedReport](t, e.Do(http.MethodGet, path, hr, nil), 200)
	u := apitest.JSON[savedReport](t, e.Do(http.MethodPut, path, hr, map[string]any{"name": cur.Name, "period": cur.Period, "sharedRoleIds": []string{}}, "If-Match", cur.Version), 200)
	if u.Schedule == nil || u.Schedule.Recipients == nil || len(*u.Schedule.Recipients) != 1 || (*u.Schedule.Recipients)[0].DisplayName != "HR person" {
		t.Fatalf("after unsharing: %+v", u.Schedule)
	}
	apitest.Status(t, e.Do(http.MethodDelete, path+"/schedule", hr, nil), 204, "stopped")
	apitest.Status(t, e.Do(http.MethodDelete, path+"/schedule", hr, nil), 404, "already stopped")
	if after := apitest.JSON[savedReport](t, e.Do(http.MethodGet, path, hr, nil), 200); after.Version == u.Version || after.Schedule != nil {
		t.Fatalf("after stopping: version %s (was %s), schedule %+v", after.Version, u.Version, after.Schedule)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('report.schedule_set', 'report.schedule_sent', 'report.schedule_removed') AND entity_id = $1`, r.ID); n != 3 {
		t.Fatalf("audited %d schedule events, want 3", n)
	}
	// Z-92a (D-42): the last day of the month, and of the quarter.
	last := func(cadence string) string {
		x := apitest.JSON[savedReport](t, e.Do(http.MethodPut, path+"/schedule", hr, map[string]any{"cadence": cadence, "dayOfMonth": 31, "sendTime": "09:00",
			"recipientIds": []string{ids["HR person"]}}), 200)
		if x.Schedule == nil || *x.Schedule.DayOfMonth != 31 {
			t.Fatalf("%s on day 31: %+v", cadence, x.Schedule)
		}
		return x.Schedule.NextRunOn
	}
	for cadence, ends := range map[string][]string{"monthly": {"01-31", "02-28", "02-29", "03-31", "04-30", "05-31", "06-30", "07-31", "08-31", "09-30", "10-31", "11-30", "12-31"}, "quarterly": {"03-31", "06-30", "09-30", "12-31"}} {
		next := last(cadence)
		if !slices.ContainsFunc(ends, func(s string) bool { return strings.HasSuffix(next, s) }) {
			t.Fatalf("%s on day 31 runs %s, not a last day", cadence, next)
		}
	}
}
