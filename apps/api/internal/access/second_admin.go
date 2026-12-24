package access

// The second-administrator request (KL-116, IMP-389; design 04-06; v16 11.11). A company with one
// active administrator asks the platform team for a second one; the platform team fulfils it
// without seeing the recipient (platformadmin). Who may file, cancel or read is the database's
// rule (app.admin_request_second_admin, app.admin_cancel_second_admin_request,
// app.admin_second_admin_status in 00242): every refusal there is the generic ACB04, answered here
// as one 409 for a change and 403 for the read. The API adds only the all-branch
// access.roles.assign gate the contract names.

import (
	"context"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func secondAdminNotAvailable() error {
	return module.Conflict("second_admin_not_available",
		"A second administrator can't be requested now: the company has another active administrator, a request is already open, or the company is suspended.")
}

func readSecondAdmin(ctx context.Context, tx db.Tx) (api.SecondAdminRequestState, error) {
	var out api.SecondAdminRequestState
	var id *openapi_types.UUID
	var status, recipient *string
	var requestedAt, expiresAt *time.Time
	var r api.SecondAdminRequest
	err := tx.QueryRow(ctx, `SELECT available, request_id, status, requested_at, expires_at, fulfilled_at, invitation_expires_at,
			recipient_name, requested_by_name, closed_at FROM app.admin_second_admin_status()`).
		Scan(&out.Available, &id, &status, &requestedAt, &expiresAt, &r.FulfilledAt, &r.InvitationExpiresAt, &recipient, &r.RequestedByName, &r.ClosedAt)
	if db.SQLState(err) == db.StateNotPermitted {
		return out, module.Refuse(httpx.Forbidden())
	}
	if err != nil {
		return out, err
	}
	if id != nil {
		r.Id, r.Status, r.RequestedAt, r.ExpiresAt, r.RecipientName = *id, api.SecondAdminRequestStatus(*status), *requestedAt, *expiresAt, *recipient
		out.Request = &r
	}
	return out, nil
}

func (h *Handlers) GetSecondAdminRequest(ctx context.Context, _ api.GetSecondAdminRequestRequestObject) (api.GetSecondAdminRequestResponseObject, error) {
	var out api.SecondAdminRequestState
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, rolesAssign); err != nil {
			return err
		}
		var err error
		out, err = readSecondAdmin(ctx, tx)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.GetSecondAdminRequest200JSONResponse{Body: out}, nil
}

func (h *Handlers) RequestSecondAdmin(ctx context.Context, req api.RequestSecondAdminRequestObject) (api.RequestSecondAdminResponseObject, error) {
	email, name := strings.TrimSpace(req.Body.Email), strings.TrimSpace(req.Body.DisplayName)
	if !strings.Contains(email, "@") || strings.ContainsAny(email, " \t\r\n") || len(email) > 320 {
		x, _, err := answer(ctx, module.Invalid("/email", "invalid", "Give the person's email address."))
		return x, err
	}
	if name == "" || len([]rune(name)) > 200 {
		x, _, err := answer(ctx, module.Invalid("/displayName", "invalid", "Give the person's name, up to 200 characters."))
		return x, err
	}
	var out api.SecondAdminRequestState
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, rolesAssign); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `SELECT app.admin_request_second_admin($1, $2)`, email, name)
		switch db.SQLState(err) {
		case "":
		case db.StateNotPermitted:
			return secondAdminNotAvailable()
		case db.StateInvalid:
			return module.Invalid("/email", "invalid", "Give the person's email address and name.")
		default:
			return err
		}
		out, err = readSecondAdmin(ctx, tx)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.RequestSecondAdmin201JSONResponse{Body: out}, nil
}

func (h *Handlers) CancelSecondAdminRequest(ctx context.Context, _ api.CancelSecondAdminRequestRequestObject) (api.CancelSecondAdminRequestResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, rolesAssign); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `SELECT app.admin_cancel_second_admin_request()`)
		if db.SQLState(err) == db.StateNotPermitted {
			return secondAdminNotAvailable()
		}
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.CancelSecondAdminRequest204Response{}, nil
}
