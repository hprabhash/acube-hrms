package leave

import "net/http"

// Each operation writes a refusal as a problem.
func (x problem) VisitGetLeaveSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateLeaveSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitImportOpeningLeaveBalancesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListLeaveTypesResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitCreateLeaveTypeResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitUpdateLeaveTypeResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitListMyLeaveBalancesResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCountMyLeaveDaysResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListMyLeaveRequestsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitApplyForLeaveResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitCancelMyLeaveRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitAttachLeaveDocumentResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitListLeaveRequestsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitGetLeaveRequestResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitListEmployeeLeaveBalancesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListLeaveAdjustmentsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitAdjustLeaveBalanceResponse(w http.ResponseWriter) error   { return x.Write(w) }

// IMP-154: the leave policy, the year's close and work from home.
func (x problem) VisitGetLeavePolicyResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitUpdateLeavePolicyResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListLeaveYearClosingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitCloseLeaveYearResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitListMyWorkFromHomeResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitGetMaternityBenefitsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitRequestWorkFromHomeResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCancelMyWorkFromHomeResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetWorkFromHomeResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitListWorkFromHomeResponse(w http.ResponseWriter) error      { return x.Write(w) }

// Z-92c (D-43): leave encashment on request.
func (x problem) VisitListMyLeaveEncashmentsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitRequestLeaveEncashmentResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCancelMyLeaveEncashmentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListLeaveEncashmentsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitDecideLeaveEncashmentResponse(w http.ResponseWriter) error   { return x.Write(w) }
