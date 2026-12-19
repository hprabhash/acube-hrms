-- Migration 00108 (Z-05; owner decision D-03; KL-18, KL-19, KL-24): account recovery.
-- * users.recovery.manage ("Recover user accounts"): sensitive; the Organization admin role
--   holds it by default (use and may-assign); it gates change_email, reset_authenticator and
--   unlink_google.
-- * Each use: a second admin approves first when the target is protected (an admin, or holding
--   sensitive permissions); nobody acts on their own account; the target's sessions and trusted
--   devices end at once; the person is told (an email change: a notice to the old address and a
--   notification, with its email, to the new one); every step is audited.
-- * KL-24: the address a recovery set is kept on its restriction row, so Step B refuses it
--   also after an immediate change with no request row.
-- * KL-19: app.admin_revoke_user_devices ends another user's trusted devices: users.manage, not
--   self, dominance, and never by a restricted actor (restricted_actor recorded).
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000b01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000b01', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Omicron', NULL, 'omicron', 'OMI', 'Asia/Kolkata', 'o1@omicron.example', 'O one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS o1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c1', 32), 'UTF8')) WHERE user_id = :'o1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c1', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
-- o2, o3: further admins; h1: HR (protected; users.manage, not users.recovery.manage);
-- e1, e2: employees (unprotected); e3: invited.
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  ('00000000-0000-7000-8000-000000000b12', :'tx', 'o2@omicron.example', 'O two', 'active', NULL),
  ('00000000-0000-7000-8000-000000000b13', :'tx', 'o3@omicron.example', 'O three', 'active', NULL),
  ('00000000-0000-7000-8000-000000000b21', :'tx', 'h1@omicron.example', 'H one', 'active', NULL),
  ('00000000-0000-7000-8000-000000000b31', :'tx', 'e1@omicron.example', 'E one', 'active', NULL),
  ('00000000-0000-7000-8000-000000000b32', :'tx', 'e2@omicron.example', 'E two', 'active', NULL),
  ('00000000-0000-7000-8000-000000000b33', :'tx', 'e3@omicron.example', 'E three', 'invited', NULL);
\set o2 '00000000-0000-7000-8000-000000000b12'
\set o3 '00000000-0000-7000-8000-000000000b13'
\set h1 '00000000-0000-7000-8000-000000000b21'
\set e1 '00000000-0000-7000-8000-000000000b31'
\set e2 '00000000-0000-7000-8000-000000000b32'
\set e3 '00000000-0000-7000-8000-000000000b33'
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'o1' FROM (VALUES (:'o2', 'org_admin'), (:'o3', 'org_admin'), (:'h1', 'hr'), (:'e1', 'employee'),
                                                       (:'e2', 'employee'), (:'e3', 'employee')) v (u, k)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = v.k;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'o1', 'd1'), (:'o2', 'd2'), (:'o3', 'd6'), (:'h1', 'd3'), (:'e1', 'd4'), (:'e2', 'd5')) v (u, t);
INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '30 days'
  FROM (VALUES (:'h1', 'f3'), (:'e1', 'f4'), (:'e2', 'f5')) v (u, t);
INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
VALUES (:'tx', :'e1', sha256(convert_to(repeat('a4', 32), 'UTF8')), now() + interval '1 hour');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:'e2', :'tx', '\x01'::bytea, now());
INSERT INTO mfa_recovery_codes (tenant_id, user_id, code_hash) VALUES (:'tx', :'e2', '\x02'::bytea);
INSERT INTO external_identities (tenant_id, user_id, issuer, subject, email_at_link)
VALUES (:'tx', :'e2', 'https://accounts.google.com', 'g-e2', 'e2@omicron.example');
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-') || '/' || CASE WHEN o.result_id IS NULL THEN '-' ELSE 'id' END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- ---------------------------------------------------------------------------
-- The permission (D-03)
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT scope || '|' || delegation_policy || '|' || sensitive FROM app.permission_codes WHERE code = 'users.recovery.manage'),
  'tenant|admin_assignable|true', 'Recover user accounts is a sensitive company permission');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key, grant_kind) FROM app.default_role_permissions
                          WHERE permission_code = 'users.recovery.manage'), 'org_admin:may_assign,org_admin:use',
  'only the Organization admin role holds it by default');
