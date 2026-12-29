package appraisals

// The ratings export (UX-E-407; owner decisions D-78 (7), D-08; the design's "Export ratings" on
// HR's cycle): every appraisal of a cycle HR's cycle list shows the caller, with its rating and
// label but never a comment or a review, kept as a private CSV export file of the caller's (kind
// appraisal_ratings) and audited without its content. It needs appraisals.export, held by no role
// by default, besides appraisals.manage.

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

const codeExport = "appraisals.export"

var ratingsHeader = []string{"Employee code", "Employee", "Department", "Appraiser", "Stage", "Self-review submitted", "Rating", "Rating label",
	"Rated on", "Signed off", "Removed"}

// stageWords are the stages as HR's screen names them.
var stageWords = map[api.AppraisalStage]string{
	api.AppraisalStageSelfReview: "Self-review", api.AppraisalStageManagerReview: "Manager rating", api.AppraisalStageHrReview: "HR sign-off",
	api.AppraisalStageSignedOff: "Complete",
}

// ExportAppraisalRatings makes a cycle's ratings into a private CSV export file of the caller's.
func (h *Handlers) ExportAppraisalRatings(ctx context.Context, req api.ExportAppraisalRatingsRequestObject) (api.ExportAppraisalRatingsResponseObject, error) {
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		if err := module.Need(ctx, tx, codeExport); err != nil {
			return err
		}
		c, err := readCycle(ctx, tx, req.CycleId)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		list, err := readWith(ctx, tx, leanSelect, me, `AND a.cycle_id = $1 `+covered+`ORDER BY e.first_name, e.last_name, e.employee_code`, req.CycleId)
		if err != nil {
			return err
		}
		day := func(t *time.Time) string {
			if t == nil {
				return ""
			}
			return t.Format(time.DateOnly)
		}
		rows := make([][]string, 0, len(list))
		for _, f := range list {
			a := f.Appraisal
			dept, appraiser, rating, label, removed := "", "", "", "", ""
			if a.Employee.Department != nil {
				dept = *a.Employee.Department
			}
			if a.Appraiser != nil {
				appraiser = a.Appraiser.Name
			}
			var rated *time.Time
			if a.Rating != nil {
				rating, label, rated = strconv.Itoa(a.Rating.Rating), a.Rating.Label, &a.Rating.RatedAt
			}
			if f.removed != nil {
				removed = "Yes"
			}
			rows = append(rows, []string{string(a.Employee.EmployeeCode), a.Employee.Name, dept, appraiser, stageWords[a.Stage], day(a.SelfSubmittedAt),
				rating, label, day(rated), day(a.SignedOffAt), removed})
		}
		out, err = exports.List(ctx, tx, h.Store, b, "appraisal_ratings", "appraisal-ratings-"+strconv.Itoa(c.Year)+".csv", "appraisals.ratings_exported",
			ratingsHeader, rows, map[string]any{"cycleId": req.CycleId.String()})
		return err
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportAppraisalRatings200JSONResponse{Body: out}, nil
}
