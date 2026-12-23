package authn

import "strings"

// Z-50b (owner decision D-33 (3); IMP-360): a company past its trial and 14 days of grace is
// read-only until a platform administrator extends or clears the trial. The database marks the
// binding (app.current_tenant_read_only); at the one place sessions are bound (boundOnce) every
// change outside this list is refused with 409 company_read_only. Reading is never refused.
// Allowed: the upkeep of one's own sign-in, marking things read, downloads (the export
// operations), and the security actions that reduce access.
var readOnlyOperations = map[string]bool{
	"signOut": true, "changeMyPassword": true, "revokeMyOtherSessions": true, "revokeMySession": true,
	"startTotpEnrolment": true, "confirmTotpEnrolment": true, "removeTotp": true, "regenerateRecoveryCodes": true,
	"forgetMyTrustedDevice":      true,
	"markAllMyNotificationsRead": true, "markMyNotificationRead": true, "markAnnouncementRead": true,
	"startAuditExport": true,
	"disableUser":      true, "revokeUserSessions": true, "revokeUserDevices": true, "signOutEveryone": true,
}

// ReadOnlyAllowed says whether a read-only company's session may change data with the operation.
func ReadOnlyAllowed(operationID string) bool {
	return readOnlyOperations[operationID] || strings.HasPrefix(operationID, "export")
}

// unsafeMethod is a request that may change data.
func unsafeMethod(m string) bool { return m != "GET" && m != "HEAD" && m != "OPTIONS" }
