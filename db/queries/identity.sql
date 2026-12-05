-- Identity: sign-in, sessions, credentials, Google identities, invitations, recovery.
-- Lookups before the tenant is known use the app.find_* functions.

-- name: FindSignInAccount :many
SELECT * FROM app.find_sign_in_account(@identifier);

-- name: FindSession :one
SELECT * FROM app.find_session(@token_hash);

-- name: FindExternalIdentity :one
SELECT * FROM app.find_external_identity(@issuer, @subject);

-- name: FindInvitation :one
SELECT * FROM app.find_invitation(@token_hash);

-- name: FindPasswordReset :one
SELECT * FROM app.find_password_reset(@token_hash);

-- name: GetSecuritySettings :one
SELECT * FROM organization_settings WHERE tenant_id = @tenant_id;

-- name: UpdateSecuritySettings :one
UPDATE organization_settings SET
  lockout_threshold = @lockout_threshold,
  lockout_window_minutes = @lockout_window_minutes,
  lockout_duration_minutes = @lockout_duration_minutes,
  otp_max_attempts = @otp_max_attempts,
  otp_lock_minutes = @otp_lock_minutes,
  idle_timeout_privileged_minutes = @idle_timeout_privileged_minutes,
  idle_timeout_minutes = @idle_timeout_minutes,
  absolute_session_hours = @absolute_session_hours,
  keep_signed_in_days = @keep_signed_in_days,
  trusted_device_days = @trusted_device_days,
  password_min_length = @password_min_length
WHERE tenant_id = @tenant_id
RETURNING *;

-- name: RecordFailedSignIn :one
-- Counts failures inside the window and locks when the threshold is reached.
UPDATE password_credentials c SET
  failed_attempts = CASE WHEN c.first_failed_at IS NULL OR c.first_failed_at < now() - make_interval(mins => @window_minutes::int)
                         THEN 1 ELSE c.failed_attempts + 1 END,
  first_failed_at = CASE WHEN c.first_failed_at IS NULL OR c.first_failed_at < now() - make_interval(mins => @window_minutes::int)
                         THEN now() ELSE c.first_failed_at END,
  locked_until = CASE WHEN (CASE WHEN c.first_failed_at IS NULL OR c.first_failed_at < now() - make_interval(mins => @window_minutes::int)
                                 THEN 1 ELSE c.failed_attempts + 1 END) >= @threshold::int
                      THEN now() + make_interval(mins => @lock_minutes::int) ELSE c.locked_until END
WHERE c.tenant_id = @tenant_id AND c.user_id = @user_id
RETURNING failed_attempts, locked_until;

-- name: ResetFailedSignIns :exec
UPDATE password_credentials SET failed_attempts = 0, first_failed_at = NULL, locked_until = NULL
WHERE tenant_id = @tenant_id AND user_id = @user_id;

-- name: SetPassword :exec
INSERT INTO password_credentials (tenant_id, user_id, password_hash)
VALUES (@tenant_id, @user_id, @password_hash)
ON CONFLICT (user_id) DO UPDATE
SET password_hash = EXCLUDED.password_hash, changed_at = now(),
    failed_attempts = 0, first_failed_at = NULL, locked_until = NULL;

-- name: CreateSession :one
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, keep_signed_in, ip, user_agent)
VALUES (@tenant_id, @user_id, @token_hash, @idle_expires_at, @absolute_expires_at, @keep_signed_in, sqlc.narg(ip), sqlc.narg(user_agent))
RETURNING id;

-- name: TouchSession :exec
UPDATE sessions SET last_seen_at = now(), idle_expires_at = @idle_expires_at
WHERE tenant_id = @tenant_id AND id = @id AND revoked_at IS NULL;

-- name: MarkSessionMFAVerified :exec
UPDATE sessions SET mfa_verified_at = now()
WHERE tenant_id = @tenant_id AND id = @id AND revoked_at IS NULL;

-- name: RevokeSession :exec
UPDATE sessions SET revoked_at = now()
WHERE tenant_id = @tenant_id AND id = @id AND revoked_at IS NULL;

-- name: RevokeUserSessions :execrows
UPDATE sessions SET revoked_at = now()
WHERE tenant_id = @tenant_id AND user_id = @user_id AND revoked_at IS NULL;

-- name: ListActiveSessions :many
SELECT s.id, s.user_id, u.display_name, s.created_at, s.last_seen_at, s.ip, s.user_agent
FROM sessions s
JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
WHERE s.tenant_id = @tenant_id AND s.revoked_at IS NULL
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
ORDER BY s.last_seen_at DESC
LIMIT @page_size;

-- name: LinkExternalIdentity :one
INSERT INTO external_identities (tenant_id, user_id, issuer, subject, email_at_link)
VALUES (@tenant_id, @user_id, @issuer, @subject, sqlc.narg(email_at_link))
RETURNING id;

-- name: CreateUser :one
INSERT INTO users (tenant_id, email, display_name)
VALUES (@tenant_id, @email, @display_name)
RETURNING *;

-- name: GetUser :one
SELECT * FROM users WHERE tenant_id = @tenant_id AND id = @id;

-- name: ActivateUser :exec
UPDATE users SET status = 'active', disabled_at = NULL
WHERE tenant_id = @tenant_id AND id = @id AND status <> 'active';

-- name: DisableUser :exec
UPDATE users SET status = 'disabled', disabled_at = now()
WHERE tenant_id = @tenant_id AND id = @id AND status <> 'disabled';

-- name: CreateInvitation :one
INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
VALUES (@tenant_id, @user_id, @token_hash, sqlc.narg(invited_by_user_id), @expires_at)
RETURNING id;

-- name: AcceptInvitation :execrows
UPDATE invitations SET accepted_at = now()
WHERE tenant_id = @tenant_id AND id = @id AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now();

-- name: CreatePasswordReset :one
INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
VALUES (@tenant_id, @user_id, @token_hash, @expires_at)
RETURNING id;

-- name: UsePasswordReset :execrows
UPDATE password_reset_tokens SET used_at = now()
WHERE tenant_id = @tenant_id AND id = @id AND used_at IS NULL AND expires_at > now();

-- name: CreateOIDCFlow :one
INSERT INTO oidc_sign_in_flows (state_hash, nonce_hash, pkce_verifier_ciphertext, purpose, invitation_token_hash, linking_session_id, expires_at)
VALUES (@state_hash, @nonce_hash, @pkce_verifier_ciphertext, @purpose, sqlc.narg(invitation_token_hash), sqlc.narg(linking_session_id), @expires_at)
RETURNING id;

-- name: ConsumeOIDCFlow :one
-- Single use: the row is deleted as it is read.
DELETE FROM oidc_sign_in_flows WHERE state_hash = @state_hash AND expires_at > now()
RETURNING *;

-- name: DeleteExpiredOIDCFlows :execrows
DELETE FROM oidc_sign_in_flows WHERE expires_at <= now();
