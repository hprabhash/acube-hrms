package projects

import "net/http"

// Each operation writes a refusal as a problem.
func (x problem) VisitListClientsResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitCreateClientResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitUpdateClientResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitListProjectsResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitCreateProjectResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitGetProjectResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitUpdateProjectResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitListProjectAssignmentsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitCreateAssignmentResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitUpdateAssignmentResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitListMyAssignmentsResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitListProjectRatesOnResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListAssignmentRatesResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitSetAssignmentRateResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitListAssignmentsWithoutRateResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetProjectIncomeResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetIncomeResponse(w http.ResponseWriter) error        { return x.Write(w) }

func (p problem) VisitListAssignmentsResponse(w http.ResponseWriter) error       { return p.Write(w) }
func (p problem) VisitGetProjectHoursResponse(w http.ResponseWriter) error       { return p.Write(w) }
func (p problem) VisitGetPmDashboardResponse(w http.ResponseWriter) error        { return p.Write(w) }
func (p problem) VisitGetProjectSettingsResponse(w http.ResponseWriter) error    { return p.Write(w) }
func (p problem) VisitUpdateProjectSettingsResponse(w http.ResponseWriter) error { return p.Write(w) }
func (p problem) VisitGetResourcePlannerResponse(w http.ResponseWriter) error    { return p.Write(w) }
func (p problem) VisitGetPlannerSettingsResponse(w http.ResponseWriter) error    { return p.Write(w) }
func (p problem) VisitUpdatePlannerSettingsResponse(w http.ResponseWriter) error { return p.Write(w) }

// D-61 (d): staffing requests.
func (p problem) VisitListMyStaffingRequestsResponse(w http.ResponseWriter) error { return p.Write(w) }
func (p problem) VisitCreateStaffingRequestResponse(w http.ResponseWriter) error  { return p.Write(w) }
func (p problem) VisitListStaffingRequestsResponse(w http.ResponseWriter) error   { return p.Write(w) }
func (p problem) VisitDecideStaffingRequestResponse(w http.ResponseWriter) error  { return p.Write(w) }
