package attendance

// The own month export (owner decisions D-75, D-08): the caller's own month of attendance, read as
// ListMyAttendanceDays reads it, kept as a private CSV export file of the caller's (kind
// own_attendance) and audited without its content. It needs attendance.own_export, held by no
// role by default.

import (
	"context"
	"errors"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const ownExportCode = "attendance.own_export"

var ownExportHeader = exportHeader[2:]

// ExportMyAttendance makes the caller's own month into a private CSV export file of theirs.
func (h *Handlers) ExportMyAttendance(ctx context.Context, req api.ExportMyAttendanceRequestObject) (api.ExportMyAttendanceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, ownExportCode); err != nil {
			return err
		}
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		first, err := firstOf(ctx, tx, &req.Body.Month)
		if err != nil {
			return err
		}
		m, err := readMonth(ctx, tx, me, first, false)
		if err != nil {
			return err
		}
		zone, err := companyZone(ctx, tx)
		if err != nil {
			return err
		}
		clock := func(t *time.Time) string {
			if t == nil {
				return ""
			}
			return t.In(zone).Format("15:04")
		}
		rows := make([][]string, 0, len(m.Data))
		for _, d := range m.Data {
			rows = append(rows, dayCells(d, clock))
		}
		month := first.Format("2006-01")
		out, err = exports.List(ctx, tx, h.Store, b, "own_attendance", "my-attendance-"+month+".csv", "attendance.own_exported", ownExportHeader, rows,
			map[string]any{"month": month})
		return err
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportMyAttendance200JSONResponse{Body: out}, nil
}
