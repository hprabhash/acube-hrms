// Package access serves users, roles and role grants (S3; AUTH-013, RBAC-001 to RBAC-006):
// the permission catalogue, the company's roles, its sign-in accounts, and the actions on
// them. Every change goes through a delegation-checked database function (design v16 11.5 to
// 11.17), which decides; the API checks the permission first, maps the function's outcome to
// HTTP, and lets a recorded refusal commit before answering 403 (Stage D §4).
package access

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"sync"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	rolesView   = "access.roles.view"
	rolesAssign = "access.roles.assign"
	usersView   = "users.view"
	usersManage = "users.manage"
)

// Handlers serves the access operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

// refusals names each recorded refusal reason (r5 F.2) for the actor.
var refusals = map[string]string{
	"delegation_self":               "You can't change your own access",
	"delegation_missing_may_assign": "The role holds a permission you may not assign",
	"delegation_branch_scope":       "Those branches are outside your own scope",
	"not_dominant":                  "This person holds rights you may not assign",
	"delegation_last_admin":         "The last organisation administrator must keep access",
	"restricted_actor":              "You can't act on this account while its recovery is open",
	// KL-20 (Z-08): a containment with no other administrator who could approve it.
	"no_eligible_approver": "No other administrator can approve this",
}

// conflicts names the conflicts whose words say more than the state (Z-08, D-07 (9)).
var conflicts = map[string]string{
	"clearance_pending": "A security check is in progress for this account",
	// Custom roles (Z-12, D-02b).
	"name_taken":        "Another role already has this name",
	"system_role":       "A default role keeps its name and can't be retired",
	"two_step_required": "A role with a sensitive permission always requires two-step",
	"role_retired":      "This role is retired",
	"already_retired":   "This role is already retired",
	"role_held":         "People still hold this role. Remove it from them first",
	"pending_requests":  "This role has an open request. Decide or cancel it first",
}

// outcome is a delegation-checked function's typed result (app.action_outcome).
type outcome struct {
	Kind   string
	Reason *string
	ID     *openapi_types.UUID
}

func scanOutcome(row pgx.Row) (outcome, error) {
	var o outcome
	err := row.Scan(&o.Kind, &o.Reason, &o.ID)
	return o, module.Translate(err)
}

// refusal is the problem for a refused or conflicting outcome, or nil.
func (o outcome) refusal() *httpx.Problem {
	reason := ""
	if o.Reason != nil {
		reason = *o.Reason
	}
	switch o.Kind {
	case "refused":
		title, ok := refusals[reason]
		if !ok {
			title = "You may not do this"
		}
		p := httpx.Refused(reason, title)
		return &p
	case "conflict":
		title := "Nothing to change"
		if t, ok := conflicts[reason]; ok {
			title = t
		} else if reason != "no_change" {
			title = "This can't be done in the record's current state"
		}
		p := httpx.Conflict(reason, title)
		return &p
	case "invalidated":
		p := httpx.Conflict("invalidated", "The request no longer applies")
		return &p
	}
	return nil
}

// after answers a committed refusal: the function recorded it, so the transaction committed.
func after(ctx context.Context, p *httpx.Problem) (problem, error) {
	x, _, err := answer(ctx, module.Refuse(*p))
	return x, err
}

// ---- Permission catalogue and roles ----

// descriptions say what each tenant permission code allows (display text, from the role and
// permission matrix and the 04-01 design). The catalogue itself comes from the database.
var descriptions = map[string]string{
	"organization.settings.view":    "View organisation settings",
	"organization.settings.manage":  "Change organisation settings",
	"organization.structure.view":   "View branches, departments and designations",
	"organization.structure.manage": "Change branches, departments and designations",
	"holidays.view":                 "View published holiday calendars",
	"holidays.calendar.manage":      "Prepare and publish holiday calendars",
	"access.roles.view":             "View roles and who holds them",
	"access.roles.assign":           "Grant and remove roles",
	"users.view":                    "View sign-in accounts",
	"users.manage":                  "Disable and enable sign-in, and sign people out",
	"users.recovery.manage":         "Recover accounts: change a sign-in email, reset an authenticator, unlink Google",
	"employees.directory.view":      "See the employee directory",
	"employees.records.view":        "View employee records",
	"employees.records.manage":      "Edit employee records",
	"employees.bank.view":           "View bank details",
	"employees.bank.manage":         "Change bank details",
	"employees.invitations.create":  "Invite employees to sign in",
	"employees.documents.view":      "View employee documents",
	"employees.documents.manage":    "Add employee documents",
	"approvals.decide":              "Decide approval steps",
	"projects.master.view":          "View clients and projects",
	"projects.master.manage":        "Change clients and projects",
	"projects.assignments.view":     "View project assignments",
	"projects.assignments.manage":   "Change project assignments",
	"projects.billing.view":         "View project billing rates",
	"projects.billing.manage":       "Change project billing rates",
	"audit.view":                    "View the audit log",
	"audit.export":                  "Export the audit log",
}

