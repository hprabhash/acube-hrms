package reports

import (
	"context"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// GetReportPeople lists the people behind one of a report's counts (Z-40d2, D-24 (8)), under the
// report's own codes and cover.
func (h *Handlers) GetReportPeople(ctx context.Context, req api.GetReportPeopleRequestObject) (api.GetReportPeopleResponseObject, error) {
	p := req.Params
	var out api.ReportPeople
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		key := map[string]api.SavedReportKey{"headcount": api.SavedReportKeyHeadcount, "movement": api.SavedReportKeyMovement,
			"leave": api.SavedReportKeyLeave, "attendance": api.SavedReportKeyAttendance}[string(p.Report)]
		if err := needFor(ctx, tx, key); err != nil {
			return err
		}
		from := p.To
		if string(p.Report) != "headcount" {
			if p.From == nil {
				return module.Invalid("/from", "required", "Choose the first day of the period.")
			}
			if err := period(*p.From, p.To); err != nil {
				return err
			}
			from = *p.From
		}
		q := drillQuery{report: string(p.Report), from: from.Time, to: p.To.Time, s: scope{Branch: p.BranchId, Department: p.DepartmentId},
			rowBranch: p.RowBranchId, rowDept: p.RowDepartmentId, monthFrom: from.Time, monthTo: p.To.Time}
		switch string(p.Report) {
		case "movement":
			if p.Kind == nil {
				return module.Invalid("/kind", "required", "Choose joiners or leavers.")
			}
			q.kind = string(*p.Kind)
			if p.Month != nil {
				m, err := time.Parse("2006-01", *p.Month)
				if err != nil {
					return module.Invalid("/month", "invalid", "Choose a month as YYYY-MM.")
				}
				start, end := m, m.AddDate(0, 1, -1)
				if start.Before(from.Time) {
					start = from.Time
				}
				if end.After(p.To.Time) {
					end = p.To.Time
				}
				if end.Before(start) {
					return module.Invalid("/month", "outside_period", "Choose a month of the period.")
				}
				q.monthFrom, q.monthTo = start, end
			}
		case "leave":
			if p.LeaveTypeId == nil {
				return module.Invalid("/leaveTypeId", "required", "Choose a leave type.")
			}
			id := uuid.UUID(*p.LeaveTypeId)
			q.leaveType = &id
		}
		rows, err := drillOf(ctx, tx, q)
		if err != nil {
			return err
		}
		out = api.ReportPeople{Report: api.ReportPeopleReport(p.Report), From: from, To: p.To, Rows: make([]api.ReportPerson, 0, len(rows))}
		for _, r := range rows {
			x := api.ReportPerson{Employee: r.Employee, Branch: r.Branch, Department: r.Department, JoiningDate: openapi_types.Date{Time: r.Joining}}
			if r.Exit != nil {
				x.ExitDate = &openapi_types.Date{Time: *r.Exit}
			}
			if r.Days != nil {
				d := float32(*r.Days)
				x.Days = &d
			}
			out.Rows = append(out.Rows, x)
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetReportPeople200JSONResponse{Body: out}, nil
}
