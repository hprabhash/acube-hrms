package timesheets

// The own hours export (owner decisions D-75, D-08; MyProjects "Export history"): the caller's own
// hours by project as GetMyProjectHours returns them, kept as a private CSV export file of the
// caller's (kind own_project_hours) and audited without its content. It needs projects.own_export,
// held by no role by default.

import (
	"context"
	"strconv"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const ownHoursExport = "projects.own_export"

var ownHoursHeader = []string{"Client code", "Client", "Project code", "Project", "Project manager", "Hours this month", "Total hours"}

// csvHours is an hours figure as a plain number for a spreadsheet.
func csvHours(v float32) string { return strconv.FormatFloat(float64(v), 'f', -1, 32) }


// ExportMyProjectHours makes the caller's hours by project into a private CSV export file of theirs.
func (h *Handlers) ExportMyProjectHours(ctx context.Context, _ api.ExportMyProjectHoursRequestObject) (api.ExportMyProjectHoursResponseObject, error) {
	if err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error { return module.Need(ctx, tx, ownHoursExport) }); err != nil {
		p, _, err := answer(ctx, err)
		return p, err
	}
	r, err := h.GetMyProjectHours(ctx, api.GetMyProjectHoursRequestObject{})
	if err != nil {
		return nil, err
	}
	list, ok := r.(api.GetMyProjectHours200JSONResponse)
	if !ok {
		return r.(problem), nil
	}
	rows := make([][]string, 0, len(list.Body.Data))
	for _, x := range list.Body.Data {
		manager := ""
		if x.ManagerName != nil {
			manager = *x.ManagerName
		}
		rows = append(rows, []string{x.Client.Code, x.Client.Name, x.Project.Code, x.Project.Name, manager, csvHours(x.MonthHours), csvHours(x.TotalHours)})
	}
	var out api.SavedReportExport
	err = module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, ownHoursExport); err != nil {
			return err
		}
		var err error
		out, err = exports.List(ctx, tx, h.Store, b, "own_project_hours", "my-project-hours.csv", "projects.own_hours_exported", ownHoursHeader, rows,
			map[string]any{"month": list.Body.Month})
		return err
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportMyProjectHours200JSONResponse{Body: out}, nil
}
