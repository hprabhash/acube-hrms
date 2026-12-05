-- Notification intent, inbox and delivery state (NOTIF).

-- name: CreateNotification :one
INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, title, body, link_path, dedupe_key)
VALUES (@tenant_id, @recipient_user_id, @notification_type, @title, sqlc.narg(body), sqlc.narg(link_path), sqlc.narg(dedupe_key))
ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
RETURNING id;

-- name: ListInbox :many
SELECT id, notification_type, title, body, link_path, created_at, read_at
FROM notifications
WHERE tenant_id = @tenant_id AND recipient_user_id = @recipient_user_id
  AND (sqlc.narg(before_created_at)::timestamptz IS NULL OR created_at < sqlc.narg(before_created_at))
ORDER BY created_at DESC
LIMIT @page_size;

-- name: CountUnread :one
SELECT count(*) FROM notifications
WHERE tenant_id = @tenant_id AND recipient_user_id = @recipient_user_id AND read_at IS NULL;

-- name: MarkRead :exec
UPDATE notifications SET read_at = now()
WHERE tenant_id = @tenant_id AND recipient_user_id = @recipient_user_id AND id = @id AND read_at IS NULL;

-- name: CreateDelivery :one
INSERT INTO notification_deliveries (tenant_id, notification_id, channel)
VALUES (@tenant_id, @notification_id, @channel)
ON CONFLICT (notification_id, channel) DO NOTHING
RETURNING id;

-- name: UpdateDelivery :exec
UPDATE notification_deliveries
SET status = @status, provider = sqlc.narg(provider), provider_message_id = sqlc.narg(provider_message_id),
    attempt_count = attempt_count + 1, last_error = sqlc.narg(last_error)
WHERE tenant_id = @tenant_id AND id = @id;
