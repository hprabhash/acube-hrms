package access

// Security requests for role grants (IMP-198, KL-75; design 04-04; v16 11.7, r5 F.2). A gated grant
// becomes a role_grant_requests row; app.list_role_grant_requests lists them with the viewer facts,
// and admin_approve_role_grant, admin_reject_role_grant and admin_cancel_role_grant decide, holding
// every rule. The API checks access.roles.assign first and maps the outcome; a recorded refusal or
// an invalidation commits before the answer.

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (h *Handlers) ListRoleGrantRequests(ctx context.Context, req api.ListRoleGrantRequestsRequestObject) (api.ListRoleGrantRequestsResponseObject, error) {
	var status *string
	switch {
	case req.Params.Status == nil || *req.Params.Status == api.ListRoleGrantRequestsParamsStatusPending:
		status = module.Ptr("pending")
	case *req.Params.Status != api.ListRoleGrantRequestsParamsStatusAll:
		x, _, err := answer(ctx, module.Invalid("status", "invalid", "Choose pending or all."))
		return x, err
	}
	out := []api.RoleGrantRequest{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, role_id, role_name, role_version, role_version_now, target_user_id, target_name,
		  target_email, requested_by, requested_by_name, requested_at, all_branches, branch_ids, branch_names, triggers, status,
		  decided_by, decided_by_name, decided_at, decision_reason, invalidation_cause, may_decide, may_cancel, viewer_role
		  FROM app.list_role_grant_requests($1)`, status)
		if err != nil {
			return module.Translate(err)
		}
		defer rows.Close()
		for rows.Next() {
			var (
				r                     api.RoleGrantRequest
				branchIDs             []openapi_types.UUID
				branchNames, triggers []string
				st, viewer            string
				decidedBy             *openapi_types.UUID
				decidedByName, cause  *string
				decidedAt             *time.Time
			)
			if err := rows.Scan(&r.Id, &r.Role.Id, &r.Role.Name, &r.RoleVersion, &r.RoleVersionNow, &r.Target.UserId,
				&r.Target.DisplayName, &r.Target.Email, &r.RequestedBy.UserId, &r.RequestedBy.DisplayName, &r.RequestedAt,
				&r.AllBranches, &branchIDs, &branchNames, &triggers, &st, &decidedBy, &decidedByName, &decidedAt,
				&r.DecisionReason, &cause, &r.MayDecide, &r.MayCancel, &viewer); err != nil {
				return module.Translate(err)
			}
			r.Branches = make([]struct {
				Id   openapi_types.UUID `json:"id"`
				Name string             `json:"name"`
			}, 0, len(branchIDs))
			for i, id := range branchIDs {
				name := ""
				if i < len(branchNames) {
					name = branchNames[i]
				}
				r.Branches = append(r.Branches, struct {
					Id   openapi_types.UUID `json:"id"`
					Name string             `json:"name"`
				}{id, name})
			}
			r.Triggers = make([]api.RoleGrantRequestTriggers, 0, len(triggers))
			for _, t := range triggers {
				r.Triggers = append(r.Triggers, api.RoleGrantRequestTriggers(t))
			}
			r.Status = api.RoleGrantRequestStatus(st)
			r.ViewerRole = api.RoleGrantRequestViewerRole(viewer)
			if decidedBy != nil {
				name := ""
				if decidedByName != nil {
					name = *decidedByName
				}
				r.DecidedBy = &api.RequestPerson{UserId: *decidedBy, DisplayName: name}
			}
			r.DecidedAt = decidedAt
			if cause != nil {
				r.InvalidationCause = module.Ptr(api.GrantInvalidationCause(*cause))
			}
			out = append(out, r)
		}
		return module.Translate(rows.Err())
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListRoleGrantRequests200JSONResponse{Body: api.RoleGrantRequestList{Data: out}}, nil
}

// decide runs one decision function as the caller, after the given permission (access.roles.assign
// for grants, users.manage for account actions), and maps its outcome:
// done is 204; a refusal (approver_ineligible, restricted_actor) or an invalidation commits and
// answers 403 or 409; a conflict (already_decided, request_invalidated) answers 409.
func (h *Handlers) decide(ctx context.Context, code, sql string, args ...any) (problem, bool, error) {
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, code); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, sql, args...))
		if err != nil {
			return err
		}
		refused = o.refusal()
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, true, err
	}
	if refused != nil {
		x, err := after(ctx, refused)
		return x, true, err
	}
	return problem{}, false, nil
}

func (h *Handlers) ApproveRoleGrantRequest(ctx context.Context, req api.ApproveRoleGrantRequestRequestObject) (api.ApproveRoleGrantRequestResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	if x, ok, err := h.decide(ctx, rolesAssign, `SELECT outcome, reason_code, result_id FROM app.admin_approve_role_grant($1, $2)`, req.RequestId, req.Body.RoleVersion); ok || err != nil {
		return x, err
	}
	return api.ApproveRoleGrantRequest204Response{}, nil
}

func (h *Handlers) RejectRoleGrantRequest(ctx context.Context, req api.RejectRoleGrantRequestRequestObject) (api.RejectRoleGrantRequestResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	if x, ok, err := h.decide(ctx, rolesAssign, `SELECT outcome, reason_code, result_id FROM app.admin_reject_role_grant($1, $2)`, req.RequestId, req.Body.Reason); ok || err != nil {
		return x, err
	}
	return api.RejectRoleGrantRequest204Response{}, nil
}

func (h *Handlers) CancelRoleGrantRequest(ctx context.Context, req api.CancelRoleGrantRequestRequestObject) (api.CancelRoleGrantRequestResponseObject, error) {
	if x, ok, err := h.decide(ctx, rolesAssign, `SELECT outcome, reason_code, result_id FROM app.admin_cancel_role_grant($1)`, req.RequestId); ok || err != nil {
		return x, err
	}
	return api.CancelRoleGrantRequest204Response{}, nil
}
