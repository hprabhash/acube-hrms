package payroll

import "net/http"

func (x problem) VisitGetPayrollSettingsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitReplacePayrollSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitImportSalariesResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitImportYearToDateResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitListSalaryComponentsResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCreateSalaryComponentResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitReplaceSalaryComponentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListSalaryStructuresResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCreateSalaryStructureResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCreateSalaryStructureFromTemplateResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetSalaryStructureResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitReplaceSalaryStructureResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitPreviewSalaryResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitGetCtcReviewResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitConfirmCtcReviewResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitListEmployeeSalariesResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitCreateEmployeeSalaryResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitListMySalaryResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitListPayrollRunsResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitCreatePayrollRunResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitGetPayrollRunResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitListPayrollRunLinesResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetPayrollRunLineResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitExportPayrollBankAdviceResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitExportPayrollReportResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetPayrollRegisterResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitGetPayrollDepartmentCostResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetPayrollSalaryStructureResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetPayrollYearToDateResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetPayrollGratuityLiabilityResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetPayrollTaxDeclarationsReportResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListPayrollYearToDateEmployeesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetPayrollRunVarianceResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetPayrollRunInputsResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitAddPayrollRunVariableResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRemovePayrollRunVariableResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSetPayrollRunLossOfPayResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitClearPayrollRunLossOfPayResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitHoldPayrollRunSalaryResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitReleasePayrollRunSalaryResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitReleaseHeldPayrollSalaryResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitComputePayrollRunResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitApprovePayrollRunResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitDisbursePayrollRunResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListMyPayslipsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetMyPayslipResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitGetMyPayslipPdfResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitEmailMyPayslipLinkResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListMyPayrollReportSchedulesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSetPayrollReportScheduleResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRemovePayrollReportScheduleResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListPayrollEmployeesResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetMyTaxCertificatesResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListPayrollTaxCertificatesResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitIssuePayrollTaxCertificateResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// IMP-098: unlocking an approved run.
func (x problem) VisitRequestPayrollRunUnlockResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitApprovePayrollRunUnlockResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitDeclinePayrollRunUnlockResponse(w http.ResponseWriter) error { return x.Write(w) }

// IMP-105: tax declarations.
func (x problem) VisitGetMyTaxDeclarationResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitSaveMyTaxDeclarationResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitSubmitMyTaxDeclarationResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetMyTaxEstimateResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitListTaxDeclarationsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetTaxDeclarationResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitChangeTaxDeclarationResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitSetTaxDeclarationWindowResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetMyLoansResponse(w http.ResponseWriter) error              { return x.Write(w) }
func (x problem) VisitQuoteMyLoanResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitRequestMyLoanResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitCancelMyLoanResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitListPayrollLoansResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitApprovePayrollLoanResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitRejectPayrollLoanResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitSettlePayrollLoanResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitSetLoanPerquisiteTermsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetMyGratuityResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitEstimateMyGratuityResponse(w http.ResponseWriter) error      { return x.Write(w) }

// Tax proofs (IMP-137).
func (x problem) VisitListMyTaxProofsResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitSubmitMyTaxProofResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitListTaxProofsResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitGetTaxProofResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitVerifyTaxProofResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitAskTaxProofInfoResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitRejectTaxProofResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitUndoTaxProofDecisionResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitSendTaxProofRemindersResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitPushTaxProofsToPayrollResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListGradeBandsResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitSetGradeBandResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitClearGradeBandResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitExportTaxDeclarationsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitExportLoanRecoveryScheduleResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// UX-D-021: voluntary PF.
func (x problem) VisitGetMyVpfResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitRequestMyVpfResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitCancelMyVpfResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitListPayrollVpfResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitApprovePayrollVpfResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRejectPayrollVpfResponse(w http.ResponseWriter) error  { return x.Write(w) }
