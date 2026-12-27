package appraisals

// The appraiser's "Remind pending" (UX-E-413; owner decision D-80 (7)): the people the caller
// appraises whose self-review still waits in an open cycle are told, in the app and by email, at
// most once a day per person and cycle whoever sends it.

import (
	"context"
	"errors"
	"net/http"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitRemindTeamSelfReviewsResponse(w http.ResponseWriter) error { return x.Write(w) }

func (h *Handlers) RemindTeamSelfReviews(ctx context.Context, req api.RemindTeamSelfReviewsRequestObject) (api.RemindTeamSelfReviewsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("appraisals: no body")
	}
	out := api.ReminderResult{}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		waiting := 0
		if me != nil {
			// The open cycle's appraisals the caller appraises whose self-review waits, by cycle.
			rows, err := tx.Query(ctx, `SELECT a.cycle_id, coalesce(c.self_review_due, c.manager_review_due), array_agg(a.employee_id::text)
				FROM appraisals a JOIN appraisal_cycles c ON c.tenant_id = a.tenant_id AND c.id = a.cycle_id
				WHERE a.tenant_id = app.current_tenant_id() AND c.status = 'open' AND a.appraiser_employee_id = $1 AND a.removed_at IS NULL
				  AND a.stage = 'self_review' AND a.employee_id = ANY ($2::uuid[]) AND a.employee_id <> $1
				GROUP BY a.cycle_id, 2`, *me, req.Body.EmployeeIds)
			if err != nil {
				return err
			}
			type batch struct {
				cycle openapi_types.UUID
				due   time.Time
				ids   []string
			}
			var batches []batch
			for rows.Next() {
				var x batch
				if err := rows.Scan(&x.cycle, &x.due, &x.ids); err != nil {
					rows.Close()
					return err
				}
				batches = append(batches, x)
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return err
			}
			for _, x := range batches {
				told, already, err := module.Remind(ctx, tx, b, module.Reminder{Kind: "appraisal_self_review", Item: x.cycle.String(), Waiting: x.ids,
					Notice:     module.Notice{Type: "appraisal.self_review_due", Params: map[string]string{"date": x.due.Format("2 Jan 2006")}},
					EntityType: "appraisal_cycle", EntityID: x.cycle.String()})
				if err != nil {
					return err
				}
				out.Reminded += told
				out.AlreadyToday += already
				waiting += len(x.ids)
			}
		}
		out.NotPending = len(req.Body.EmployeeIds) - waiting
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemindTeamSelfReviews200JSONResponse{Body: out}, nil
}
