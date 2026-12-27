package assets

import "net/http"

func (x problem) VisitListAssetsResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitGetAssetResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitCreateAssetResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitReplaceAssetResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitAssignAssetResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitReturnAssetResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitListMyAssetsResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitAcknowledgeMyAssetResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitListMyAssetRequestsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCreateAssetRequestResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitCancelMyAssetRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListAssetRequestsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitAdvanceAssetRequestResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitAdvanceAssetRequestsInBulkResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitHandOverAssetLoanerResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitTransferAssetResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitListTeamAssetsResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitListEmployeeAssetsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListLicencesResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitGetLicenceResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitCreateLicenceResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitReplaceLicenceResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitAssignLicenceSeatResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitReleaseLicenceSeatResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListMyLicencesResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitRecordAssetMaintenanceResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListAssetDueDatesResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitImportAssetsResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitGetAssetSummaryResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitExportAssetRequestsResponse(w http.ResponseWriter) error    { return x.Write(w) }
