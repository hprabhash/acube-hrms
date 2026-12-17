package reports_test

import (
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/reports"
)

// IMP-180: a saved period resolves on the company's today; quarters and financial years start
// in April; "this" periods end today.
func TestResolveSavedPeriods(t *testing.T) {
	day := func(s string) time.Time {
		d, err := time.Parse("2006-01-02", s)
		if err != nil {
			t.Fatal(err)
		}
		return d
	}
	for _, c := range []struct {
		today    string
		period   api.SavedReportPeriod
		from, to string
	}{
		{"2026-12-17", api.SavedReportPeriod("this_month"), "2026-12-01", "2026-12-17"},
		{"2026-12-17", api.SavedReportPeriod("last_month"), "2026-11-01", "2026-11-30"},
		{"2026-03-10", api.SavedReportPeriod("last_month"), "2026-02-01", "2026-02-28"},
		{"2026-12-17", api.SavedReportPeriod("this_quarter"), "2026-10-01", "2026-12-17"},
		{"2026-12-17", api.SavedReportPeriod("last_quarter"), "2026-07-01", "2026-09-30"},
		{"2027-02-02", api.SavedReportPeriod("last_quarter"), "2026-10-01", "2026-12-31"},
		{"2026-12-17", api.SavedReportPeriod("this_financial_year"), "2026-04-01", "2026-12-17"},
		{"2027-03-31", api.SavedReportPeriod("this_financial_year"), "2026-04-01", "2027-03-31"},
		{"2026-04-01", api.SavedReportPeriod("last_financial_year"), "2025-04-01", "2026-03-31"},
		{"2026-01-15", api.SavedReportPeriod("last_financial_year"), "2024-04-01", "2025-03-31"},
	} {
		from, to, err := reports.Resolve(c.period, nil, nil, day(c.today))
		if err != nil || from.Format("2006-01-02") != c.from || to.Format("2006-01-02") != c.to {
			t.Errorf("%s on %s: %s to %s (%v), want %s to %s", c.period, c.today, from.Format("2006-01-02"), to.Format("2006-01-02"), err, c.from, c.to)
		}
	}
	f, l := openapi_types.Date{Time: day("2026-01-01")}, openapi_types.Date{Time: day("2026-06-30")}
	if from, to, err := reports.Resolve(api.SavedReportPeriod("fixed_dates"), &f, &l, day("2026-12-17")); err != nil || !from.Equal(f.Time) || !to.Equal(l.Time) {
		t.Errorf("fixed: %v %v %v", from, to, err)
	}
	if _, _, err := reports.Resolve(api.SavedReportPeriod("fixed_dates"), &f, nil, day("2026-12-17")); err == nil {
		t.Error("fixed needs both days")
	}
}

// IMP-180: the export's CSV is the browser export's: quoted fields, formula-looking text defused,
// "Not recorded" for a missing group, a byte order mark and CRLF.
func TestSavedReportCSV(t *testing.T) {
	for in, want := range map[string]string{`Kaveri, "Retail"`: `"Kaveri, ""Retail"""`, "=HYPERLINK(1)": "'=HYPERLINK(1)", "-2": "'-2", "6.5": "6.5", "": "",
		// Leading blanks before a formula character (Codex, IMP-180).
		" =1+1": "' =1+1", "  @SUM(A1)": "'  @SUM(A1)", "\n=1": "\"'\n=1\"", " Chennai": " Chennai"} {
		if got := reports.CSVField(in); got != want {
			t.Errorf("CSVField(%q) = %q, want %q", in, got, want)
		}
	}
	run := api.SavedReportRun{Headcount: &api.HeadcountReport{Rows: []api.HeadcountRow{
		{Branch: &api.Ref{Name: "Chennai, HQ"}, Department: nil, Total: 4}}}}
	h, rows := reports.Table(run)
	if got := string(reports.CSV(h, rows)); got != "\ufeffBranch,Department,People\r\n\"Chennai, HQ\",Not recorded,4\r\n" {
		t.Errorf("headcount CSV: %q", got)
	}
	run = api.SavedReportRun{Movement: &api.MovementReport{Joiners: 2, Leavers: 1, Months: []api.MovementMonth{{Month: "2026-11", Joiners: 2, Leavers: 1}}}}
	h, rows = reports.Table(run)
	if got := string(reports.CSV(h, rows)); got != "\ufeffMonth,Joiners,Leavers\r\n2026-11,2,1\r\nTotal,2,1\r\n" {
		t.Errorf("movement CSV: %q", got)
	}
	run = api.SavedReportRun{Leave: &api.LeaveReport{Rows: []api.LeaveReportRow{{LeaveType: api.LeaveTypeRef{Name: "Casual leave"}, ApprovedDays: 6.5, ApprovedRequests: 4, PendingRequests: 1, People: 3}}}}
	h, rows = reports.Table(run)
	if got := string(reports.CSV(h, rows)); got != "\ufeffLeave type,Approved days,Approved requests,Waiting requests,People\r\nCasual leave,6.5,4,1,3\r\n" {
		t.Errorf("leave CSV: %q", got)
	}
	// Hours keep the shortest form of the API's value: 7.3, not 7.300000190734863.
	run = api.SavedReportRun{Timesheets: &api.TimesheetReport{Rows: []api.TimesheetReportRow{{Client: api.NamedRef{Name: "Kaveri Retail"}, Project: api.NamedRef{Name: "Store roll-out"}, ApprovedHours: 7.3, AwaitingHours: 0, People: 1}}}}
	h, rows = reports.Table(run)
	if got := string(reports.CSV(h, rows)); got != "\ufeffClient,Project,Approved hours,Waiting hours,People\r\nKaveri Retail,Store roll-out,7.3,0,1\r\n" {
		t.Errorf("timesheet CSV: %q", got)
	}
}
