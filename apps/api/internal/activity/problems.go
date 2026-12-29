package activity

import "net/http"

// Each operation writes a refusal as a problem.
func (x problem) VisitListAuditEventsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetAuditSummaryResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListMyNotificationsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitCountMyUnreadNotificationsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitMarkMyNotificationReadResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetMyNotificationPreferencesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitUpdateMyNotificationPreferencesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitMarkAllMyNotificationsReadResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetNotificationSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitUpdateNotificationSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListIntegrationsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitSendNotificationTemplateTestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListPolicySettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListPolicySettingVersionsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitLockPolicySettingResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitUnlockPolicySettingResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitStartAuditExportResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitGetOperationResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitListPolicySettingScheduledChangesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCancelPolicySettingScheduledChangeResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
