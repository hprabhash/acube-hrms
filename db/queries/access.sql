-- Roles, permissions and branch scope (RBAC, ADR-008).

-- name: CreateRole :one
INSERT INTO roles (tenant_id, key, name, is_system)
VALUES (@tenant_id, @key, @name, @is_system)
RETURNING *;

-- name: AddRolePermission :exec
INSERT INTO role_permissions (tenant_id, role_id, permission_code)
VALUES (@tenant_id, @role_id, @permission_code)
ON CONFLICT DO NOTHING;

-- name: AssignRole :one
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches)
VALUES (@tenant_id, @user_id, @role_id, @all_branches)
RETURNING id;

-- name: AddRoleBranch :exec
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id)
VALUES (@tenant_id, @user_role_id, @branch_id)
ON CONFLICT DO NOTHING;

-- name: RemoveRole :exec
DELETE FROM user_roles WHERE tenant_id = @tenant_id AND user_id = @user_id AND role_id = @role_id;

-- name: ListUserGrants :many
-- Everything the policy layer needs for one request: permissions with branch scope.
SELECT rp.permission_code, r.key AS role_key, ur.all_branches,
       coalesce(array_agg(urb.branch_id) FILTER (WHERE urb.branch_id IS NOT NULL), '{}')::uuid[] AS branch_ids
FROM user_roles ur
JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
JOIN role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
LEFT JOIN user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
WHERE ur.tenant_id = @tenant_id AND ur.user_id = @user_id
GROUP BY rp.permission_code, r.key, ur.all_branches;
