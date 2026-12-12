package payroll

import "net/http"

func (x problem) VisitGetPayrollSettingsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitReplacePayrollSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListSalaryComponentsResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCreateSalaryComponentResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitReplaceSalaryComponentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListSalaryStructuresResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCreateSalaryStructureResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetSalaryStructureResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitReplaceSalaryStructureResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitPreviewSalaryResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitListEmployeeSalariesResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCreateEmployeeSalaryResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitListMySalaryResponse(w http.ResponseWriter) error           { return x.Write(w) }
