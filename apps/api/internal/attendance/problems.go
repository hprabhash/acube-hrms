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
