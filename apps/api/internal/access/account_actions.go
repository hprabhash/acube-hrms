package access

// Security requests for account actions (IMP-217, KL-75; design 04-04; v16 11.13, 11.16). Re-enabling
// a protected account becomes an account_action_requests row (admin_set_user_status);
// app.list_account_action_requests lists them with the viewer facts and the target state (U-18 kept),
// and admin_approve_account_action, admin_reject_account_action and admin_cancel_account_action
// decide, holding every rule. The API checks users.manage first and maps the outcome as for grants.

import (
	"context"
	"encoding/base64"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) ListAccountActionRequests(ctx context.Context, req api.ListAccountActionRequestsRequestObject) (api.ListAccountActionRequestsResponseObject, error) {
	var status *string
	switch {
	case req.Params.Status == nil || *req.Params.Status == api.ListAccountActionRequestsParamsStatusPending:
		status = module.Ptr("pending")
	case *req.Params.Status != api.ListAccountActionRequestsParamsStatusAll:
		x, _, err := answer(ctx, module.Invalid("status", "invalid", "Choose pending or all."))
		return x, err
	}
	out := []api.AccountActionRequest{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, action, target_user_id, target_name, target_email, requested_by, requested_by_name,
		  requested_at, status, decided_by, decided_by_name, decided_at, decision_reason, invalidation_cause, target_state,
		  may_decide, may_cancel, viewer_role, new_email
		  FROM app.list_account_action_requests($1)`, status)
		if err != nil {
			return module.Translate(err)
		}
		defer rows.Close()
		for rows.Next() {
			var (
				r                    api.AccountActionRequest
				action, st, viewer   string
				decidedBy            *openapi_types.UUID
				decidedByName, cause *string
				decidedAt            *time.Time
			)
			if err := rows.Scan(&r.Id, &action, &r.Target.UserId, &r.Target.DisplayName, &r.Target.Email, &r.RequestedBy.UserId,
				&r.RequestedBy.DisplayName, &r.RequestedAt, &st, &decidedBy, &decidedByName, &decidedAt, &r.DecisionReason, &cause,
				&r.TargetState, &r.MayDecide, &r.MayCancel, &viewer, &r.NewEmail); err != nil {
				return module.Translate(err)
			}
			r.Action = api.AccountActionRequestAction(action)
			r.Status = api.AccountActionRequestStatus(st)
			r.ViewerRole = api.AccountActionRequestViewerRole(viewer)
			if decidedBy != nil {
				name := ""
				if decidedByName != nil {
					name = *decidedByName
				}
				r.DecidedBy = &api.RequestPerson{UserId: *decidedBy, DisplayName: name}
			}
			r.DecidedAt = decidedAt
			if cause != nil {
				r.InvalidationCause = module.Ptr(api.AccountActionRequestInvalidationCause(*cause))
			}
			out = append(out, r)
		}
		return module.Translate(rows.Err())
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListAccountActionRequests200JSONResponse{Body: api.AccountActionRequestList{Data: out}}, nil
}

func (h *Handlers) ApproveAccountActionRequest(ctx context.Context, req api.ApproveAccountActionRequestRequestObject) (api.ApproveAccountActionRequestResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	// The state is the stored 32-byte digest, base64 as listed; anything else cannot match.
	state, err := base64.StdEncoding.DecodeString(req.Body.TargetState)
	if err != nil || len(state) != 32 {
		x, _, err := answer(ctx, module.Invalid("/targetState", "invalid", "Send the targetState shown with the request."))
		return x, err
	}
	if x, ok, err := h.decide(ctx, usersManage, `SELECT outcome, reason_code, result_id FROM app.admin_approve_account_action($1, $2)`, req.RequestId, state); ok || err != nil {
		return x, err
	}
	return api.ApproveAccountActionRequest204Response{}, nil
}

func (h *Handlers) RejectAccountActionRequest(ctx context.Context, req api.RejectAccountActionRequestRequestObject) (api.RejectAccountActionRequestResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	if x, ok, err := h.decide(ctx, usersManage, `SELECT outcome, reason_code, result_id FROM app.admin_reject_account_action($1, $2)`, req.RequestId, req.Body.Reason); ok || err != nil {
		return x, err
	}
	return api.RejectAccountActionRequest204Response{}, nil
}

func (h *Handlers) CancelAccountActionRequest(ctx context.Context, req api.CancelAccountActionRequestRequestObject) (api.CancelAccountActionRequestResponseObject, error) {
	if x, ok, err := h.decide(ctx, usersManage, `SELECT outcome, reason_code, result_id FROM app.admin_cancel_account_action($1)`, req.RequestId); ok || err != nil {
		return x, err
	}
	return api.CancelAccountActionRequest204Response{}, nil
}
