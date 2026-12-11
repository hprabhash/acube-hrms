package leave

import "net/http"

// Each operation writes a refusal as a problem.
func (x problem) VisitGetLeaveSettingsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitUpdateLeaveSettingsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitListLeaveTypesResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitCreateLeaveTypeResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitUpdateLeaveTypeResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitListMyLeaveBalancesResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCountMyLeaveDaysResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListMyLeaveRequestsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitApplyForLeaveResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitCancelMyLeaveRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListLeaveRequestsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitGetLeaveRequestResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitListEmployeeLeaveBalancesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListLeaveAdjustmentsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitAdjustLeaveBalanceResponse(w http.ResponseWriter) error   { return x.Write(w) }