SELECT pg_temp.assert_eq((SELECT string_agg(rp.grant_kind, ',' ORDER BY rp.grant_kind) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
                          WHERE r.tenant_id = :'tx' AND r.key = 'org_admin' AND rp.permission_code = 'users.recovery.manage'), 'may_assign,use',
  'a new company''s admin role has it');
SELECT pg_temp.assert_eq((SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
                          WHERE r.key <> 'org_admin' AND rp.permission_code = 'users.recovery.manage'), 0::bigint, 'no other role has it');
SELECT pg_temp.assert_eq((SELECT string_agg(a || ':' || coalesce(app.account_action_code(a), '-'), ',' ORDER BY a)
                          FROM unnest(ARRAY['change_email', 'reset_authenticator', 'unlink_google']) a),
  'change_email:users.recovery.manage,reset_authenticator:users.recovery.manage,unlink_google:users.recovery.manage',
  'the three recoveries use the new permission (KL-18)');

-- ---------------------------------------------------------------------------
-- Refusals and the shape of a request
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, NULL)', :'e2', 'reset_authenticator'), 'ACB04',
  'users.manage alone does not recover accounts');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, NULL)', :'e1', 'change_email'), '22023', 'an email change needs the address');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e1', 'change_email', '{"email":"no-at-sign"}'), '22023', 'not an address');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e1', 'change_email', '{"email":"a b@omicron.example"}'), '22023', 'no spaces');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e1', 'change_email', '{"email":"n@omicron.example","x":1}'), '22023', 'no other keys');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e1', 'change_email', '{"email":1}'), '22023', 'the address is text');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e1', 'change_email', '{"email":"O2@Omicron.example"}'), '22023',
  'an address another user holds');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e2', 'reset_authenticator', '{"x":1}'), '22023', 'a reset takes no change');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e2', 'unlink_google', '{"x":1}'), '22023', 'an unlink takes no change');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, NULL)', :'e3', 'reset_authenticator'), 'ACB04', 'an invited user is not recovered');
SELECT pg_temp.res(app.admin_request_account_action(:'o1', 'change_email', '{"email":"me@omicron.example"}')) AS self_r \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e1', 'reset_authenticator', NULL)) AS noop_totp \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e1', 'unlink_google', NULL)) AS noop_google \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e1', 'change_email', '{"email":" E1@Omicron.example "}')) AS noop_email \gset
COMMIT;
SELECT pg_temp.assert_eq(:'self_r'::text, 'refused/delegation_self/-', 'nobody recovers their own account');
SELECT pg_temp.assert_eq(:'noop_totp'::text, 'conflict/no_change/-', 'no authenticator to reset');
SELECT pg_temp.assert_eq(:'noop_google'::text, 'conflict/no_change/-', 'no Google account to unlink');
SELECT pg_temp.assert_eq(:'noop_email'::text, 'conflict/no_change/-', 'the address the user already has');

-- ---------------------------------------------------------------------------
-- change_email on an unprotected target: now
-- ---------------------------------------------------------------------------
SELECT credential_epoch AS e1_epoch FROM users WHERE id = :'e1' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e1', 'change_email', '{"email":"  New-E1@omicron.example "}')) AS e1_r \gset
COMMIT;
SELECT pg_temp.assert_eq(:'e1_r'::text, 'done/-/id', 'an unprotected target''s email changes now');
SELECT pg_temp.assert_eq((SELECT email FROM users WHERE id = :'e1'), 'New-E1@omicron.example', 'the trimmed address is set');
SELECT pg_temp.assert_eq((SELECT action || '|' || set_email || '|' || (account_action_request_id IS NULL) || '|' || (baseline_epoch = :e1_epoch)
                          FROM recovery_restrictions WHERE target_user_id = :'e1'), 'change_email|New-E1@omicron.example|true|true',
  'the restriction keeps the address it set (KL-24)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :'e1' AND revoked_at IS NULL), 0::bigint, 'the target''s sessions end');
SELECT pg_temp.assert_eq((SELECT count(*) FROM trusted_devices WHERE user_id = :'e1' AND revoked_at IS NULL), 0::bigint, 'the target''s trusted devices end');
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens WHERE user_id = :'e1' AND used_at IS NULL), 0::bigint,
  'a reset link sent to the old address no longer works');
