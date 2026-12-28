// Package serve composes the module handlers into the one strict server the contract
// routes call. Identity (authn) also carries the session machinery and api.Unserved, so an
// operation no module implements still answers 404 unserved.
package serve

import (
	"github.com/hprabhash/acube-hrms/apps/api/internal/access"
	"github.com/hprabhash/acube-hrms/apps/api/internal/activity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/announcements"
	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/appraisals"
	"github.com/hprabhash/acube-hrms/apps/api/internal/approvals"
	"github.com/hprabhash/acube-hrms/apps/api/internal/assets"
	"github.com/hprabhash/acube-hrms/apps/api/internal/attendance"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/employees"
	"github.com/hprabhash/acube-hrms/apps/api/internal/exits"
	"github.com/hprabhash/acube-hrms/apps/api/internal/files"
	"github.com/hprabhash/acube-hrms/apps/api/internal/helpdesk"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/onboarding"
	"github.com/hprabhash/acube-hrms/apps/api/internal/org"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platformadmin"
	"github.com/hprabhash/acube-hrms/apps/api/internal/policies"
	"github.com/hprabhash/acube-hrms/apps/api/internal/privacy"
	"github.com/hprabhash/acube-hrms/apps/api/internal/projects"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
	"github.com/hprabhash/acube-hrms/apps/api/internal/reimbursements"
	"github.com/hprabhash/acube-hrms/apps/api/internal/reports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/timesheets"
)

// Aliases name the embedded fields; each module's type is called Handlers.
type (
	Identity     = authn.Handlers
	Organization = org.Handlers
	Access       = access.Handlers
	Employees    = employees.Handlers
	Projects     = projects.Handlers
	Activity     = activity.Handlers
	Leave        = leave.Handlers
	Approvals    = approvals.Handlers
	Attendance   = attendance.Handlers
	Timesheets   = timesheets.Handlers
	Assets       = assets.Handlers
	Payroll      = payroll.Handlers
	Reports      = reports.Handlers
	Claims       = reimbursements.Handlers
	News         = announcements.Handlers
	Onboarding   = onboarding.Handlers
	Helpdesk     = helpdesk.Handlers
	Exits        = exits.Handlers
	Policies     = policies.Handlers
	Appraisals   = appraisals.Handlers
	Privacy      = privacy.Handlers
	Files        = files.Handlers
	PlatformZone = platformadmin.Handlers
)

// API is every served operation.
type API struct {
	*Identity
	*Organization
	*Access
	*Employees
	*Projects
	*Activity
	*Leave
	*Approvals
	*Attendance
	*Timesheets
	*Assets
	*Payroll
	*Reports
	*Claims
	*News
	*Onboarding
	*Helpdesk
	*Exits
	*Policies
	*Appraisals
	*Privacy
	*Files
	*PlatformZone
}

var _ api.StrictServerInterface = (*API)(nil)

// The composed API stores Idempotency-Key answers (IMP-123): api.Routes installs the middleware
// only for a server that has it.
var _ api.IdempotencyStore = (*API)(nil)

// Providers are the adapters modules need beyond the database: private storage and the malware
// scanner for uploads (IMP-119). Without them the upload operations answer 503. Platform is the
// acube_platform pool's functions (IMP-129); without it the platform operations answer 503.
type Providers struct {
	Storage  storage.Storage
	Scanner  scan.Scanner
	Platform *db.Platform
	// Email is the operator's SMTP set-up (IMP-172); nil or empty when there is none.
	Email *email.Deployment
	// Demo loads demo data into demo companies (D-86, NewDemoLoader); nil answers 503.
	Demo platformadmin.DemoLoader
}

// New builds the API on the identity handlers' database, signer, limiter and keys.
func New(a *authn.Handlers, p Providers) *API {
	base := module.Base{Auth: a}
	return &API{Identity: a, Organization: &org.Handlers{Base: base}, Access: &access.Handlers{Base: base},
		Employees: &employees.Handlers{Base: base, Store: p.Storage}, Projects: &projects.Handlers{Base: base},
		Activity: &activity.Handlers{Base: base, Email: p.Email}, Leave: &leave.Handlers{Base: base}, Approvals: &approvals.Handlers{Base: base},
		Attendance: &attendance.Handlers{Base: base, Store: p.Storage}, Timesheets: &timesheets.Handlers{Base: base, Store: p.Storage}, Assets: &assets.Handlers{Base: base, Store: p.Storage}, Payroll: &payroll.Handlers{Base: base, Store: p.Storage}, Reports: &reports.Handlers{Base: base, Store: p.Storage}, Claims: &reimbursements.Handlers{Base: base, Store: p.Storage},
		News: &announcements.Handlers{Base: base}, Onboarding: &onboarding.Handlers{Base: base},
		Helpdesk: &helpdesk.Handlers{Base: base}, Exits: &exits.Handlers{Base: base, Store: p.Storage}, Policies: &policies.Handlers{Base: base},
		Appraisals: &appraisals.Handlers{Base: base, Store: p.Storage}, Privacy: &privacy.Handlers{Base: base},
		Files: &files.Handlers{Base: base, Store: p.Storage, Scanner: p.Scanner},
		PlatformZone: &platformadmin.Handlers{DB: p.Platform, Signer: a.Signer, Limiter: a.Limiter, CSRFKey: a.CSRFKey, Fields: a.Fields,
			TrustedProxies: a.TrustedProxies, PasswordParams: a.PasswordParams, RefusalFloor: a.RefusalFloor, Log: a.Log, Demo: p.Demo}}
}
