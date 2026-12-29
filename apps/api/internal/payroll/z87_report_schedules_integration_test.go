//go:build integration

package payroll_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// UX-D-032 (owner decision D-81 (2)): a payroll report's "Schedule email", weekly or monthly, to the
// person who sets it, with a sign-in link and never the figures. Only someone who reads the report for
// every branch sets one; each person sees and changes only their own; the worker tells the owner on
// the day. Fictional data.
func TestPayrollReportSchedules(t *testing.T) {
	e, _, _, fin, a, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example") // payroll.salary.manage
	type schedule struct {
		Report, Frequency string
		Weekday, MonthDay *int
		NextRunOn         string
		LastSentOn        *string
	}
	type list struct {
		Data       []schedule
		EmailReady bool
	}
	path := "/api/v1/payroll/report-schedules/"
	ist := time.FixedZone("IST", 5*3600+1800)
	today := time.Now().In(ist)
	monday := today.AddDate(0, 0, 1)
	for monday.Weekday() != time.Monday {
		monday = monday.AddDate(0, 0, 1)
	}

	got := apitest.JSON[schedule](t, e.Do(http.MethodPut, path+"register", fin, map[string]any{"frequency": "weekly", "weekday": 1}), 200)
	if got.Report != "register" || got.Frequency != "weekly" || got.Weekday == nil || *got.Weekday != 1 || got.MonthDay != nil || got.NextRunOn != monday.Format(time.DateOnly) {
		t.Fatalf("the next Monday after today (%s): %+v", monday.Format(time.DateOnly), got)
	}
	apitest.Status(t, e.Do(http.MethodPut, path+"structure", fin, map[string]any{"frequency": "monthly", "monthDay": 5}), 403, "the structure needs salary reading")
	apitest.Status(t, e.Do(http.MethodPut, path+"register", a, map[string]any{"frequency": "monthly", "monthDay": 5}), 403, "an employee")
	problem(t, e.Do(http.MethodPut, path+"ytd", fin, map[string]any{"frequency": "weekly"}), 422, "required")
	problem(t, e.Do(http.MethodPut, path+"ytd", fin, map[string]any{"frequency": "weekly", "weekday": 2, "monthDay": 3}), 422, "not_allowed")
	hrs := apitest.JSON[schedule](t, e.Do(http.MethodPut, path+"structure", hr, map[string]any{"frequency": "monthly", "monthDay": 5}), 200)
	if hrs.MonthDay == nil || *hrs.MonthDay != 5 || hrs.Weekday != nil {
		t.Fatalf("monthly: %+v", hrs)
	}
	// Changed, not doubled.
	apitest.Status(t, e.Do(http.MethodPut, path+"register", fin, map[string]any{"frequency": "monthly", "monthDay": 2}), 200, "changed")
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/payroll/report-schedules", fin, nil), 200); len(l.Data) != 1 || l.Data[0].Frequency != "monthly" {
		t.Fatalf("the caller's own, once: %+v", l)
	}
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/payroll/report-schedules", hr, nil), 200); len(l.Data) != 1 || l.Data[0].Report != "structure" {
		t.Fatalf("someone else's is not listed: %+v", l)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_report.schedule_set' AND tenant_id = $1`, apitest.TenantA); n != 3 {
		t.Fatalf("each setting audited: %d", n)
	}

	// The day comes: each owner is told once, with the link.
	e.Exec(`UPDATE payroll_report_schedules SET next_run_on = $1::date WHERE tenant_id = $2`, today.Format(time.DateOnly), apitest.TenantA)
	worker := e.D.Pool(t, testdb.Worker)
	if n, err := jobs.PayrollReportSchedules(t.Context(), worker, time.Now()); err != nil || n != 2 {
		t.Fatalf("two sent: %d %v", n, err)
	}
	if n, err := jobs.PayrollReportSchedules(t.Context(), worker, time.Now()); err != nil || n != 0 {
		t.Fatalf("once: %d %v", n, err)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'payroll.report_reminder' AND link_path = '/payroll/reports' AND tenant_id = $1`, apitest.TenantA); n != 2 {
		t.Fatalf("two notices: %d", n)
	}

	apitest.Status(t, e.Do(http.MethodDelete, path+"register", hr, nil), 404, "not hr's to stop")
	apitest.Status(t, e.Do(http.MethodDelete, path+"register", fin, nil), 204, "stopped")
	apitest.Status(t, e.Do(http.MethodDelete, path+"register", fin, nil), 404, "nothing to stop")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_report.schedule_removed' AND tenant_id = $1`, apitest.TenantA); n != 1 {
		t.Fatalf("the removal audited: %d", n)
	}
}