SELECT pg_temp.assert_eq((SELECT string_agg(action || ':' || coalesce(details ->> 'request_id', '-'), ',' ORDER BY action) FROM audit_events
                          WHERE tenant_id = :'tx' AND entity_id = :'e1' AND action IN ('user.email_changed', 'user.recovery_restricted', 'user.sessions_revoked')),
  'user.email_changed:-,user.recovery_restricted:-', 'audited');
SELECT pg_temp.assert_eq((SELECT actor_user_id FROM audit_events WHERE tenant_id = :'tx' AND entity_id = :'e1' AND action = 'user.email_changed'), :'o1'::uuid,
  'the admin is the actor');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'e1' AND notification_type = 'security.email_changed'), 1::bigint,
  'the person is told, by email at the new address');
SELECT pg_temp.assert_eq((SELECT o.recipient_email || '|' || o.source_kind || '|' || (o.source_id = r.id)
                          FROM app.auth_email_outbox o JOIN recovery_restrictions r ON r.target_user_id = o.user_id
                          WHERE o.user_id = :'e1' AND o.kind = 'email_changed_notice'), 'e1@omicron.example|recovery_restriction|true',
  'and by a notice to the old address');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE recipient_email IS NOT NULL AND kind <> 'email_changed_notice'), 0::bigint,
  'only the old-address notice names its own recipient');
-- The mailer sends the notice to the old address.
DELETE FROM app.auth_email_outbox WHERE kind <> 'email_changed_notice';
SET ROLE acube_mailer;
SELECT kind AS m_kind, recipient_email AS m_to FROM app.mailer_claim_next() \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'m_kind' || '|' || :'m_to', 'email_changed_notice|e1@omicron.example', 'the mailer claims the notice for the old address');

-- KL-24: Step B refuses the address the recovery set even after the user's email moved on.
UPDATE users SET email = 'moved-e1@omicron.example' WHERE id = :'e1';
SELECT pg_temp.assert_eq(app.clearance_email_ok(jsonb_populate_record(NULL::public.clearance_attempts,
         jsonb_build_object('tenant_id', :'tx', 'restriction_ids', (SELECT array_agg(id) FROM recovery_restrictions WHERE target_user_id = :'e1'))),
       'new-e1@OMICRON.example'), false, 'the address set by an immediate change is refused for Step B (KL-24)');
SELECT pg_temp.assert_eq(app.clearance_email_ok(jsonb_populate_record(NULL::public.clearance_attempts,
         jsonb_build_object('tenant_id', :'tx', 'restriction_ids', (SELECT array_agg(id) FROM recovery_restrictions WHERE target_user_id = :'e1'))),
       'fresh-e1@omicron.example'), true, 'a fresh address is accepted');

-- ---------------------------------------------------------------------------
-- reset_authenticator and unlink_google
-- ---------------------------------------------------------------------------
SELECT credential_epoch AS e2_epoch FROM users WHERE id = :'e2' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e2', 'reset_authenticator', NULL)) AS e2_r \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e2', 'unlink_google', NULL)) AS e2_again \gset
COMMIT;
SELECT pg_temp.assert_eq(:'e2_r'::text, 'done/-/id', 'the authenticator is reset now');
SELECT pg_temp.assert_eq(:'e2_again'::text, 'refused/restricted_actor/-', 'the recoverer cannot recover the same account again');
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_totp_factors WHERE user_id = :'e2') + (SELECT count(*) FROM mfa_recovery_codes WHERE user_id = :'e2'), 0::bigint,
  'the authenticator and its recovery codes are removed');
