-- Tenant audit log (AUD). Insert only; written in the business transaction.

-- name: RecordAudit :exec
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, ip, details)
VALUES (@tenant_id, @actor_type, sqlc.narg(actor_user_id), @action, @entity_type, sqlc.narg(entity_id),
        sqlc.narg(request_id), sqlc.narg(ip), @details);

-- name: ListAuditEvents :many
SELECT * FROM audit_events
WHERE tenant_id = @tenant_id
  AND (sqlc.narg(entity_type)::text IS NULL OR entity_type = sqlc.narg(entity_type))
  AND (sqlc.narg(entity_id)::uuid IS NULL OR entity_id = sqlc.narg(entity_id))
  AND (sqlc.narg(actor_user_id)::uuid IS NULL OR actor_user_id = sqlc.narg(actor_user_id))
  AND (sqlc.narg(before_occurred_at)::timestamptz IS NULL OR occurred_at < sqlc.narg(before_occurred_at))
ORDER BY occurred_at DESC
LIMIT @page_size;
