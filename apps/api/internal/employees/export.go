package employees

// The directory export (owner decisions D-75, D-08): the employee directory, every page of it, as
// ListEmployees returns it to the caller, kept as a private CSV export file of the caller's (kind
// employee_directory) and audited without its content. It needs employees.export, held by no role
// by default, besides the directory's own read access.

import (
	"context"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const directoryExport = "employees.export"

var directoryHeader = []string{"Employee code", "Employee", "Work email", "Status", "Department", "Designation", "Branch",
	"Reporting manager", "Joining date"}

var statusWords = map[api.EmployeeStatus]string{
	api.EmployeeStatusOnboarding: "Onboarding", api.EmployeeStatusProbation: "Probation", api.EmployeeStatusActive: "Active",
	api.EmployeeStatusOnNotice: "On notice", api.EmployeeStatusExited: "Exited",
}

// ExportEmployeeDirectory makes the directory into a private CSV export file of the caller's.
func (h *Handlers) ExportEmployeeDirectory(ctx context.Context, _ api.ExportEmployeeDirectoryRequestObject) (api.ExportEmployeeDirectoryResponseObject, error) {
	// The export permission first, so a caller without it reads nothing.
	if err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error { return module.Need(ctx, tx, directoryExport) }); err != nil {
		p, _, err := answer(ctx, err)
		return p, err
	}
	rows := [][]string{}
	var cursor *string
	for {
		r, err := h.ListEmployees(ctx, api.ListEmployeesRequestObject{Params: api.ListEmployeesParams{Limit: module.Ptr(exports.ListPage), Cursor: cursor}})
		if err != nil {
			return nil, err
		}
		page, ok := r.(api.ListEmployees200JSONResponse)
		if !ok {
			return r.(problem), nil
		}
		for _, s := range page.Body.Data {
			work, dept, desig, branch, manager, joined := "", "", "", "", "", ""
			if s.WorkEmail != nil {
				work = string(*s.WorkEmail)
			}
			if s.Position != nil {
				dept, desig, branch = s.Position.Department.Name, s.Position.Designation.Name, s.Position.Branch.Name
				if s.Position.ReportingManager != nil {
					manager = s.Position.ReportingManager.DisplayName
				}
			}
			if s.JoiningDate != nil {
				joined = s.JoiningDate.Format(time.DateOnly)
			}
			rows = append(rows, []string{string(s.EmployeeCode), s.DisplayName, work, statusWords[s.Status], dept, desig, branch, manager, joined})
		}
		if page.Body.Page.NextCursor == nil {
			break
		}
		cursor = page.Body.Page.NextCursor
	}
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, directoryExport); err != nil {
			return err
		}
		var err error
		out, err = exports.List(ctx, tx, h.Store, b, "employee_directory", "employee-directory.csv", "employees.directory_exported", directoryHeader, rows, map[string]any{})
		return err
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportEmployeeDirectory200JSONResponse{Body: out}, nil
}