SELECT pg_temp.assert_true((SELECT credential_epoch > :e2_epoch FROM users WHERE id = :'e2'), 'the credential epoch advances');
SELECT pg_temp.assert_eq((SELECT baseline_epoch FROM recovery_restrictions WHERE target_user_id = :'e2'), :e2_epoch::bigint, 'the baseline is taken before the reset');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :'e2' AND revoked_at IS NULL)
                         + (SELECT count(*) FROM trusted_devices WHERE user_id = :'e2' AND revoked_at IS NULL), 0::bigint, 'sessions and devices end');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE entity_id = :'e2' AND action = 'user.authenticator_reset' AND actor_user_id = :'o1'), 1::bigint, 'audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'e2' AND notification_type = 'security.authenticator_reset'), 1::bigint, 'the person is told');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e2', 'unlink_google', NULL)) AS e2_u \gset
COMMIT;
SELECT pg_temp.assert_eq(:'e2_u'::text, 'done/-/id', 'another admin unlinks Google');
SELECT pg_temp.assert_eq((SELECT count(*) FROM external_identities WHERE user_id = :'e2'), 0::bigint, 'the Google account is unlinked');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE entity_id = :'e2' AND action = 'user.google_unlinked' AND actor_user_id = :'o2'), 1::bigint, 'audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'e2' AND notification_type = 'security.google_unlinked'), 1::bigint, 'the person is told');

-- ---------------------------------------------------------------------------
-- A protected target: a second admin approves first
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT (app.admin_request_account_action(:'h1', 'change_email', '{"email":"hr-new@omicron.example"}')).* \gset hq_
COMMIT;
SELECT pg_temp.assert_eq(:'hq_outcome'::text, 'pending', 'a protected target needs a second admin');
SELECT pg_temp.assert_eq((SELECT email FROM users WHERE id = :'h1'), 'h1@omicron.example', 'nothing changes yet');
SELECT pg_temp.assert_eq((SELECT change ->> 'email' FROM account_action_requests WHERE id = :'hq_result_id'), 'hr-new@omicron.example', 'the request keeps the trimmed address');
SELECT target_rights_digest AS hq_dg FROM account_action_requests WHERE id = :'hq_result_id' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT new_email || '|' || may_decide AS hq_list FROM app.list_account_action_requests('pending') WHERE id = :'hq_result_id' \gset
COMMIT;
SELECT pg_temp.assert_eq(:'hq_list'::text, 'hr-new@omicron.example|true', 'the approver sees the address asked for');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'hq_result_id', :'hq_dg')) AS hq_self \gset
COMMIT;
SELECT pg_temp.assert_eq(:'hq_self'::text, 'refused/approver_ineligible/-', 'the requester does not approve');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'hq_result_id', :'hq_dg')) AS hq_ok \gset
COMMIT;
SELECT pg_temp.assert_eq(:'hq_ok'::text, 'done/-/id', 'approved');
SELECT pg_temp.assert_eq((SELECT email FROM users WHERE id = :'h1'), 'hr-new@omicron.example', 'the address changes on approval');
SELECT pg_temp.assert_eq((SELECT set_email || '|' || (account_action_request_id = :'hq_result_id') || '|' || (actor_user_id = :'o1')
                          FROM recovery_restrictions WHERE target_user_id = :'h1'), 'hr-new@omicron.example|true|true', 'the requester is restricted');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :'h1' AND revoked_at IS NULL)
                         + (SELECT count(*) FROM trusted_devices WHERE user_id = :'h1' AND revoked_at IS NULL), 0::bigint, 'sessions and devices end');
SELECT pg_temp.assert_eq((SELECT recipient_email FROM app.auth_email_outbox WHERE user_id = :'h1' AND kind = 'email_changed_notice'), 'h1@omicron.example',
  'the old address is told');
SELECT pg_temp.assert_eq((SELECT details ->> 'request_id' FROM audit_events WHERE entity_id = :'h1' AND action = 'user.email_changed'), :'hq_result_id',
  'the change names its request');
