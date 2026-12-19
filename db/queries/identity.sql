-- Identity: sign-in, sessions, credentials, Google identities, invitations, recovery.
-- Prompt 06 (docs/security/TENANT_CONTEXT_DESIGN.md): credential state is written only
-- by SECURITY DEFINER functions. acube_app holds no write grant on credential tables and
-- acube_auth holds no tenant-table grant, so these queries call the functions.
-- Raw tokens are passed in and hashed inside the database; a hash is never accepted.
-- Assertions are the signed app.assertion values produced by the signing service.
--
-- Removed in 00008 because the role no longer has the grant (replacement in brackets):
-- FindSession, FindInvitation, FindPasswordReset (BindSession, InspectInvitation,
-- ConfirmPasswordReset); SetPassword, RecordFailedSignIn, ResetFailedSignIns,
-- CreateSession, MarkSessionMFAVerified, RevokeSession, RevokeUserSessions,
-- LinkExternalIdentity, AcceptInvitation, UsePasswordReset (the functions below);
-- CreateUser, ActivateUser, DisableUser, CreateInvitation, CreatePasswordReset
-- (admin and reset functions added by migration 00009).

-- ===== acube_auth (never bound) =====

-- name: FindSignInAccount :many
SELECT * FROM app.find_sign_in_account(@identifier);

-- name: FindGoogleAccount :one
-- D-36b: only an email and a hosted-domain claim at the company's listed domains.
SELECT * FROM app.find_google_account(@issuer, @subject, @email, sqlc.narg(hosted_domain)::text);

-- name: RecordSignInFailure :exec
-- Also records auth.sign_in_failed (unauthenticated actor, Gate 1 F2). request_id is the
-- request's correlation value; an unknown account records nothing.
SELECT app.auth_record_sign_in_failure(@user_id, sqlc.narg(request_id)::text);

-- name: SignIn :one
SELECT * FROM app.auth_sign_in(@assertion::app.assertion, @keep_signed_in, sqlc.narg(trusted_device_token)::text,
                               sqlc.narg(ip)::inet, sqlc.narg(user_agent)::text);

-- name: TwoStepContext :one
SELECT * FROM app.auth_two_step_context(@challenge_token);

-- name: RecordTwoStepFailure :exec
-- Also records auth.two_step_failed (unauthenticated actor, Gate 1 F2).
SELECT app.auth_record_two_step_failure(@challenge_token, sqlc.narg(request_id)::text);

-- name: RecordUnauthenticatedEvent :exec
-- Gate 1 F2: auth.oidc_sign_in_failed or auth.password_reset_requested for the targeted
-- account (any other name raises 22023). The company comes from the account; an unknown
-- account records nothing and returns the same result. Never pass an email, identifier,
-- token or code: the event stores only the account ID and the correlation value.
SELECT app.auth_record_unauthenticated_event(@action::text, sqlc.narg(user_id)::uuid, sqlc.narg(request_id)::text);

-- name: CompleteTwoStep :one
SELECT * FROM app.auth_complete_two_step(@challenge_token, @assertion::app.assertion, @trust_device,
                                         sqlc.narg(ip)::inet, sqlc.narg(user_agent)::text);

-- name: CompleteTwoStepWithRecoveryCode :one
-- A wrong code is counted and audited as auth.two_step_failed with the request ID (00013).
SELECT * FROM app.auth_complete_two_step_recovery(@challenge_token, @recovery_code, @trust_device,
                                                  sqlc.narg(ip)::inet, sqlc.narg(user_agent)::text,
                                                  sqlc.narg(request_id)::text);

-- name: InspectInvitation :one
SELECT * FROM app.auth_inspect_invitation(@token);

-- name: AcceptInvitation :one
SELECT app.auth_accept_invitation(@token, @password_hash, sqlc.narg(ip)::inet, sqlc.narg(user_agent)::text) AS session_token;

-- name: AcceptInvitationWithGoogle :one
-- IMP-148: the Google email must be the invitation's (any case), and the company must allow Google
-- and list the email's domain and the hosted domain (D-36b).
SELECT app.auth_accept_invitation_google(@token, @issuer, @subject, @email, sqlc.narg(hosted_domain)::text, @assertion::app.assertion,
                                         sqlc.narg(ip)::inet, sqlc.narg(user_agent)::text) AS session_token;

-- name: InvitationGoogleContext :one
SELECT * FROM app.auth_invitation_google_context(@token);

-- name: ConfirmPasswordReset :one
SELECT app.auth_confirm_password_reset(@token, @password_hash) AS ok;

-- name: CreateOIDCFlow :one
INSERT INTO oidc_sign_in_flows (state_hash, nonce_hash, pkce_verifier_ciphertext, purpose, invitation_token_ciphertext, linking_session_id, expires_at)
VALUES (@state_hash, @nonce_hash, @pkce_verifier_ciphertext, @purpose, sqlc.narg(invitation_token_ciphertext), sqlc.narg(linking_session_id), @expires_at)
RETURNING id;

-- name: ConsumeOIDCFlow :one
-- Single use: the row is deleted as it is read.
DELETE FROM oidc_sign_in_flows WHERE state_hash = @state_hash AND expires_at > now()
RETURNING *;

