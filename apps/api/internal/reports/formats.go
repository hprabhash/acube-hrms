package reports

import (
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/xlsxfile"
)

// Z-40d1 (owner decision D-24 (7)): a report's table as CSV (D-08), an Excel workbook or an A4 PDF,
// one file of the format asked, with the name and content type that go with it.

// reportTitles are the reports' names as the Reports page shows them, for a workbook's sheet and a
// PDF's heading.
var reportTitles = map[api.SavedReportKey]string{
	api.SavedReportKeyHeadcount: "Headcount", api.SavedReportKeyMovement: "Joiners and leavers",
	api.SavedReportKeyLeave: "Leave by type", api.SavedReportKeyAttendance: "Attendance",
	api.SavedReportKeyTimesheets: "Timesheet hours", api.SavedReportKeyBillableExpenses: "Billable expenses",
	api.SavedReportKeyProjectIncome: "Project income", api.SavedReportKeyUtilisation: "Timesheet utilisation",
	api.SavedReportKeyAssets: "Assets", api.SavedReportKeyHelpdesk: "Help desk",
	api.SavedReportKeyClaimsAdvances: "Claims and advances", api.SavedReportKeyAccessReview: "Access review",
}

// periodText is the report's period in words: a day for headcount and the access review, else the range.
func periodText(r api.SavedReportRun) string {
	day := func(t time.Time) string { return t.Format("2 Jan 2006") }
	switch {
	case r.AccessReview != nil:
		return "As of " + day(r.AccessReview.AsOf.Time)
	case r.Headcount != nil:
		return "On " + day(r.To.Time)
	}
	return day(r.From.Time) + " to " + day(r.To.Time)
}

// fileOf renders the table in format ("csv" when empty): the file's name (name's ".csv" swapped for
// the format's extension), content type and bytes. title heads the sheet and the PDF.
func fileOf(format, name, title, period string, header []string, rows [][]string, now time.Time) (string, string, []byte) {
	base := strings.TrimSuffix(name, ".csv")
	switch format {
	case "xlsx":
		return base + ".xlsx", xlsxfile.ContentType, xlsxfile.Bytes(title, header, rows)
	case "pdf":
		return base + ".pdf", "application/pdf", reportPDF(title, period, header, rows, now)
	}
	return name, "text/csv", CSV(header, rows)
}

// formatOf is the format asked, csv when none.
func formatOf(f *api.ReportFileFormat) string {
	if f == nil {
		return "csv"
	}
	return string(*f)
}
