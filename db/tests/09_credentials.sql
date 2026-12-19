-- Prompt 06 design sections 8, 11.1, 11.2, 11.6: credential protection.
-- P14 (acube_app cannot change other users' credentials; self-service works),
-- P15 (admin function permission), P16 (two-step through acube_auth), P17
-- (invitations and resets), P22 (employee links, reauth, TOTP step reuse, audit actor).
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set a8 '''00000000-0000-7000-8000-0000000000a8'''
\set e2 '''00000000-0000-7000-8000-0000000000e2'''
\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set hash2 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gy'''

-- Tenant A administrator a8 (privileged role, enrolled authenticator, recovery codes, a session).
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000000a7', :A, 'org_admin', 'Organization admin', true, true);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000000a7', 'users.manage', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:a8, :A, 'admin@tenant-a.example', 'Admin A', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES (:A, :a8, '00000000-0000-7000-8000-0000000000a7', :a8);
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES (:a8, :A, '$argon2id$synthetic-admin');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:a8, :A, decode(repeat('5a', 32), 'hex'), now());
INSERT INTO mfa_recovery_codes (tenant_id, user_id, code_hash)
  SELECT :A, :a8, sha256(convert_to(c, 'UTF8')) FROM unnest(ARRAY['0000aaaa0000aaaa', '1111bbbb1111bbbb', '2222cccc2222cccc']) c;
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-0000000000a9', :A, :a8, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
INSERT INTO trusted_devices (id, tenant_id, user_id, token_hash, expires_at) VALUES
  ('00000000-0000-7000-8000-0000000000d8', :A, :a8, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '10 days'),
  ('00000000-0000-7000-8000-0000000000d1', :A, :a1, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '10 days');

-- Credential versions: every credential write advances the user's epoch; versions never decrease.
SELECT pg_temp.assert_true((SELECT confirmed_epoch FROM mfa_totp_factors WHERE user_id = :a8) > (SELECT set_epoch FROM password_credentials WHERE user_id = :a8), 'TOTP confirmation advanced the epoch');
SELECT pg_temp.assert_fails($$UPDATE users SET credential_epoch = 0 WHERE id = '00000000-0000-7000-8000-0000000000a8'$$, 'ACB05', 'epoch decrease');
SELECT pg_temp.assert_fails($$UPDATE password_credentials SET set_epoch = 0 WHERE user_id = '00000000-0000-7000-8000-0000000000a8'$$, 'ACB05', 'set_epoch decrease');
CREATE TEMP TABLE e AS SELECT set_epoch FROM password_credentials WHERE user_id = :a8;
UPDATE password_credentials SET password_hash = '$argon2id$synthetic-admin' WHERE user_id = :a8;
SELECT pg_temp.assert_true((SELECT set_epoch FROM password_credentials WHERE user_id = :a8) > (SELECT set_epoch FROM e), 'an identical password write advances the epoch');
-- D10 fires only when the hash actually changes; force a change and check revocation.
UPDATE password_credentials SET password_hash = '$argon2id$synthetic-admin-changed' WHERE user_id = :a8;
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :a8 AND revoked_at IS NULL), 0::bigint, 'D10 revokes sessions');
SELECT pg_temp.assert_eq((SELECT count(*) FROM trusted_devices WHERE user_id = :a8 AND revoked_at IS NULL), 0::bigint, 'D10 revokes trusted devices');
UPDATE sessions SET revoked_at = NULL WHERE user_id = :a8;
UPDATE trusted_devices SET revoked_at = NULL WHERE user_id = :a8;
-- A used recovery code cannot be reused or changed.
UPDATE mfa_recovery_codes SET used_at = now() WHERE code_hash = sha256(convert_to('2222cccc2222cccc', 'UTF8'));
SELECT pg_temp.assert_fails($$UPDATE mfa_recovery_codes SET used_at = NULL WHERE used_at IS NOT NULL$$, 'ACB05', 'recovery code marked unused');

-- P14: an ordinary employee bound in company A cannot touch the admin's credentials
-- (attack baseline 2 to 10, plus the design's extra cases).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT pg_temp.assert_blocked($$UPDATE sessions SET user_id = '00000000-0000-7000-8000-0000000000a8', mfa_verified_at = now() WHERE id = '00000000-0000-7000-8000-0000000000a6'$$, 'repoint own session to the admin');
SELECT pg_temp.assert_blocked($$UPDATE sessions SET mfa_verified_at = now() WHERE id = '00000000-0000-7000-8000-0000000000a6'$$, 'mark own session two-step verified');
SELECT pg_temp.assert_blocked($$UPDATE sessions SET token_hash = sha256('attacker'::bytea) WHERE id = '00000000-0000-7000-8000-0000000000a9'$$, 'replace the admin session token hash');
SELECT pg_temp.assert_blocked($$UPDATE password_credentials SET password_hash = '$argon2id$attacker' WHERE user_id = '00000000-0000-7000-8000-0000000000a8'$$, 'replace the admin password hash');
SELECT pg_temp.assert_blocked($$INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', sha256('reset'::bytea), now() + interval '1 hour')$$, 'plant a reset token');
SELECT pg_temp.assert_blocked($$INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', sha256('device'::bytea), now() + interval '30 days')$$, 'insert a trusted device for the admin');
SELECT pg_temp.assert_blocked($$UPDATE trusted_devices SET expires_at = now() + interval '1 year'$$, 'extend a trusted device');
SELECT pg_temp.assert_blocked($$UPDATE trusted_devices SET user_id = '00000000-0000-7000-8000-0000000000a1' WHERE id = '00000000-0000-7000-8000-0000000000d8'$$, 'repoint a trusted device');
SELECT pg_temp.assert_blocked($$DELETE FROM mfa_totp_factors WHERE user_id = '00000000-0000-7000-8000-0000000000a8'$$, 'clear the admin authenticator');
SELECT pg_temp.assert_blocked($$UPDATE mfa_totp_factors SET confirmed_at = now()$$, 'confirm an authenticator directly');
SELECT pg_temp.assert_blocked($$UPDATE mfa_recovery_codes SET used_at = NULL$$, 'mark a recovery code unused');
SELECT pg_temp.assert_blocked($$INSERT INTO external_identities (tenant_id, user_id, issuer, subject) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', 'https://accounts.google.com', 'attacker-subject')$$, 'link Google to the admin');
SELECT pg_temp.assert_blocked($$UPDATE users SET email = 'attacker@tenant-a.example' WHERE id = '00000000-0000-7000-8000-0000000000a8'$$, 'change the admin email');
SELECT pg_temp.assert_blocked($$UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = '00000000-0000-7000-8000-0000000000a8'$$, 'change the admin status');
SELECT pg_temp.assert_blocked($$INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-0000000000a7')$$, 'grant oneself the admin role');
SELECT pg_temp.assert_blocked($$INSERT INTO role_permissions (tenant_id, role_id, permission_code) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a7', 'payroll.manage')$$, 'add a permission to a role');
SELECT pg_temp.assert_blocked($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type) VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a8', 'employee.bank_accounts_viewed', 'user')$$, 'audit as another actor');
SELECT pg_temp.assert_blocked($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type) VALUES ('00000000-0000-7000-8000-00000000000a', 'system', NULL, 'employee.bank_accounts_viewed', 'user')$$, 'audit with no actor');
SELECT pg_temp.assert_blocked($$UPDATE employees SET user_id = NULL WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, 'repoint employees.user_id');
SELECT pg_temp.assert_blocked($$UPDATE employees SET employee_code = 'ATS-000099' WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, 'change an employee code');
-- Secrets are unreadable, and other users' credential rows are invisible.
SELECT pg_temp.assert_fails('SELECT token_hash FROM sessions', '42501', 'read session token hashes');
SELECT pg_temp.assert_fails('SELECT password_hash FROM password_credentials', '42501', 'read password hashes');
SELECT pg_temp.assert_fails('SELECT secret_ciphertext FROM mfa_totp_factors', '42501', 'read TOTP secrets');
SELECT pg_temp.assert_fails('SELECT code_hash FROM mfa_recovery_codes', '42501', 'read recovery code hashes');
SELECT pg_temp.assert_fails('SELECT token_hash FROM invitations', '42501', 'read invitation token hashes');
SELECT pg_temp.assert_fails('SELECT token_hash FROM trusted_devices', '42501', 'read trusted device token hashes');
SELECT pg_temp.assert_fails('SELECT * FROM two_step_challenges', '42501', 'read two-step challenges');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = '00000000-0000-7000-8000-0000000000a8'), 0::bigint, 'see the admin session row');
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_totp_factors), 0::bigint, 'see the admin authenticator row');
-- Internal functions are not callable.
SELECT pg_temp.assert_fails($$SELECT app.bump_credential_epoch('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8')$$, '42501', 'call bump_credential_epoch');
SELECT pg_temp.assert_fails($$SELECT app.create_session('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', false, now(), NULL, NULL)$$, '42501', 'call create_session');
SELECT pg_temp.assert_fails($$SELECT app.write_audit('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a8', 'x', 'user', NULL)$$, '42501', 'call write_audit');
-- P15: admin functions check the permission in the database.
SELECT pg_temp.assert_fails($$SELECT app.admin_revoke_user_sessions('00000000-0000-7000-8000-0000000000a8')$$, 'ACB04', 'revoke sessions without users.manage');
-- A legitimate own-actor audit event is accepted.
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type) VALUES (:A, 'user', :a1, 'employee.bank_accounts_viewed', 'employee');
COMMIT;
SELECT pg_temp.assert_true((SELECT revoked_at IS NULL AND mfa_verified_at IS NULL FROM sessions WHERE id = '00000000-0000-7000-8000-0000000000a6'), 'own session unchanged');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles WHERE user_id = :a1), 0::bigint, 'self-granted role');

-- P15: with the permission, inside the company only.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('9', 64));
SELECT pg_temp.assert_fails($$SELECT app.admin_revoke_user_sessions('00000000-0000-7000-8000-0000000000b1')$$, 'ACB04', 'revoke sessions of another company''s user');
-- 00009 D2: the function returns app.action_outcome; the count moved to the audit row.
SELECT pg_temp.assert_eq((app.admin_revoke_user_sessions(:a1)).outcome, 'done', 'admin revokes a user''s sessions');
-- 00023: the audit log is read only with an all-branch audit.view grant, so read back as the owner.
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT details FROM audit_events WHERE action = 'user.sessions_revoked' AND entity_id = :a1 ORDER BY id DESC LIMIT 1),
  '{"count": 1}'::jsonb, 'one session revoked');
ROLLBACK;

-- Self-service (P14 positive). Rotation.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT app.app_rotate_session() AS tok1 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(repeat('a', 64))), 0::bigint, 'old token after rotation');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT session_id AS sid1 FROM app.bind_session(:'tok1') \gset
COMMIT;

-- Change password: refused without reauth, with reauth for another session or user, with a stale cv.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(:'tok1');
SELECT pg_temp.assert_eq(app.app_change_password(:hash1, NULL), NULL::text, 'change password without reauth');
SELECT pg_temp.assert_eq(app.app_change_password(:hash1, pg_temp.asrt(:a1, 'password', pg_temp.pw_cv(:a1), 'reauth', '00000000-0000-7000-8000-0000000000a9')), NULL::text, 'reauth for another session');
SELECT pg_temp.assert_eq(app.app_change_password(:hash1, pg_temp.asrt(:a1, 'password', '0', 'reauth', :'sid1')), NULL::text, 'reauth with a stale credential version');
SELECT pg_temp.assert_eq(app.app_change_password(:hash1, pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'reauth', :'sid1')), NULL::text, 'reauth for another user');
SELECT pg_temp.assert_eq(app.app_change_password('plaintext', pg_temp.asrt(:a1, 'password', pg_temp.pw_cv(:a1), 'reauth', :'sid1')), NULL::text, 'malformed password hash');
COMMIT;
CREATE TEMP TABLE before_pw AS SELECT set_epoch, (SELECT credential_epoch FROM users WHERE id = :a1) AS ce FROM password_credentials WHERE user_id = :a1;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(:'tok1');
SELECT app.app_change_password(:hash1, pg_temp.asrt(:a1, 'password', pg_temp.pw_cv(:a1), 'reauth', :'sid1')) AS tok2 \gset
COMMIT;
SELECT pg_temp.assert_true(:'tok2' ~ '^[0-9a-f]{64}$', 'password change returns a new session token');
SELECT pg_temp.assert_true((SELECT p.set_epoch > b.set_epoch AND u.credential_epoch > b.ce FROM password_credentials p, users u, before_pw b WHERE p.user_id = :a1 AND u.id = :a1), 'password change advances the versions');
SELECT pg_temp.assert_eq((SELECT revoked_at IS NOT NULL FROM trusted_devices WHERE id = '00000000-0000-7000-8000-0000000000d1'), true, 'password change revokes trusted devices');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(:'tok1')), 0::bigint, 'old session after password change');
ROLLBACK;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'auth.password_changed' AND actor_user_id = :a1), 1::bigint, 'password change audited');

-- TOTP enrolment and confirmation; recovery codes; step reuse; removal.
-- a1 also holds another, unverified session: confirmation must revoke it (11.6).
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-0000000000e3', :A, :a1, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
BEGIN; SET LOCAL ROLE acube_app;
SELECT session_id AS sid2 FROM app.bind_session(:'tok2') \gset
SELECT app.app_start_totp_enrolment(decode(repeat('6b', 32), 'hex'));
SELECT pg_temp.assert_eq(app.app_confirm_totp_enrolment(pg_temp.asrt(:a1, 'totp', '-', 'totp_enrol', encode(sha256(decode(repeat('6c', 32), 'hex')), 'hex') || ':1000')), NULL::text[], 'confirm with the wrong secret context');
SELECT pg_temp.assert_eq(cardinality(app.app_confirm_totp_enrolment(pg_temp.asrt(:a1, 'totp', '-', 'totp_enrol', encode(sha256(decode(repeat('6b', 32), 'hex')), 'hex') || ':1000'))), 10, 'confirmation returns 10 recovery codes');
COMMIT;
SELECT pg_temp.assert_true((SELECT mfa_verified_at IS NOT NULL FROM sessions WHERE id = :'sid2'), 'confirmation verifies the session');
SELECT pg_temp.assert_true((SELECT revoked_at IS NOT NULL FROM sessions WHERE id = '00000000-0000-7000-8000-0000000000e3'), 'confirmation revokes the other unverified session');
SELECT pg_temp.assert_true((SELECT revoked_at IS NULL FROM sessions WHERE id = :'sid2'), 'confirmation keeps the confirming session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_recovery_codes WHERE user_id = :a1 AND used_at IS NULL), 10::bigint, 'recovery codes stored');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(:'tok2');
SELECT pg_temp.assert_eq(cardinality(app.app_regenerate_recovery_codes()), 10, 'regenerate recovery codes');
-- TOTP step reuse (step 1000 was used at confirmation).
SELECT pg_temp.assert_eq(app.app_remove_totp(pg_temp.asrt(:a1, 'totp', pg_temp.totp_cv(:a1), 'reauth', :'sid2' || ':1000')), false, 'remove two-step with a reused TOTP step');
SELECT pg_temp.assert_eq(app.app_remove_totp(NULL), false, 'remove two-step without reauth');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_recovery_codes WHERE user_id = :a1), 10::bigint, 'old codes replaced');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(:'tok2');
SELECT pg_temp.assert_eq(app.app_remove_totp(pg_temp.asrt(:a1, 'totp', pg_temp.totp_cv(:a1), 'reauth', :'sid2' || ':1001')), true, 'remove two-step with a fresh TOTP reauth');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_totp_factors WHERE user_id = :a1), 0::bigint, 'authenticator removed');

-- Link Google, forget a device, sign out. (00106, D-36b: Tenant A lists its own domain.)
UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example}' WHERE tenant_id = :A;
INSERT INTO trusted_devices (id, tenant_id, user_id, token_hash, expires_at) VALUES
  ('00000000-0000-7000-8000-0000000000d2', :A, :a1, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '10 days');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(:'tok2');
SELECT pg_temp.assert_eq(app.app_link_google('https://accounts.google.com', 'google-subject-b', 'asha@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:a1, 'google', '-', 'link_google', pg_temp.gctx('https://accounts.google.com', 'google-subject-b'))), false, 'link an identity linked to someone else');
SELECT pg_temp.assert_eq(app.app_link_google('https://accounts.google.com', 'google-subject-a', 'asha@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:a1, 'google', '-', 'link_google', pg_temp.gctx('https://accounts.google.com', 'other-subject'))), false, 'link with an assertion for another identity');
SELECT pg_temp.assert_eq(app.app_link_google('https://accounts.google.com', 'google-subject-a', 'asha@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:a1, 'google', '-', 'link_google', pg_temp.gctx('https://accounts.google.com', 'google-subject-a'))), true, 'link Google');
SELECT app.app_forget_trusted_device('00000000-0000-7000-8000-0000000000d2');
SELECT app.app_forget_trusted_device('00000000-0000-7000-8000-0000000000d8');
SELECT app.app_sign_out();
COMMIT;
SELECT pg_temp.assert_eq((SELECT user_id FROM external_identities WHERE subject = 'google-subject-a'), :a1::uuid, 'Google identity linked');
SELECT pg_temp.assert_true((SELECT revoked_at IS NOT NULL FROM trusted_devices WHERE id = '00000000-0000-7000-8000-0000000000d2'), 'own device forgotten');
SELECT pg_temp.assert_true((SELECT revoked_at IS NULL FROM trusted_devices WHERE id = '00000000-0000-7000-8000-0000000000d8'), 'another user''s device forgotten');
SELECT pg_temp.assert_true((SELECT revoked_at IS NOT NULL FROM sessions WHERE id = :'sid2'), 'signed out');

-- P16: two-step cannot be skipped through acube_auth (administrator a8, enrolled).
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), true, NULL, NULL, NULL)), 0::bigint, 'keep me signed in for a privileged user');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', '0', 'sign_in', '-'), false, NULL, NULL, NULL)), 0::bigint, 'sign-in with a stale credential version');
SELECT pg_temp.assert_eq((SELECT outcome || ' ' || (session_token IS NULL)::text FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, repeat('7', 64), NULL, NULL)),
  'two_step_required true', 'another user''s trusted device gives a challenge');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL)),
  'two_step_required', 'enrolled user without a device gets a challenge');
SELECT outcome || ' ' || two_step_verified::text AS dev FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, repeat('8', 64), NULL, NULL) \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'dev'::text, 'session true', 'valid trusted device gives a verified session');
UPDATE trusted_devices SET revoked_at = now() WHERE id = '00000000-0000-7000-8000-0000000000d8';
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT outcome FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, repeat('8', 64), NULL, NULL)), 'two_step_required', 'revoked trusted device');
SELECT challenge_token AS ch1 FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT challenge_token AS ch2 FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT challenge_id AS ch1id FROM app.auth_two_step_context(:'ch1') \gset
SELECT challenge_id AS ch2id FROM app.auth_two_step_context(:'ch2') \gset
-- Completion with another challenge's assertion, a stale TOTP version, then success.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step(:'ch1', pg_temp.asrt(:a8, 'totp', pg_temp.totp_cv(:a8), 'two_step', :'ch2id' || ':2000'), false, NULL, NULL)), 0::bigint, 'assertion for another challenge');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step(:'ch1', pg_temp.asrt(:a8, 'totp', '0', 'two_step', :'ch1id' || ':2000'), false, NULL, NULL)), 0::bigint, 'stale TOTP version');
SELECT session_token AS s8, trusted_device_token AS d8 FROM app.auth_complete_two_step(:'ch1', pg_temp.asrt(:a8, 'totp', pg_temp.totp_cv(:a8), 'two_step', :'ch1id' || ':2000'), true, NULL, NULL) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step(:'ch1', pg_temp.asrt(:a8, 'totp', pg_temp.totp_cv(:a8), 'two_step', :'ch1id' || ':2001'), false, NULL, NULL)), 0::bigint, 'consumed challenge');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step(:'ch2', pg_temp.asrt(:a8, 'totp', pg_temp.totp_cv(:a8), 'two_step', :'ch2id' || ':2000'), false, NULL, NULL)), 0::bigint, 'reused TOTP step on another challenge');
RESET ROLE;
SELECT pg_temp.assert_true(:'s8' ~ '^[0-9a-f]{64}$' AND :'d8' ~ '^[0-9a-f]{64}$', 'two-step completion gives a session and a trusted device');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true((SELECT mfa_verified_at IS NOT NULL FROM app.bind_session(:'s8')), 'two-step session is verified');
ROLLBACK;
-- An expired challenge.
UPDATE two_step_challenges SET created_at = now() - interval '1 hour', expires_at = now() - interval '1 minute' WHERE id = :'ch2id';
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step(:'ch2', pg_temp.asrt(:a8, 'totp', pg_temp.totp_cv(:a8), 'two_step', :'ch2id' || ':2100'), false, NULL, NULL)), 0::bigint, 'expired challenge');
-- A credential change between sign-in and completion invalidates the challenge (Step A).
SELECT challenge_token AS ch3 FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT challenge_id AS ch3id FROM app.auth_two_step_context(:'ch3') \gset
RESET ROLE;
UPDATE password_credentials SET password_hash = '$argon2id$synthetic-admin-2' WHERE user_id = :a8;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step(:'ch3', pg_temp.asrt(:a8, 'totp', pg_temp.totp_cv(:a8), 'two_step', :'ch3id' || ':2200'), false, NULL, NULL)), 0::bigint, 'challenge after a password change');
-- Recovery codes: brute force locks the factor; a valid code is then refused; a code works once.
SELECT challenge_token AS ch4 FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch4', 'ffffffffffffffff', false, NULL, NULL);
SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch4', 'eeeeeeeeeeeeeeee', false, NULL, NULL);
SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch4', 'dddddddddddddddd', false, NULL, NULL);
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch4', '0000aaaa0000aaaa', false, NULL, NULL)), 0::bigint, 'valid recovery code while locked');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT locked_until > now() FROM mfa_totp_factors WHERE user_id = :a8), 'recovery-code brute force locks the factor');
UPDATE mfa_totp_factors SET locked_until = now() - interval '1 second' WHERE user_id = :a8;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch4', '0000aaaa0000aaaa', false, NULL, NULL)), 1::bigint, 'valid recovery code');
SELECT challenge_token AS ch5 FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch5', '0000aaaa0000aaaa', false, NULL, NULL)), 0::bigint, 'recovery code reused');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch5', '2222cccc2222cccc', false, NULL, NULL)), 0::bigint, 'used recovery code');
-- Step A on the recovery path (defence in depth): if the sign-in version changed without the
-- epoch trigger revoking the challenge, a valid recovery code is still refused. The
-- superuser skips the triggers with session_replication_role to create that state.
SELECT challenge_token AS ch6 FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
RESET ROLE;
SET session_replication_role = replica;
UPDATE password_credentials SET set_epoch = set_epoch + 1 WHERE user_id = :a8;
SET session_replication_role = origin;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch6', '1111bbbb1111bbbb', false, NULL, NULL)), 0::bigint, 'recovery code after the sign-in version changed');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT used_at IS NULL FROM mfa_recovery_codes WHERE code_hash = sha256(convert_to('1111bbbb1111bbbb', 'UTF8'))), 'refused recovery code stays unused');
-- Un-confirming an authenticator is a removal: it advances the epoch (11.17).
SELECT credential_epoch AS ep8 FROM users WHERE id = :a8 \gset
BEGIN;
UPDATE mfa_totp_factors SET confirmed_at = NULL WHERE user_id = :a8;
SELECT pg_temp.assert_true((SELECT credential_epoch > :ep8 FROM users WHERE id = :a8), 'un-confirming an authenticator advances the epoch');
ROLLBACK;
SET ROLE acube_auth;
-- Sign-in failures count and lock (BR-SEC-001 threshold 5).
SELECT app.auth_record_sign_in_failure(:a1) FROM generate_series(1, 5);
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_sign_in(pg_temp.asrt(:a1, 'password', pg_temp.pw_cv(:a1), 'sign_in', '-'), false, NULL, NULL, NULL)), 0::bigint, 'sign-in while locked');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT locked_until > now() FROM password_credentials WHERE user_id = :a1), 'five failures lock the account');
UPDATE password_credentials SET locked_until = NULL, failed_attempts = 0, first_failed_at = NULL WHERE user_id = :a1;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT outcome || ' ' || two_step_verified::text || ' ' || enrolment_required::text FROM app.auth_sign_in(pg_temp.asrt(:a1, 'password', pg_temp.pw_cv(:a1), 'sign_in', '-'), false, NULL, NULL, NULL)),
  'session false false', 'non-enrolled ordinary user gets an unverified session');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.auth_sign_in(pg_temp.asrt(:a1, 'google', pg_temp.google_cv(:a1), 'sign_in', '-'), false, NULL, NULL, NULL)), 'session', 'Google sign-in');
RESET ROLE;

-- P17: invitations and resets.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000e1', :A, 'invitee1@tenant-a.example', 'Invitee One', 'invited'),
  ('00000000-0000-7000-8000-0000000000e2', :A, 'invitee2@tenant-a.example', 'Invitee Two', 'invited'),
  ('00000000-0000-7000-8000-0000000000e3', :A, 'invitee3@tenant-a.example', 'Invitee Three', 'invited');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES ('00000000-0000-7000-8000-0000000000e3', :A, decode(repeat('5b', 32), 'hex'), now());
INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  SELECT :A, u, sha256(convert_to(t, 'UTF8')), :a8, now() + interval '1 day'
    FROM (VALUES ('00000000-0000-7000-8000-0000000000e1'::uuid, repeat('e1', 32)), ('00000000-0000-7000-8000-0000000000e2'::uuid, repeat('e2', 32)),
                 ('00000000-0000-7000-8000-0000000000e3'::uuid, repeat('e3', 32)), (:a1::uuid, repeat('ea', 32))) v(u, t);
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT email FROM app.auth_inspect_invitation(repeat('e1', 32))), 'invitee1@tenant-a.example', 'inspect an invitation');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_inspect_invitation(repeat('ea', 32))), 0::bigint, 'invitation for an active user');
SELECT pg_temp.assert_eq(app.auth_accept_invitation(repeat('ea', 32), :hash2, NULL, NULL), NULL::text, 'accept an invitation for an active user');
SELECT pg_temp.assert_eq(app.auth_accept_invitation(repeat('e3', 32), :hash2, NULL, NULL), NULL::text, 'accept for a user with a confirmed authenticator');
SELECT pg_temp.assert_true(app.auth_accept_invitation(repeat('e1', 32), :hash2, NULL, NULL) ~ '^[0-9a-f]{64}$', 'accept with a password');
SELECT pg_temp.assert_eq(app.auth_accept_invitation(repeat('e1', 32), :hash2, NULL, NULL), NULL::text, 'accept twice');
SELECT pg_temp.assert_eq(app.auth_accept_invitation_google(repeat('e2', 32), 'https://accounts.google.com', 'google-subject-e2', 'invitee2@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:a1, 'google', '-', 'link_google', pg_temp.gctx('https://accounts.google.com', 'google-subject-e2')), NULL, NULL), NULL::text, 'Google acceptance with an assertion for another user');
SELECT pg_temp.assert_eq(app.auth_accept_invitation_google(repeat('e2', 32), 'https://accounts.google.com', 'google-subject-e2', 'invitee2@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:e2, 'google', '-', 'link_google', pg_temp.gctx('https://accounts.google.com', 'other')), NULL, NULL), NULL::text, 'Google acceptance with an assertion for another identity');
SELECT pg_temp.assert_true(app.auth_accept_invitation_google(repeat('e2', 32), 'https://accounts.google.com', 'google-subject-e2', 'invitee2@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:e2, 'google', '-', 'link_google', pg_temp.gctx('https://accounts.google.com', 'google-subject-e2')), NULL, NULL) ~ '^[0-9a-f]{64}$', 'accept with Google');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT string_agg(status, ',' ORDER BY email) FROM users WHERE id IN ('00000000-0000-7000-8000-0000000000e1', '00000000-0000-7000-8000-0000000000e2', '00000000-0000-7000-8000-0000000000e3')),
  'active,active,invited', 'accepted users are active');
-- A password reset revokes sessions and trusted devices and creates no session.
INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at) VALUES (:A, :a1, sha256(convert_to(repeat('fa', 32), 'UTF8')), now() + interval '1 hour');
INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at) VALUES (:A, :a1, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '10 days');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq(app.auth_confirm_password_reset(encode(sha256(convert_to(repeat('fa', 32), 'UTF8')), 'hex'), :hash1), false, 'reset with the stored hash as token');
SELECT pg_temp.assert_eq(app.auth_confirm_password_reset(repeat('fa', 32), :hash1), true, 'password reset');
SELECT pg_temp.assert_eq(app.auth_confirm_password_reset(repeat('fa', 32), :hash2), false, 'reset token reused');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :a1 AND revoked_at IS NULL), 0::bigint, 'reset revokes sessions');
SELECT pg_temp.assert_eq((SELECT count(*) FROM trusted_devices WHERE user_id = :a1 AND revoked_at IS NULL), 0::bigint, 'reset revokes trusted devices');
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :a1;
INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at) VALUES (:A, :a1, sha256(convert_to(repeat('fb', 32), 'UTF8')), now() + interval '1 hour');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq(app.auth_confirm_password_reset(repeat('fb', 32), :hash2), false, 'reset for a disabled account');
RESET ROLE;
