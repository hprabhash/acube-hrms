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
