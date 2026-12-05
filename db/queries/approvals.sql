-- Approval engine (APR). Routes come from approved rules (BR-APR-001) in application code.

-- name: CreateApprovalRequest :one
INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
VALUES (@tenant_id, @request_type, @subject_id, @requested_by_user_id)
RETURNING *;

-- name: AddApprovalStep :one
INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
VALUES (@tenant_id, @approval_request_id, @step_number, @approver_user_id)
RETURNING *;

-- name: LockApprovalRequest :one
-- Taken before deciding, so two approvers cannot decide the same request at once.
SELECT * FROM approval_requests WHERE tenant_id = @tenant_id AND id = @id FOR UPDATE;

-- name: DecideApprovalStep :one
UPDATE approval_steps SET status = @status, decided_by_user_id = @decided_by_user_id, decided_at = now(), comment = sqlc.narg(comment)
WHERE tenant_id = @tenant_id AND id = @id AND status = 'pending'
RETURNING *;

-- name: CloseApprovalRequest :one
UPDATE approval_requests SET status = @status, decided_at = now()
WHERE tenant_id = @tenant_id AND id = @id AND status = 'pending'
RETURNING *;

-- name: ListApprovalInbox :many
SELECT s.id AS step_id, s.step_number, r.id AS request_id, r.request_type, r.subject_id, r.requested_by_user_id, r.submitted_at
FROM approval_steps s
JOIN approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
WHERE s.tenant_id = @tenant_id AND s.approver_user_id = @approver_user_id AND s.status = 'pending' AND r.status = 'pending'
ORDER BY r.submitted_at
LIMIT @page_size;
