package leave

// Who's away this week (LVE-006, IMP-384; Leave.dc.html "Who's away this week · Your team"): any
// employee sees who on their team is on leave or working from home in a window of up to 14 days.
// app.team_away (migration 00239) decides the team and answers only the person, the kind, the
// status and the dates: never the leave type or reason.

import (
	"context"
	"net/http"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitGetMyTeamAwayResponse(w http.ResponseWriter) error { return x.Write(w) }

// GetMyTeamAway answers the caller's team's absences between from and to.
func (h *Handlers) GetMyTeamAway(ctx context.Context, req api.GetMyTeamAwayRequestObject) (api.GetMyTeamAwayResponseObject, error) {
	from, to := req.Params.From.Time, req.Params.To.Time
	out := api.TeamAway{From: req.Params.From, To: req.Params.To, Entries: []api.TeamAwayEntry{}}
	err := func() error {
		if to.Before(from) || to.Sub(from) > 13*24*time.Hour {
			return module.Invalid("/to", "range", "Choose an end date on or after the start, at most 14 days in all.")
		}
		return h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
			rows, err := tx.Query(ctx, `SELECT employee_id, display_name, relation, kind, status, start_date, end_date FROM app.team_away($1, $2)`, from, to)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var x api.TeamAwayEntry
				var f, u time.Time
				if err := rows.Scan(&x.EmployeeId, &x.Name, &x.Relation, &x.Kind, &x.Status, &f, &u); err != nil {
					return err
				}
				x.StartDate, x.EndDate = openapi_types.Date{Time: f}, openapi_types.Date{Time: u}
				out.Entries = append(out.Entries, x)
			}
			return rows.Err()
		})
	}()
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyTeamAway200JSONResponse{Body: out}, nil
}
