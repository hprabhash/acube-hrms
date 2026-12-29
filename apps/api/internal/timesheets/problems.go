package timesheets

import "net/http"

func (x problem) VisitGetMyTimesheetWeekResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitGetTimesheetWeekResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListMyTimesheetWeeksResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListTimesheetWeeksResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitGetTimesheetReviewSummaryResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListMyTimesheetProjectsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetMyProjectHoursResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitAddTimesheetEntryResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitReplaceTimesheetEntryResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitDeleteTimesheetEntryResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitCopyPreviousTimesheetWeekResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSubmitTimesheetWeekResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitWithdrawTimesheetWeekResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitQueryTimesheetEntryResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitListProjectTimesheetEntriesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitExportTimesheetHoursResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitExportMyProjectHoursResponse(w http.ResponseWriter) error { return x.Write(w) }