-- name: DeleteExpiredOIDCFlows :execrows
DELETE FROM oidc_sign_in_flows WHERE expires_at <= now();

-- ===== acube_app (BindSession must be the first statement of each transaction) =====

-- name: BindSession :one
SELECT * FROM app.bind_session(@session_token);

-- name: TouchSession :exec
SELECT app.app_touch_session();

-- name: SignOut :exec
SELECT app.app_sign_out();

-- name: RevokeMySession :exec
SELECT app.app_revoke_my_session(@session_id);

-- name: CancelClearanceAttempt :one
-- Design 11.17 (unit D7e): the bound user cancels their pending clearance attempt;
-- r5 F.3 typed result (done, conflict no_change).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.app_cancel_clearance_attempt() AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: RequestEmailConfirmation :one
-- Design 11.17 Step B (unit D7f): from the qualifying session only; a token to the current email
-- through the encrypted outbox. r5 F.3 typed result (done).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.app_request_email_confirmation() AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: ConfirmEmail :one
-- Design 11.17 Step B (unit D7f): completes clearance with the emailed token.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.app_confirm_email(@token::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: RequestEmailChange :one
-- Design 11.17 Step B (unit D7f): after a recovery email change; a token to the new address.
-- An invalid, current, recovery-set or taken address gets the same generic error.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.app_request_email_change(@new_email::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: ConfirmEmailChange :one
-- Design 11.17 Step B (unit D7f): sets the new address and completes clearance.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.app_confirm_email_change(@token::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: RotateSession :one
SELECT app.app_rotate_session() AS session_token;

-- name: ChangePassword :one
SELECT app.app_change_password(@password_hash, @reauth::app.assertion) AS session_token;

-- name: StartTotpEnrolment :exec
SELECT app.app_start_totp_enrolment(@secret_ciphertext);

-- name: ConfirmTotpEnrolment :one
SELECT app.app_confirm_totp_enrolment(@assertion::app.assertion) AS recovery_codes;

-- name: RemoveTotp :one
SELECT app.app_remove_totp(@reauth::app.assertion) AS ok;

-- name: RegenerateRecoveryCodes :one
SELECT app.app_regenerate_recovery_codes() AS recovery_codes;

-- name: ForgetTrustedDevice :exec
SELECT app.app_forget_trusted_device(@device_id);

-- name: LinkGoogle :one
SELECT app.app_link_google(@issuer, @subject, sqlc.narg(email)::text, sqlc.narg(hosted_domain)::text, @assertion::app.assertion) AS ok;

-- name: UnlinkGoogle :one
-- IMP-148: 'unlinked', or 'refused', 'not_linked' or 'last_method'.
SELECT app.app_unlink_google(@reauth::app.assertion) AS outcome;

-- name: AdminRevokeUserSessions :one
-- Typed result (r5 F.3): the handler commits done and refused, and rolls back otherwise.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_revoke_user_sessions(@user_id) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: GetSecuritySettings :one
SELECT * FROM organization_settings WHERE tenant_id = @tenant_id;

-- name: UpdateSecuritySettings :one
-- D6: the database refuses values less strict than BR-SEC-001.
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

-- name: ListMySessions :many
-- Row-level security shows only the bound user's own sessions (design section 5).
SELECT s.id, s.created_at, s.last_seen_at, s.ip, s.user_agent
FROM sessions s
WHERE s.tenant_id = @tenant_id AND s.revoked_at IS NULL
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
ORDER BY s.last_seen_at DESC
LIMIT @page_size;

-- name: GetUser :one
SELECT * FROM users WHERE tenant_id = @tenant_id AND id = @id;

-- name: AdminRevokeInvitation :one
-- r5 Part B (E9); F.3 typed result (done, refused delegation_self or not_dominant, conflict bootstrap_invitation or invitation_not_open).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_revoke_invitation(@user_id) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminIssueInvitation :one
-- v16 section 6 and 11.12 C: returns the invitation ID only; the token goes only to the encrypted outbox.
SELECT app.admin_issue_invitation(sqlc.narg(user_id)::uuid, sqlc.narg(email)::text, sqlc.narg(display_name)::text, @expires_at::timestamptz)::uuid AS invitation_id;

-- name: AdminRequestSecondAdmin :one
-- v16 section 11.11: the sole active admin-equivalent user; no role or company input.
SELECT app.admin_request_second_admin(@email::text, @display_name::text)::uuid AS request_id;

-- name: AdminCancelSecondAdminRequest :exec
SELECT app.admin_cancel_second_admin_request();

-- name: RateLimitHit :one
-- Shared rate-limit counter (D7 A4; migration 00010). Runs on the acube_auth pool, never
-- bound. The key is an API-side HMAC; the window comes from an approved policy.
SELECT hit_count, reset_at FROM app.rate_limit_hit(@key::bytea, @window_seconds::integer);

-- name: RateLimitRefund :exec
-- Takes back one reserved attempt of a failure-only rule, only in the window it was counted in
-- (D7 P3; KL-35, KL-50, KL-54; migration 00107). Runs on the acube_auth pool, never bound.
SELECT app.rate_limit_refund(@key::bytea, @reset_at::timestamptz);
