package access

// Company suspension requests (KL-116 part 2, IMP-391; design 04-07; v16 11.17). An administrator
// restricted for a person, when no other administrator can approve containment for them, asks the
// platform team to suspend the company. Who may file, cancel or see one is the database's rule
// (app.admin_request_company_suspension, app.admin_cancel_company_suspension_request,
// app.admin_company_suspension_status in 00243); the person is never shown anything. The API adds
// the all-branch users.manage gate the contract names and answers a refusal as one 409.

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func suspensionNotAvailable() error {
	return module.Conflict("suspension_request_not_available",
		"A company suspension can't be requested now: another administrator can approve containment, a request is already open, or you aren't restricted for this person.")
}

// knownUser refuses with 404 unless the user is in the caller's organization.
func knownUser(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1)`, id).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.NotFound()
	}
	return nil
}

func readSuspension(ctx context.Context, tx db.Tx, target openapi_types.UUID) (api.CompanySuspensionState, error) {
	var out api.CompanySuspensionState
	var id *openapi_types.UUID
	var status, reason *string
	var requestedAt *time.Time
	var r api.CompanySuspensionRequest
	err := tx.QueryRow(ctx, `SELECT available, other_open, request_id, status, reason_code, requested_at, decided_at
			FROM app.admin_company_suspension_status($1)`, target).
		Scan(&out.Available, &out.OtherOpen, &id, &status, &reason, &requestedAt, &r.DecidedAt)
	if err != nil {
		return out, err
	}
	if id != nil {
		r.Id, r.Status, r.ReasonCode, r.RequestedAt = *id, api.CompanySuspensionRequestStatus(*status), api.CompanySuspensionRequestReasonCode(*reason), *requestedAt
		out.Request = &r
	}
	return out, nil
}

func (h *Handlers) GetCompanySuspensionRequest(ctx context.Context, req api.GetCompanySuspensionRequestRequestObject) (api.GetCompanySuspensionRequestResponseObject, error) {
	var out api.CompanySuspensionState
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, usersManage); err != nil {
			return err
		}
		if err := knownUser(ctx, tx, req.UserId); err != nil {
			return err
		}
		var err error
		out, err = readSuspension(ctx, tx, req.UserId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.GetCompanySuspensionRequest200JSONResponse{Body: out}, nil
}

func (h *Handlers) RequestCompanySuspension(ctx context.Context, req api.RequestCompanySuspensionRequestObject) (api.RequestCompanySuspensionResponseObject, error) {
	reason := string(req.Body.ReasonCode)
	if reason != "hostile_or_compromised_account" && reason != "other" {
		x, _, err := answer(ctx, module.Invalid("/reasonCode", "invalid", "Choose a reason."))
		return x, err
	}
	var out api.CompanySuspensionState
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, usersManage); err != nil {
			return err
		}
		if err := knownUser(ctx, tx, req.UserId); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `SELECT app.admin_request_company_suspension($1, $2)`, req.UserId, reason)
		switch db.SQLState(err) {
		case "":
		case db.StateNotPermitted:
			return suspensionNotAvailable()
		default:
			return err
		}
		out, err = readSuspension(ctx, tx, req.UserId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.RequestCompanySuspension201JSONResponse{Body: out}, nil
}

func (h *Handlers) CancelCompanySuspensionRequest(ctx context.Context, req api.CancelCompanySuspensionRequestRequestObject) (api.CancelCompanySuspensionRequestResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, usersManage); err != nil {
			return err
		}
		var kind string
		err := tx.QueryRow(ctx, `SELECT (o).outcome FROM (SELECT app.admin_cancel_company_suspension_request($1) AS o OFFSET 0) AS r`, req.RequestId).Scan(&kind)
		switch {
		case db.SQLState(err) == db.StateNotPermitted:
			return module.NotFound()
		case err != nil:
			return err
		case kind == "conflict":
			return module.Conflict("already_decided", "The platform team already decided this request.")
		}
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.CancelCompanySuspensionRequest204Response{}, nil
}
