package authn

// Z-27f (owner decision D-14 (3); KL-111, AUTH-013): after the last working day, HR may give a
// former employee read-only access for a limited time (12 months by default, set in the exit
// settings). The database marks such a session (app.bound_session_former); every request
// bound to it passes this list at the one place sessions are bound (boundOnce), and anything
// else is refused with 403. An operation the list does not name is refused, so a new
// endpoint is closed to former employees until it is added here.
var formerOperations = map[string]bool{
	// Their records, read-only.
	"listMyPayslips": true, "getMyPayslip": true, "getMyPayslipPdf": true,
	"getMyTaxDeclaration": true, "listMyTaxProofs": true,
	"getMyExit": true, "getMyExitLetterPdf": true, "getMyExitSettlementStatementPdf": true, "getMyExitSettlement": true,
	// The upkeep of their own sign-in: the session, the password, two-step (optional), devices.
	"getSession": true, "signOut": true, "changeMyPassword": true,
	"listMySessions": true, "revokeMyOtherSessions": true, "revokeMySession": true,
	"startTotpEnrolment": true, "confirmTotpEnrolment": true, "removeTotp": true, "regenerateRecoveryCodes": true,
	"listMyTrustedDevices": true, "forgetMyTrustedDevice": true,
}

// FormerAllowed says whether a former employee's session may use the operation.
func FormerAllowed(operationID string) bool { return formerOperations[operationID] }
