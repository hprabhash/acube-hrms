-- Platform zone. Runs as acube_platform. Tenant-scoped writes set app.tenant_id first.

-- name: CreateTenant :one
INSERT INTO tenants (name, legal_name, slug, employee_id_prefix, timezone)
VALUES (@name, sqlc.narg(legal_name), @slug, @employee_id_prefix, @timezone)
RETURNING *;

-- name: CreateTenantSettings :exec
INSERT INTO organization_settings (tenant_id) VALUES (@tenant_id);

-- name: CreateEmployeeIDSequence :exec
INSERT INTO employee_id_sequences (tenant_id) VALUES (@tenant_id);

-- name: ListTenants :many
SELECT * FROM tenants
WHERE (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status))
  AND (sqlc.narg(after_id)::uuid IS NULL OR id > sqlc.narg(after_id))
ORDER BY id
LIMIT @page_size;

-- name: SuspendTenant :one
UPDATE tenants SET status = 'suspended', suspended_at = now()
WHERE id = @id AND status = 'active'
RETURNING *;

-- name: ReactivateTenant :one
UPDATE tenants SET status = 'active', suspended_at = NULL
WHERE id = @id AND status = 'suspended'
RETURNING *;

-- name: RecordPlatformAudit :exec
INSERT INTO platform_audit_events (platform_user_id, action, target_tenant_id, request_id, ip, details)
VALUES (sqlc.narg(platform_user_id), @action, sqlc.narg(target_tenant_id), sqlc.narg(request_id), sqlc.narg(ip), @details);
