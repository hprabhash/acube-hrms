package activity

// Z-52a (KL-121; IMP-361): an area's changes dated ahead (module.Base.Write schedules them from the
// owning screen's save), listed for those who see the area and cancelled by its owner.

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) ListPolicySettingScheduledChanges(ctx context.Context, req api.ListPolicySettingScheduledChangesRequestObject) (api.ListPolicySettingScheduledChangesResponseObject, error) {
	out := api.ScheduledPolicyChangeList{Data: []api.ScheduledPolicyChange{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		seen, err := readPolicySettings(ctx, tx, string(req.Area))
		if err != nil {
			return err
		}
		if len(seen) == 0 {
			return module.NotFound()
		}
		rows, err := tx.Query(ctx, `SELECT s.id, s.apply_on, s.changes, s.state, s.outcome, coalesce(u.display_name, ''), s.created_at, s.decided_at,
				s.state = 'pending' AND app.bound_user_all_scope(a.owner_permission)
			FROM policy_setting_schedules s
			JOIN app.policy_setting_areas a ON a.key = s.area
			LEFT JOIN users u ON u.id = s.created_by
			WHERE s.tenant_id = app.current_tenant_id() AND s.area = $1
			ORDER BY s.state <> 'pending', CASE WHEN s.state = 'pending' THEN s.apply_on END, s.decided_at DESC, s.id DESC
			LIMIT 500`, string(req.Area))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var c api.ScheduledPolicyChange
			var on time.Time
			var raw []byte
			var state string
			if err := rows.Scan(&c.Id, &on, &raw, &state, &c.Outcome, &c.CreatedBy, &c.CreatedAt, &c.DecidedAt, &c.CanCancel); err != nil {
				return err
			}
			if err := json.Unmarshal(raw, &c.Changes); err != nil {
				return err
			}
			c.Area, c.ApplyOn, c.State = req.Area, openapi_types.Date{Time: on}, api.ScheduledPolicyChangeState(state)
			c.CreatedAt = c.CreatedAt.UTC()
			if c.DecidedAt != nil {
				c.DecidedAt = module.Ptr(c.DecidedAt.UTC())
			}
			out.Data = append(out.Data, c)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListPolicySettingScheduledChanges200JSONResponse{Body: out}, nil
}

func (h *Handlers) CancelPolicySettingScheduledChange(ctx context.Context, req api.CancelPolicySettingScheduledChangeRequestObject) (api.CancelPolicySettingScheduledChangeResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var area string
		if err := tx.QueryRow(ctx, `SELECT area FROM policy_setting_schedules WHERE tenant_id = app.current_tenant_id() AND id = $1`, req.ChangeId).Scan(&area); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return module.NotFound()
			}
			return err
		}
		if area != string(req.Area) {
			return module.NotFound()
		}
		_, err := tx.Exec(ctx, `SELECT app.cancel_policy_setting_change($1)`, req.ChangeId)
		if db.Constraint(err) == "policy_schedule_not_pending" {
			return module.Conflict("not_pending", "This change has already been applied, cancelled or blocked.")
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelPolicySettingScheduledChange204Response{}, nil
}
