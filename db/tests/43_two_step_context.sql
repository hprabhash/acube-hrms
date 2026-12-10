-- S2 W4 migration 00013: app.auth_two_step_context also returns the challenge's user and the
-- authenticator's confirmed_epoch. The API needs both: the user for the TOTP secret's
-- encryption context (D4), and the epoch as the two_step assertion's cv, which
-- auth_complete_two_step requires (design 11.17). Red first: before 00013 the function returns
-- neither. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a8 '''00000000-0000-7000-8000-0000000000a8'''

INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000000a7', :A, 'org_admin', 'Organization admin', true, true);
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:a8, :A, 'admin@tenant-a.example', 'Admin A', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES (:A, :a8, '00000000-0000-7000-8000-0000000000a7', :a8);
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES (:a8, :A, '$argon2id$synthetic-admin');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:a8, :A, decode(repeat('5a', 32), 'hex'), now());

SET ROLE acube_auth;
SELECT challenge_token AS ch FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT user_id::text AS uid, confirmed_epoch AS ep, encode(secret_ciphertext, 'hex') AS sec FROM app.auth_two_step_context(:'ch') \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'uid'::text, :a8::text, 'the context names the challenge''s user');
SELECT pg_temp.assert_eq(:'ep'::bigint, (SELECT confirmed_epoch FROM mfa_totp_factors WHERE user_id = :a8), 'the context carries the confirmed epoch');
SELECT pg_temp.assert_eq(:'sec'::text, repeat('5a', 32), 'the context still carries the secret');

-- The epoch it returns is the one completion accepts.
SET ROLE acube_auth;
SELECT challenge_id AS cid FROM app.auth_two_step_context(:'ch') \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step(:'ch', pg_temp.asrt(:a8, 'totp', :'ep', 'two_step', :'cid' || ':3000'), false, NULL, NULL)),
  1::bigint, 'an assertion with the returned epoch completes the challenge');
-- Unknown and consumed challenges return nothing.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_two_step_context(:'ch')), 0::bigint, 'a consumed challenge has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_two_step_context(repeat('e', 64))), 0::bigint, 'an unknown challenge has no context');
RESET ROLE;

-- A wrong recovery code is audited as auth.two_step_failed with the request ID, and counted
-- once (Gate 1 F2); a right one completes the challenge and is audited as used.
INSERT INTO mfa_recovery_codes (tenant_id, user_id, code_hash) VALUES (:A, :a8, sha256(convert_to('3333dddd3333dddd', 'UTF8')));
UPDATE mfa_totp_factors SET failed_attempts = 0, locked_until = NULL WHERE user_id = :a8;
SET ROLE acube_auth;
SELECT challenge_token AS rc FROM app.auth_sign_in(pg_temp.asrt(:a8, 'password', pg_temp.pw_cv(:a8), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'rc', 'wrong-code-0000', false, NULL, NULL, 'req-rc1')), 0::bigint, 'a wrong recovery code is refused');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'auth.two_step_failed' AND entity_id = :a8 AND request_id = 'req-rc1'), 1::bigint, 'a wrong recovery code is audited');
SELECT pg_temp.assert_eq((SELECT failed_attempts FROM mfa_totp_factors WHERE user_id = :a8), 1, 'a wrong recovery code counts once');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'rc', '3333dddd3333dddd', true, NULL, NULL, 'req-rc2')), 1::bigint, 'a right recovery code completes');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'auth.recovery_code_used' AND entity_id = :a8), 1::bigint, 'the used code is audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_proc WHERE proname = 'auth_complete_two_step_recovery'), 1::bigint, 'one recovery function remains');

-- Only acube_auth may call it.
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_two_step_context(text)', 'EXECUTE')), 'acube_auth', 'only acube_auth runs the two-step context');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_complete_two_step_recovery(text, text, boolean, inet, text, text)', 'EXECUTE')), 'acube_auth', 'only acube_auth completes with a recovery code');
