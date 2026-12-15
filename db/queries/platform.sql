-- Platform zone. Runs as acube_platform, which holds no table privileges (Prompt 06,
-- design sections 8 and 11.3): every query calls a SECURITY DEFINER function that
-- validates the raw platform session token and writes the platform audit itself.
-- CreateTenant, CreateTenantSettings, CreateEmployeeIDSequence, SuspendTenant,
-- ReactivateTenant and RecordPlatformAudit are removed: company creation, suspension
-- and reactivation are functions added by migration 00009 (design 11.10, 11.17).

-- name: PlatformFindAccount :one
SELECT * FROM app.platform_find_account(@email);

-- name: PlatformRecordSignInFailure :exec
SELECT app.platform_record_sign_in_failure(@admin_id);

-- name: PlatformSignIn :one
SELECT * FROM app.platform_sign_in(@assertion::app.assertion, sqlc.narg(ip)::inet, sqlc.narg(user_agent)::text);

-- name: PlatformSession :one
SELECT * FROM app.platform_session(@session_token);

-- name: PlatformSignOut :exec
SELECT app.platform_sign_out(@session_token);

-- name: PlatformStartTotpEnrolment :one
-- 00062 (E10): ok, invalid_code, locked (with the lock's end), confirmed or no_session.
SELECT * FROM app.platform_start_totp_enrolment(@session_token, @enrolment_code, @secret_ciphertext);

-- name: PlatformPendingTotp :one
SELECT * FROM app.platform_pending_totp(@session_token);

-- name: PlatformTouchSession :exec
SELECT app.platform_touch_session(@session_token);

-- name: PlatformGetTenant :one
SELECT * FROM app.platform_get_tenant(@session_token, @tenant_id::uuid);

-- name: PlatformOverview :many
-- 00062 (IMP-129): per company, the record's status and dates and counts only (PLAT-004, PLAT-006).
SELECT * FROM app.platform_overview(@session_token);

-- name: PlatformSecurityPosture :one
SELECT * FROM app.platform_security_posture(@session_token);

-- name: PlatformConfirmTotpEnrolment :one
SELECT * FROM app.platform_confirm_totp_enrolment(@session_token, @assertion::app.assertion);

-- name: PlatformTwoStepContext :one
SELECT * FROM app.platform_two_step_context(@session_token);

-- name: PlatformRecordTwoStepFailure :exec
SELECT app.platform_record_two_step_failure(@session_token);

-- name: PlatformCompleteTwoStep :one
SELECT app.platform_complete_two_step(@session_token, @assertion::app.assertion) AS session_token;

-- name: PlatformCompleteTwoStepWithRecoveryCode :one
SELECT app.platform_complete_two_step_recovery(@session_token, @recovery_code) AS session_token;

-- name: PlatformRegenerateRecoveryCodes :one
SELECT app.platform_regenerate_recovery_codes(@session_token) AS recovery_codes;

-- name: ListTenants :many
SELECT * FROM app.platform_list_tenants(@session_token, sqlc.narg(status)::text, sqlc.narg(after_id)::uuid, @page_size);

-- name: ListPlatformAuditEvents :many
SELECT * FROM app.platform_list_audit_events(@session_token, sqlc.narg(before_id)::uuid, @page_size);

-- name: PlatformCreateTenant :one
-- v16 section 11.10: default roles only; the first admin's token goes only to the encrypted outbox.
SELECT app.platform_create_tenant(@token::text, @name::text, sqlc.narg(legal_name)::text, @slug::text, @employee_id_prefix::text, @timezone::text, @admin_email::text, @admin_display_name::text)::uuid AS tenant_id;

-- name: PlatformReissueFirstAdminInvitation :exec
-- v16 section 11.10: no user, email or role input; the token goes only to the encrypted outbox.
SELECT app.platform_reissue_first_admin_invitation(@token::text, @tenant_id::uuid);

-- name: PlatformListSecondAdminRequests :many
-- v16 section 11.12 G: open requests; never the recipient's email.
SELECT * FROM app.platform_list_second_admin_requests(@session_token, sqlc.narg(after_id)::uuid, @page_size);

-- name: PlatformFulfilSecondAdminRequest :exec
-- v16 section 11.11: no other input; the token goes only to the encrypted outbox.
SELECT app.platform_fulfil_second_admin_request(@token::text, @request_id::uuid);

-- name: SuspendTenant :one
-- Design 11.17 and PLAT-002 (unit D8a): conflict no_change when already suspended (the contract's
-- 409); an unknown company is ACB04; read the company afterwards for the response body.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.platform_suspend_tenant(@token::text, @tenant_id::uuid, @reason::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: ReactivateTenant :one
-- Design 11.17 (unit D8a): conflict no_change when already active; restores nothing.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.platform_reactivate_tenant(@token::text, @tenant_id::uuid, @reason::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: ListSuspensionRequests :many
-- Design 11.17 (unit D8b): company, name, reason code, time and status only.
SELECT * FROM app.platform_list_suspension_requests(@session_token, sqlc.narg(after_id)::uuid, @page_size);

-- name: ActionSuspensionRequest :one
-- Design 11.17 (unit D8b): done (company suspended), conflict already_decided, or conflict
-- no_longer_eligible (the request was dismissed by the re-check).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.platform_action_suspension_request(@token::text, @request_id::uuid) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: DismissSuspensionRequest :one
-- Design 11.17 (unit D8b): done, or conflict already_decided.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.platform_dismiss_suspension_request(@token::text, @request_id::uuid) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once
