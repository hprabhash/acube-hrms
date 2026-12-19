package access

// Role editing and its security requests (IMP-218, KL-75; RBAC-003; design 04-01 and 04-04; v16
// 11.12). admin_request_role_change applies a role's new permission set at once, or records a
// role_change_requests row when the change is gated (Triggers A to C); app.list_role_change_requests
// lists them with the viewer facts, and admin_approve_role_change, admin_reject_role_change and
// admin_cancel_role_change decide, holding every rule. The API checks access.roles.assign first.

import (
	"context"
	"encoding/json"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (h *Handlers) ChangeRolePermissions(ctx context.Context, req api.ChangeRolePermissionsRequestObject) (api.ChangeRolePermissionsResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	set, err := json.Marshal(req.Body.Permissions)
	if err != nil {
		return nil, err
	}
	var role *api.Role
	var refused *httpx.Problem
	var pending *openapi_types.UUID
	err = h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_request_role_change($1, $2, $3::jsonb)`,
			req.RoleId, req.Body.Version, string(set)))
		if err != nil {
			return err
		}
		if refused = o.refusal(); refused != nil {
			return nil
		}
		if o.Kind == "pending" {
			pending = o.ID
			return nil
		}
		roles, err := loadRoles(ctx, tx, &req.RoleId)
		if err != nil {
			return err
		}
		if len(roles) == 1 {
			role = &roles[0]
		}
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	if pending != nil {
		return api.ChangeRolePermissions202JSONResponse{Body: api.PendingRequest{RequestId: *pending, Status: "pending"}}, nil
	}
	if role == nil {
		x, _, err := answer(ctx, module.NotFound())
		return x, err
	}
	return api.ChangeRolePermissions200JSONResponse{Body: *role}, nil
}

func (h *Handlers) ListRoleChangeRequests(ctx context.Context, req api.ListRoleChangeRequestsRequestObject) (api.ListRoleChangeRequestsResponseObject, error) {
	var status *string
	switch {
	case req.Params.Status == nil || *req.Params.Status == api.ListRoleChangeRequestsParamsStatusPending:
		status = module.Ptr("pending")
	case *req.Params.Status != api.ListRoleChangeRequestsParamsStatusAll:
		x, _, err := answer(ctx, module.Invalid("status", "invalid", "Choose pending or all."))
		return x, err
	}
	out := []api.RoleChangeRequest{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, role_id, role_name, base_version, version_now, added, removed, triggers,
		  requested_by, requested_by_name, requested_at, status, decided_by, decided_by_name, decided_at, decision_reason,
		  invalidation_cause, may_decide, may_cancel, viewer_role, holders_now
		  FROM app.list_role_change_requests($1)`, status)
		if err != nil {
			return module.Translate(err)
		}
		defer rows.Close()
		for rows.Next() {
			var (
				r                    api.RoleChangeRequest
				added, removed       []byte
				triggers             []string
				st, viewer           string
				decidedBy            *openapi_types.UUID
				decidedByName, cause *string
				decidedAt            *time.Time
			)
			if err := rows.Scan(&r.Id, &r.Role.Id, &r.Role.Name, &r.BaseVersion, &r.VersionNow, &added, &removed, &triggers,
				&r.RequestedBy.UserId, &r.RequestedBy.DisplayName, &r.RequestedAt, &st, &decidedBy, &decidedByName, &decidedAt,
				&r.DecisionReason, &cause, &r.MayDecide, &r.MayCancel, &viewer, &r.HoldersNow); err != nil {
				return module.Translate(err)
			}
			if err := json.Unmarshal(added, &r.Added); err != nil {
				return err
			}
			if err := json.Unmarshal(removed, &r.Removed); err != nil {
				return err
			}
			r.Triggers = make([]api.RoleChangeRequestTriggers, 0, len(triggers))
			for _, t := range triggers {
				r.Triggers = append(r.Triggers, api.RoleChangeRequestTriggers(t))
			}
			r.Status = api.RoleChangeRequestStatus(st)
			r.ViewerRole = api.RoleChangeRequestViewerRole(viewer)
			if decidedBy != nil {
				name := ""
				if decidedByName != nil {
					name = *decidedByName
				}
				r.DecidedBy = &api.RequestPerson{UserId: *decidedBy, DisplayName: name}
			}
			r.DecidedAt = decidedAt
			if cause != nil {
				r.InvalidationCause = module.Ptr(api.RoleChangeRequestInvalidationCause(*cause))
			}
			out = append(out, r)
		}
		return module.Translate(rows.Err())
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListRoleChangeRequests200JSONResponse{Body: api.RoleChangeRequestList{Data: out}}, nil
}

func (h *Handlers) ApproveRoleChangeRequest(ctx context.Context, req api.ApproveRoleChangeRequestRequestObject) (api.ApproveRoleChangeRequestResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	if x, ok, err := h.decide(ctx, rolesAssign, `SELECT outcome, reason_code, result_id FROM app.admin_approve_role_change($1, $2)`, req.RequestId, req.Body.RoleVersion); ok || err != nil {
		return x, err
	}
	return api.ApproveRoleChangeRequest204Response{}, nil
}

func (h *Handlers) RejectRoleChangeRequest(ctx context.Context, req api.RejectRoleChangeRequestRequestObject) (api.RejectRoleChangeRequestResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	if x, ok, err := h.decide(ctx, rolesAssign, `SELECT outcome, reason_code, result_id FROM app.admin_reject_role_change($1, $2)`, req.RequestId, req.Body.Reason); ok || err != nil {
		return x, err
	}
	return api.RejectRoleChangeRequest204Response{}, nil
}

func (h *Handlers) CancelRoleChangeRequest(ctx context.Context, req api.CancelRoleChangeRequestRequestObject) (api.CancelRoleChangeRequestResponseObject, error) {
	if x, ok, err := h.decide(ctx, rolesAssign, `SELECT outcome, reason_code, result_id FROM app.admin_cancel_role_change($1)`, req.RequestId); ok || err != nil {
		return x, err
	}
	return api.CancelRoleChangeRequest204Response{}, nil
}