-- An address taken while the request waited: the approval refuses.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT (app.admin_request_account_action(:'o1', 'change_email', '{"email":"race@omicron.example"}')).* \gset rq_
COMMIT;
UPDATE users SET email = 'race@omicron.example' WHERE id = :'e2';
SELECT target_rights_digest AS rq_dg FROM account_action_requests WHERE id = :'rq_result_id' \gset
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
VALUES (:'tx', :'h1', sha256(convert_to(repeat('e3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_approve_account_action(%L, %L)', :'rq_result_id', :'rq_dg'), 'ACB04',
  'HR may not approve a recovery');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d6', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_approve_account_action(%L, %L)', :'rq_result_id', :'rq_dg'), 'ACB04',
  'an address taken while the request waited is refused at approval');
COMMIT;
SELECT pg_temp.assert_eq((SELECT email || '|' || (SELECT status FROM account_action_requests WHERE id = :'rq_result_id') FROM users WHERE id = :'o1'),
  'o1@omicron.example|pending', 'nothing changed');

-- ---------------------------------------------------------------------------
-- KL-19: an administrator ends another user's trusted devices
-- ---------------------------------------------------------------------------
INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '30 days'
  FROM (VALUES (:'e1', 'f6'), (:'e1', 'f7'), (:'e2', 'f8')) v (u, t);
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.admin_revoke_user_devices(uuid)', 'EXECUTE'), true, 'acube_app runs it');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.admin_revoke_user_devices(uuid)', 'EXECUTE'), false, 'acube_auth does not');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
VALUES (:'tx', :'e2', sha256(convert_to(repeat('e5', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e5', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_user_devices(%L)', :'e1'), 'ACB04', 'an employee may not');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_user_devices(:'o1')) AS dv_self \gset
SELECT pg_temp.res(app.admin_revoke_user_devices(:'e1')) AS dv_restricted \gset
COMMIT;
SELECT pg_temp.assert_eq(:'dv_self'::text, 'refused/delegation_self/-', 'not one''s own devices');
SELECT pg_temp.assert_eq(:'dv_restricted'::text, 'refused/restricted_actor/-', 'a restricted actor may not end the target''s devices (11.17)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'user.action_refused' AND entity_id = :'e1'
                          AND details ->> 'reason_code' = 'restricted_actor' AND details ->> 'operation' = 'admin_revoke_user_devices'), 1::bigint,
  'the refusal is recorded');
SELECT pg_temp.assert_eq((SELECT count(*) FROM trusted_devices WHERE user_id = :'e1' AND revoked_at IS NULL), 2::bigint, 'nothing ended');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_user_devices(:'e1')) AS dv_ok \gset
COMMIT;
SELECT pg_temp.assert_eq(:'dv_ok'::text, 'done/-/-', 'another admin ends them');
SELECT pg_temp.assert_eq((SELECT count(*) FROM trusted_devices WHERE user_id = :'e1' AND revoked_at IS NULL)
                         || '|' || (SELECT count(*) FROM trusted_devices WHERE user_id = :'e2' AND revoked_at IS NULL), '0|1', 'only the target''s devices');
SELECT pg_temp.assert_eq((SELECT details ->> 'revoked_count' FROM audit_events WHERE entity_id = :'e1' AND action = 'user.trusted_devices_revoked' AND actor_user_id = :'o2'),
  '2', 'audited with the count');

-- ---------------------------------------------------------------------------
-- No active mailer key: the change is made; no old-address notice is queued (like app.notify).
-- ---------------------------------------------------------------------------
UPDATE app.mailer_keys SET status = 'retired', retired_at = now() WHERE status = 'active';
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
VALUES (:'tx', :'o3', sha256(convert_to(repeat('e6', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d6', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e1', 'change_email', '{"email":"nokey-e1@omicron.example"}')) AS nk_r \gset
COMMIT;
SELECT pg_temp.assert_eq(:'nk_r' || '|' || (SELECT email FROM users WHERE id = :'e1'), 'done/-/id|nokey-e1@omicron.example', 'the change is made without a key');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE user_id = :'e1' AND kind = 'email_changed_notice'), 1::bigint,
  'no further notice is queued without a key (only the earlier one)');

\echo 130_account_recovery done
