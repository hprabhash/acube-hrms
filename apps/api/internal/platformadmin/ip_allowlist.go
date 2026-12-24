package platformadmin

// The platform team turns a company's IP allow-list off (D-52 part 2, IMP-394): the recovery for a
// company whose org admins can no longer sign in from any listed address. The database checks the
// verified session, keeps the ranges and records the reason on both sides
// (app.platform_disable_ip_allowlist, 00245).

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// DisableTenantIpAllowlist implements disableTenantIpAllowlist.
func (h *Handlers) DisableTenantIpAllowlist(ctx context.Context, req api.DisableTenantIpAllowlistRequestObject) (api.DisableTenantIpAllowlistResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	err := func() error {
		c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
		if err != nil {
			return err
		}
		reason := strings.TrimSpace(req.Body.Reason)
		if n := len([]rune(reason)); n < 3 || n > 500 {
			return refuse(httpx.Validation(httpx.FieldError{Pointer: "/reason", Code: "invalid", Message: "Give a reason of 3 to 500 characters."}))
		}
		outcome, code, err := h.DB.DisableIPAllowlist(ctx, c.tok, req.TenantId.String(), reason)
		switch db.SQLState(err) {
		case "":
		case db.StateNotPermitted:
			return refuse(httpx.NotFound())
		default:
			return err
		}
		if outcome == "conflict" && code == "not_enabled" {
			return refuse(httpx.Conflict("not_enabled", "The company's IP allow-list is already off."))
		}
		return nil
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.DisableTenantIpAllowlist204Response{}, nil
}

func (x problem) VisitDisableTenantIpAllowlistResponse(w http.ResponseWriter) error {
	return x.write(w)
}
