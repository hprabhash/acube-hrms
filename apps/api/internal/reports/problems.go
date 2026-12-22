package reports

import "net/http"

func (x problem) VisitGetHeadcountReportResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetMovementReportResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitGetLeaveReportResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitGetAttendanceReportResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetTimesheetReportResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetBillableExpenseReportResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetUtilisationReportResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitGetAssetReportResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitGetHelpdeskReportResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitGetClaimsAdvancesReportResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetAccessReviewReportResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitGetTeamLeaveReportResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitGetTeamAttendanceReportResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetTeamTimesheetReportResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetProjectUtilisationReportResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetReportPeopleResponse(w http.ResponseWriter) error { return x.Write(w) }
