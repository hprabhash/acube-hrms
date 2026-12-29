// Problem responses for the access operations; keep in step with access.go.

package access

import "net/http"

func (x problem) VisitListPermissionsResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitListRolesResponse(w http.ResponseWriter) error               { return x.Write(w) }
func (x problem) VisitListUsersResponse(w http.ResponseWriter) error               { return x.Write(w) }
func (x problem) VisitGetUserResponse(w http.ResponseWriter) error                 { return x.Write(w) }
func (x problem) VisitDisableUserResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitEnableUserResponse(w http.ResponseWriter) error              { return x.Write(w) }
func (x problem) VisitRevokeUserSessionsResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitListUserRolesResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitListRoleHoldersResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitGrantUserRoleResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitRevokeUserRoleResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitListRoleGrantRequestsResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitListLiveSessionsResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitApproveRoleGrantRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRejectRoleGrantRequestResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCancelRoleGrantRequestResponse(w http.ResponseWriter) error  { return x.Write(w) }

// Account-action requests (IMP-217).
func (x problem) VisitListAccountActionRequestsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitApproveAccountActionRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRejectAccountActionRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCancelAccountActionRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// Role editing and role-change requests (IMP-218).
func (x problem) VisitChangeRolePermissionsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCreateRoleResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitUpdateRoleResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitRetireRoleResponse(w http.ResponseWriter) error             { return x.Write(w) }
func (x problem) VisitListRoleChangeRequestsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitApproveRoleChangeRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRejectRoleChangeRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitCancelRoleChangeRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitSignOutEveryoneResponse(w http.ResponseWriter) error         { return x.Write(w) }

// Account recovery and trusted browsers (Z-05; D-03, KL-19).
func (x problem) VisitRecoverUserAccountResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitRevokeUserDevicesResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitListUserStatusChangesResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetSecondAdminRequestResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRequestSecondAdminResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitCancelSecondAdminRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetCompanySuspensionRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRequestCompanySuspensionResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCancelCompanySuspensionRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