var scopes = sync.OnceValues(contract.PermissionScopes)

func (h *Handlers) ListPermissions(ctx context.Context, _ api.ListPermissionsRequestObject) (api.ListPermissionsResponseObject, error) {
	known, err := scopes()
	if err != nil {
		return nil, err
	}
	out := []api.Permission{}
	err = h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT code, sensitive FROM app.permission_catalogue()`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p api.Permission
			if err := rows.Scan(&p.Code, &p.Sensitive); err != nil {
				return err
			}
			p.Description = descriptions[p.Code]
			if p.Description == "" {
				p.Description = p.Code
			}
			sc := known[p.Code]
			if len(sc) == 0 {
				sc = []string{"all"} // a code no operation names yet
			}
			for _, s := range sc {
				p.Scopes = append(p.Scopes, api.Scope(s))
			}
			out = append(out, p)
		}
		return rows.Err()
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListPermissions200JSONResponse{Body: api.PermissionList{Data: out}}, nil
}

func (h *Handlers) ListRoles(ctx context.Context, _ api.ListRolesRequestObject) (api.ListRolesResponseObject, error) {
	var out []api.Role
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesView); err != nil {
			return err
		}
		var err error
		out, err = loadRoles(ctx, tx, nil)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListRoles200JSONResponse{Body: api.RoleList{Data: out}}, nil
}

// loadRoles reads the company's roles with their use and may-assign codes and how many accounts
// (not disabled) hold each (KL-78), or one role.
func loadRoles(ctx context.Context, tx db.Tx, only *openapi_types.UUID) ([]api.Role, error) {
	rows, err := tx.Query(ctx, `SELECT r.id, r.key, r.name, r.description, r.is_system, r.status,
		r.requires_two_step OR (NOT r.is_system AND r.created_by IS NOT NULL AND bool_or(rp.grant_kind = 'use' AND pc.sensitive) IS TRUE),
		r.requires_two_step, r.permission_version,
		coalesce(array_agg(rp.permission_code ORDER BY rp.permission_code COLLATE "C") FILTER (WHERE rp.grant_kind = 'use'), '{}'),
		coalesce(array_agg(rp.permission_code ORDER BY rp.permission_code COLLATE "C") FILTER (WHERE rp.grant_kind = 'may_assign'), '{}'),
		(SELECT count(*) FROM user_roles ur JOIN users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id
		  WHERE ur.tenant_id = r.tenant_id AND ur.role_id = r.id AND u.status <> 'disabled')
		FROM roles r LEFT JOIN role_permissions rp ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id
		LEFT JOIN app.permission_catalogue() pc ON pc.code = rp.permission_code
		WHERE $1::uuid IS NULL OR r.id = $1
		GROUP BY r.id ORDER BY r.name, r.id`, only)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.Role{}
	for rows.Next() {
		var r api.Role
		var use []string
		var status string
		if err := rows.Scan(&r.Id, &r.Key, &r.Name, &r.Description, &r.IsSystem, &status, &r.RequiresTwoStep, &r.TwoStepSetting, &r.Version, &use, &r.MayAssign, &r.Holders); err != nil {
			return nil, err
		}
		r.Status = api.RoleStatus(status)
		r.Permissions = make([]api.PermissionGrant, 0, len(use))
		for _, c := range use {
			r.Permissions = append(r.Permissions, api.PermissionGrant{Code: c, Scope: api.Scope("all"), BranchIds: []openapi_types.UUID{}})
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ---- Users ----

const accountCols = `u.id, u.email, u.display_name, u.status, u.disabled_at,
	e.id, e.employee_code, coalesce(nullif(btrim(e.preferred_name), ''), e.first_name) || ' ' || e.last_name`

func scanAccount(row pgx.Row) (api.UserAccount, error) {
	var a api.UserAccount
	var status string
	var empID *openapi_types.UUID
	var code, name *string
	if err := row.Scan(&a.Id, &a.Email, &a.DisplayName, &status, &a.DisabledAt, &empID, &code, &name); err != nil {
		return a, err
	}
	a.Status = api.UserAccountStatus(status)
	if empID != nil {
		a.Employee = &api.PersonRef{Id: *empID, EmployeeCode: *code, DisplayName: *name}
	}
	return a, nil
}

// cursor is a position in the users list (display name, case-folded, then id).
type cursor struct {
	Name string `json:"n"`
	ID   string `json:"i"`
}

func encodeCursor(c cursor) string {
	b, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(b)
}

func decodeCursor(s string) (cursor, bool) {
	var c cursor
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || json.Unmarshal(b, &c) != nil || c.ID == "" {
		return c, false
	}
	var id openapi_types.UUID
	return c, id.UnmarshalText([]byte(c.ID)) == nil
}

// likePattern matches text anywhere, with LIKE's own characters taken literally.
func likePattern(q string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
}

func (h *Handlers) ListUsers(ctx context.Context, req api.ListUsersRequestObject) (api.ListUsersResponseObject, error) {
	limit := 25
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	var after *cursor
	if req.Params.Cursor != nil {
		c, ok := decodeCursor(*req.Params.Cursor)
		if !ok {
			x, _, err := answer(ctx, module.Invalid("cursor", "invalid", "Start again from the first page."))
			return x, err
		}
		after = &c
	}
	var status, q, afterName, afterID *string
	if req.Params.Status != nil {
		status = module.Ptr(string(*req.Params.Status))
	}
	if req.Params.Q != nil {
		q = module.Ptr(likePattern(*req.Params.Q))
	}
	if after != nil {
		afterName, afterID = &after.Name, &after.ID
	}
	out := []api.UserAccount{}
	var next *string
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+accountCols+`, lower(u.display_name)
			FROM users u LEFT JOIN employees e ON e.tenant_id = u.tenant_id AND e.user_id = u.id
			WHERE ($1::text IS NULL OR u.status = $1)
			  AND ($2::text IS NULL OR u.display_name ILIKE $2 OR u.email ILIKE $2)
			  AND ($3::text IS NULL OR (lower(u.display_name), u.id) > ($3, $4::uuid))
			  AND app.current_user_covers_user('users.view', u.id)
			ORDER BY lower(u.display_name), u.id LIMIT $5`, status, q, afterName, afterID, limit+1)
		if err != nil {
			return err
		}
		var lastKey string
		for rows.Next() {
			var a api.UserAccount
			var key string
			var st string
			var empID *openapi_types.UUID
			var code, name *string
			if err := rows.Scan(&a.Id, &a.Email, &a.DisplayName, &st, &a.DisabledAt, &empID, &code, &name, &key); err != nil {
				rows.Close()
				return err
			}
			a.Status = api.UserAccountStatus(st)
			if empID != nil {
				a.Employee = &api.PersonRef{Id: *empID, EmployeeCode: *code, DisplayName: *name}
			}
			if len(out) == limit {
				next = module.Ptr(encodeCursor(cursor{Name: lastKey, ID: out[len(out)-1].Id.String()}))
				break
			}
			lastKey = key
			out = append(out, a)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		return markTwoStep(ctx, tx, out)
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListUsers200JSONResponse{Body: api.UserAccountPage{Data: out, Page: api.PageInfo{Limit: limit, NextCursor: next}}}, nil
}

// markTwoStep sets twoStepEnabled for the listed accounts (needs users.view).
func markTwoStep(ctx context.Context, tx db.Tx, accounts []api.UserAccount) error {
	if len(accounts) == 0 {
		return nil
	}
	ids := make([]openapi_types.UUID, len(accounts))
	for i, a := range accounts {
		ids[i] = a.Id
	}
	rows, err := tx.Query(ctx, `SELECT x FROM app.users_with_two_step($1::uuid[]) x`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	on := map[openapi_types.UUID]bool{}
	for rows.Next() {
		var id openapi_types.UUID
		if err := rows.Scan(&id); err != nil {
			return err
		}
		on[id] = true
	}
	for i := range accounts {
		accounts[i].TwoStepEnabled = on[accounts[i].Id]
	}
	return rows.Err()
}

// GetUser implements getUser (KL-76): one account as listUsers shows it, under the same
// users.view scope. A user outside the caller's company or branches is the same 404 as an
// unknown one.
func (h *Handlers) GetUser(ctx context.Context, req api.GetUserRequestObject) (api.GetUserResponseObject, error) {
	var a api.UserAccount
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersView); err != nil {
			return err
		}
		var covered bool
		if err := tx.QueryRow(ctx, `SELECT app.current_user_covers_user('users.view', $1)`, req.UserId).Scan(&covered); err != nil {
			return err
		}
		if !covered {
			return module.NotFound()
		}
		var err error
		a, err = loadAccount(ctx, tx, req.UserId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.GetUser200JSONResponse{Body: a}, nil
}

// loadAccount reads one account after a change; two-step status needs users.view, so it is
// shown only to a caller who holds it.
func loadAccount(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.UserAccount, error) {
	a, err := scanAccount(tx.QueryRow(ctx, `SELECT `+accountCols+`
		FROM users u LEFT JOIN employees e ON e.tenant_id = u.tenant_id AND e.user_id = u.id WHERE u.id = $1`, id))
	if err != nil {
		return a, err
	}
	var view bool
	if err := tx.QueryRow(ctx, `SELECT app.current_user_has_permission('users.view')`).Scan(&view); err != nil || !view {
		return a, err
	}
	list := []api.UserAccount{a}
	err = markTwoStep(ctx, tx, list)
	return list[0], err
}

func (h *Handlers) DisableUser(ctx context.Context, req api.DisableUserRequestObject) (api.DisableUserResponseObject, error) {
	var a api.UserAccount
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		// D-06: the reason code goes to the audit log; the note only to the status history. A
		// missing body gives an empty reason, which the database refuses.
		var reason string
		var note *string
		if req.Body != nil {
			reason, note = string(req.Body.Reason), req.Body.Note
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_set_user_status($1, 'disabled', $2, $3)`,
			req.UserId, reason, note))
		if err != nil {
			return err
		}
		if refused = o.refusal(); refused != nil {
			return nil
		}
		a, err = loadAccount(ctx, tx, req.UserId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	return api.DisableUser200JSONResponse{Body: a}, nil
}

