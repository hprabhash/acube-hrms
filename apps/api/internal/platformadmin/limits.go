package platformadmin

// Z-50a (owner decision D-33; PLAT-003; IMP-359): a company's trial and seat limit, read and set by
// platform administrators with a reason. The database computes the state (none, trial, 14 days of
// grace, read-only) and the seats used, and logs each change.

import (
	"context"
	"errors"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

func limitsBody(l db.TenantLimits) api.TenantLimits {
	date := func(t *time.Time) *openapi_types.Date {
		if t == nil {
			return nil
		}
		return &openapi_types.Date{Time: *t}
	}
	return api.TenantLimits{State: api.TenantPlanState(l.State), TrialEndsOn: date(l.TrialEndsOn), GraceEndsOn: date(l.GraceEndsOn), SeatLimit: l.SeatLimit, SeatsUsed: l.SeatsUsed}
}

func limitsRefusal(err error) error {
	switch db.SQLState(err) {
	case "":
		return nil
	case db.StateNotPermitted:
		return refuse(httpx.NotFound())
	case db.StateInvalid:
		return refuse(httpx.Validation(httpx.FieldError{Pointer: "", Code: "invalid", Message: "Give a reason, a seat limit of at least one, and a trial end at most ten years ahead."}))
	}
	return err
}

func (h *Handlers) GetTenantLimits(ctx context.Context, req api.GetTenantLimitsRequestObject) (api.GetTenantLimitsResponseObject, error) {
	var out api.TenantLimits
	err := func() error {
		c, err := h.guard(ctx, true, false, ratelimit.StandardRead)
		if err != nil {
			return err
		}
		l, err := h.DB.GetTenantLimits(ctx, c.tok, req.TenantId.String())
		if err != nil {
			return limitsRefusal(err)
		}
		out = limitsBody(l)
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetTenantLimits200JSONResponse{Body: out}, nil
}

func (h *Handlers) SetTenantLimits(ctx context.Context, req api.SetTenantLimitsRequestObject) (api.SetTenantLimitsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	in := *req.Body
	var out api.TenantLimits
	err := func() error {
		c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
		if err != nil {
			return err
		}
		if strings.TrimSpace(in.Reason) == "" {
			return refuse(httpx.Validation(httpx.FieldError{Pointer: "/reason", Code: "invalid", Message: "Give a reason."}))
		}
		var trial *time.Time
		if in.TrialEndsOn != nil {
			trial = &in.TrialEndsOn.Time
		}
		if err := h.DB.SetTenantLimits(ctx, c.tok, req.TenantId.String(), trial, in.SeatLimit, in.Reason); err != nil {
			return limitsRefusal(err)
		}
		l, err := h.DB.GetTenantLimits(ctx, c.tok, req.TenantId.String())
		if err != nil {
			return limitsRefusal(err)
		}
		out = limitsBody(l)
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.SetTenantLimits200JSONResponse{Body: out}, nil
}
