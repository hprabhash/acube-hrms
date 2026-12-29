package access

// People with this role (owner decision D-77, UX-B-034; design 04-04): the users who hold a role, by
// name, as the user list shows them, with the grant's branches and the latest sign-in. It needs
// access.roles.view and users.view; holders outside the caller's users.view scope are counted, never
// named. Two-step and the latest sign-in come from the narrow definers app.users_with_two_step and
// app.users_last_sign_in (00259), which apply the same scope. This read changes nothing.

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (h *Handlers) ListRoleHolders(ctx context.Context, req api.ListRoleHoldersRequestObject) (api.ListRoleHoldersResponseObject, error) {
	out := []api.RoleHolder{}
	others := 0
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesView); err != nil {
			return err
		}
		if err := module.Need(ctx, tx, usersView); err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM roles WHERE id = $1`, req.RoleId).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return module.NotFound()
		}
		rows, err := tx.Query(ctx, `SELECT ur.id, ur.all_branches,
			  coalesce(array_agg(urb.branch_id ORDER BY urb.branch_id) FILTER (WHERE urb.branch_id IS NOT NULL), '{}'),
			  `+accountCols+`, app.current_user_covers_user('users.view', u.id)
			FROM user_roles ur JOIN users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id
			LEFT JOIN employees e ON e.tenant_id = u.tenant_id AND e.user_id = u.id
			LEFT JOIN user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
			WHERE ur.role_id = $1
			GROUP BY ur.id, u.id, e.id ORDER BY lower(u.display_name), u.id, ur.id`, req.RoleId)
		if err != nil {
			return err
		}
		for rows.Next() {
			var x api.RoleHolder
			var st string
			var empID *openapi_types.UUID
			var code, name *string
			var covered bool
			if err := rows.Scan(&x.UserRoleId, &x.AllBranches, &x.BranchIds, &x.User.Id, &x.User.Email, &x.User.DisplayName, &st,
				&x.User.DisabledAt, &empID, &code, &name, &covered); err != nil {
				rows.Close()
				return err
			}
			if !covered {
				others++
				continue
			}
			x.User.Status = api.UserAccountStatus(st)
			if empID != nil {
				x.User.Employee = &api.PersonRef{Id: *empID, EmployeeCode: *code, DisplayName: *name}
			}
			out = append(out, x)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		return markHolders(ctx, tx, out)
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListRoleHolders200JSONResponse{Body: api.RoleHolderList{Data: out, Others: others}}, nil
}

// markHolders sets each holder's two-step status and latest sign-in.
func markHolders(ctx context.Context, tx db.Tx, holders []api.RoleHolder) error {
	if len(holders) == 0 {
		return nil
	}
	accounts := make([]api.UserAccount, len(holders))
	ids := make([]openapi_types.UUID, len(holders))
	for i, x := range holders {
		accounts[i], ids[i] = x.User, x.User.Id
	}
	if err := markTwoStep(ctx, tx, accounts); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT user_id, signed_in_at FROM app.users_last_sign_in($1::uuid[])`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	last := map[openapi_types.UUID]time.Time{}
	for rows.Next() {
		var id openapi_types.UUID
		var at time.Time
		if err := rows.Scan(&id, &at); err != nil {
			return err
		}
		last[id] = at
	}
	for i := range holders {
		holders[i].User.TwoStepEnabled = accounts[i].TwoStepEnabled
		if at, ok := last[holders[i].User.Id]; ok {
			holders[i].LastSignInAt = &at
		}
	}
	return rows.Err()
}
