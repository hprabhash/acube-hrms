package attendance

import "net/http"

func (x problem) VisitGetMyAttendanceTodayResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitPunchMyAttendanceResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitListMyAttendanceDaysResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListEmployeeAttendanceDaysResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListMyAttendanceCorrectionsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRequestAttendanceCorrectionResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCancelMyAttendanceCorrectionResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListAttendanceCorrectionsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetAttendanceCorrectionResponse(w http.ResponseWriter) error { return x.Write(w) }

func (x problem) VisitListShiftsResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitCreateShiftResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitUpdateShiftResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitSetBranchDefaultShiftResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListShiftAssignmentsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitAssignShiftResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitGetAttendanceSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitUpdateAttendanceSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitConfirmNightSafeguardsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetNightConsentResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitRecordNightConsentResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListAttendanceFlagsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitDecideAttendanceFlagResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitListMyCompOffResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitRequestCompOffResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitCancelMyCompOffResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitGetCompOffResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitListTeamAttendanceResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitExportAttendanceRegisterResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListAttendanceOvertimeResponse(w http.ResponseWriter) error { return x.Write(w) }

func (x problem) VisitListTeamOvertimeResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitApproveOvertimeResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitGetOvertimeEligibilityResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRecordOvertimeEligibilityResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

func (x problem) VisitListRostersResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitSetRosterResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitListGeofencesResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitListAttendanceDevicesResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRegisterAttendanceDeviceResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRetireAttendanceDeviceResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListDeviceUsersResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitMapDeviceUserResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitUnmapDeviceUserResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitSetGeofenceResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitEndRosterResponse(w http.ResponseWriter) error              { return x.Write(w) }
func (x problem) VisitExportMyAttendanceResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitUnlockAttendanceMonthResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitRelockAttendanceMonthResponse(w http.ResponseWriter) error  { return x.Write(w) }
