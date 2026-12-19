package access

import (
	"context"
	"strings"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Custom roles (owner decision D-02b; Z-12, KL-78). The database decides who may (an
// administrator in effect on a two-step-verified session), what is sensitive and when a second
// administrator must approve: app.admin_create_role, admin_update_role and admin_retire_role.

// roleDetails checks a name and a description before the database does, so a mistake is a field
// error (422) rather than a bare refusal.
func roleDetails(name string, description *string) error {
	n := strings.TrimSpace(name)
	if n == "" {
		return module.Invalid("/name", "required", "Enter a name for the role.")
	}
	if len([]rune(n)) > 100 {
		return module.Invalid("/name", "too_long", "Use at most 100 characters.")
	}
	if description != nil && len([]rune(strings.TrimSpace(*description))) > 500 {
		return module.Invalid("/description", "too_long", "Use at most 500 characters.")
	}
	return nil
}

// oneRole reads a role after a change.
func oneRole(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Role, error) {
	roles, err := loadRoles(ctx, tx, &id)
	if err != nil {
		return api.Role{}, err
	}
	if len(roles) != 1 {
		return api.Role{}, module.NotFound()
	}
	return roles[0], nil
}

func (h *Handlers) CreateRole(ctx context.Context, req api.CreateRoleRequestObject) (api.CreateRoleResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	if err := roleDetails(req.Body.Name, req.Body.Description); err != nil {
		x, _, err := answer(ctx, err)
		return x, err
	}
	var out api.RoleCreated
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_create_role($1, $2, $3, $4)`,
			req.Body.Name, req.Body.Description, req.Body.BaseRoleId, req.Body.RequiresTwoStep))
		if err != nil {
			return err
		}
		if refused = o.refusal(); refused != nil {
			return nil
		}
		if out.Role, err = oneRole(ctx, tx, *o.ID); err != nil {
			return err
		}
		if o.Kind == "pending" {
			var id openapi_types.UUID
			if err := tx.QueryRow(ctx, `SELECT id FROM role_change_requests WHERE role_id = $1 AND status = 'pending'`, *o.ID).Scan(&id); err != nil {
				return err
			}
			out.PendingRequestId = &id
		}
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	return api.CreateRole201JSONResponse{Body: out}, nil
}

func (h *Handlers) UpdateRole(ctx context.Context, req api.UpdateRoleRequestObject) (api.UpdateRoleResponseObject, error) {
	if req.Body == nil {
		x, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return x, err
	}
	if err := roleDetails(req.Body.Name, req.Body.Description); err != nil {
		x, _, err := answer(ctx, err)
		return x, err
	}
	var out api.Role
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		if _, err := oneRole(ctx, tx, req.RoleId); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_update_role($1, $2, $3, $4)`,
			req.RoleId, req.Body.Name, req.Body.Description, req.Body.RequiresTwoStep))
		if err != nil {
			return err
		}
		if refused = o.refusal(); refused != nil {
			return nil
		}
		out, err = oneRole(ctx, tx, req.RoleId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	return api.UpdateRole200JSONResponse{Body: out}, nil
}

func (h *Handlers) RetireRole(ctx context.Context, req api.RetireRoleRequestObject) (api.RetireRoleResponseObject, error) {
	var out api.Role
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		if _, err := oneRole(ctx, tx, req.RoleId); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_retire_role($1)`, req.RoleId))
		if err != nil {
			return err
		}
		if refused = o.refusal(); refused != nil {
			return nil
		}
		out, err = oneRole(ctx, tx, req.RoleId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	return api.RetireRole200JSONResponse{Body: out}, nil
}
