package org

// Z-50b (owner decision D-33; PLAT-003; IMP-360): the company's trial and seats, set by a
// platform administrator (Z-50a), read by those who see the organization's settings for the
// admins' banners. The database works out the state (app.current_tenant_plan).

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) GetOrganizationPlan(ctx context.Context, _ api.GetOrganizationPlanRequestObject) (api.GetOrganizationPlanResponseObject, error) {
	var out api.OrganizationPlan
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, settingsView); err != nil {
			return err
		}
		var state string
		var trial, grace *time.Time
		if err := tx.QueryRow(ctx, `SELECT state, trial_ends_on, grace_ends_on, seat_limit, seats_used FROM app.current_tenant_plan()`).
			Scan(&state, &trial, &grace, &out.SeatLimit, &out.SeatsUsed); err != nil {
			return err
		}
		out.State = api.TenantPlanState(state)
		if trial != nil {
			out.TrialEndsOn = &openapi_types.Date{Time: *trial}
		}
		if grace != nil {
			out.GraceEndsOn = &openapi_types.Date{Time: *grace}
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetOrganizationPlan200JSONResponse{Body: out}, nil
}