func (h *Handlers) EnableUser(ctx context.Context, req api.EnableUserRequestObject) (api.EnableUserResponseObject, error) {
	var a api.UserAccount
	var refused *httpx.Problem
	var pending *openapi_types.UUID
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		var reason string
		var note *string
		if req.Body != nil {
			reason, note = string(req.Body.Reason), req.Body.Note
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_set_user_status($1, 'active', $2, $3)`,
			req.UserId, reason, note))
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
		a, err = loadAccount(ctx, tx, req.UserId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	if pending != nil {
		return api.EnableUser202JSONResponse{Body: api.PendingRequest{RequestId: *pending, Status: "pending"}}, nil
	}
	return api.EnableUser200JSONResponse{Body: a}, nil
}

func (h *Handlers) RevokeUserSessions(ctx context.Context, req api.RevokeUserSessionsRequestObject) (api.RevokeUserSessionsResponseObject, error) {
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_revoke_user_sessions($1)`, req.UserId))
		if err != nil {
			return err
		}
		refused = o.refusal()
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	return api.RevokeUserSessions204Response{}, nil
}

// ---- Role grants ----

func loadGrants(ctx context.Context, tx db.Tx, user openapi_types.UUID, only *openapi_types.UUID) ([]api.UserRole, error) {
	rows, err := tx.Query(ctx, `SELECT ur.id, r.id, r.key, r.name, ur.all_branches,
		coalesce(array_agg(urb.branch_id ORDER BY urb.branch_id) FILTER (WHERE urb.branch_id IS NOT NULL), '{}')
		FROM user_roles ur JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
		LEFT JOIN user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
		WHERE ur.user_id = $1 AND ($2::uuid IS NULL OR ur.id = $2)
		GROUP BY ur.id, r.id ORDER BY r.name, ur.id`, user, only)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.UserRole{}
	for rows.Next() {
		var g api.UserRole
		if err := rows.Scan(&g.Id, &g.Role.Id, &g.Role.Key, &g.Role.Name, &g.AllBranches, &g.BranchIds); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

func userExists(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM users WHERE id = $1`, id).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return module.NotFound()
	}
	return nil
}

func (h *Handlers) ListUserRoles(ctx context.Context, req api.ListUserRolesRequestObject) (api.ListUserRolesResponseObject, error) {
	var out []api.UserRole
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesView); err != nil {
			return err
		}
		if err := userExists(ctx, tx, req.UserId); err != nil {
			return err
		}
		var err error
		out, err = loadGrants(ctx, tx, req.UserId, nil)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.ListUserRoles200JSONResponse{Body: api.UserRoleList{Data: out}}, nil
}

func (h *Handlers) GrantUserRole(ctx context.Context, req api.GrantUserRoleRequestObject) (api.GrantUserRoleResponseObject, error) {
	branches := []openapi_types.UUID{}
	if req.Body.BranchIds != nil {
		branches = *req.Body.BranchIds
	}
	if !req.Body.AllBranches && len(branches) == 0 {
		x, _, err := answer(ctx, module.Invalid("/branchIds", "required", "Choose at least one branch, or all branches."))
		return x, err
	}
	if req.Body.AllBranches && len(branches) > 0 {
		x, _, err := answer(ctx, module.Invalid("/branchIds", "not_allowed", "Leave branches empty for all branches."))
		return x, err
	}
	var g api.UserRole
	var refused *httpx.Problem
	var pending *openapi_types.UUID
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_grant_user_role($1, $2, $3, $4)`,
			req.UserId, req.Body.RoleId, req.Body.AllBranches, branches))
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
		list, err := loadGrants(ctx, tx, req.UserId, o.ID)
		if err != nil || len(list) != 1 {
			return module.NotFound()
		}
		g = list[0]
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	if pending != nil {
		return api.GrantUserRole202JSONResponse{Body: api.PendingRequest{RequestId: *pending, Status: "pending"}}, nil
	}
	return api.GrantUserRole201JSONResponse{Body: g, Headers: api.GrantUserRole201ResponseHeaders{
		Location: module.Location("/users/%s/roles/%s", req.UserId, g.Id)}}, nil
}

func (h *Handlers) RevokeUserRole(ctx context.Context, req api.RevokeUserRoleRequestObject) (api.RevokeUserRoleResponseObject, error) {
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, rolesAssign); err != nil {
			return err
		}
		// The grant must be this user's (else 404). Whether it may go is the database's decision.
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_roles WHERE id = $1 AND user_id = $2)`, req.UserRoleId, req.UserId).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return module.NotFound()
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_revoke_user_role($1)`, req.UserRoleId))
		if err != nil {
			return err
		}
		refused = o.refusal()
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	return api.RevokeUserRole204Response{}, nil
}

// SignOutEveryone is "Sign everyone out" (IMP-224, KL-75; design 04-04): the database function
// holds the rules (all-branch users.manage, dominance and restriction per person, the caller
// last) and refuses a branch-scoped holder with 42501, answered as 403.
func (h *Handlers) SignOutEveryone(ctx context.Context, _ api.SignOutEveryoneRequestObject) (api.SignOutEveryoneResponseObject, error) {
	var out api.SignOutEveryoneResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT signed_out, skipped FROM app.admin_revoke_all_sessions()`).Scan(&out.SignedOut, &out.Skipped)
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	return api.SignOutEveryone200JSONResponse{Body: out}, nil
}
