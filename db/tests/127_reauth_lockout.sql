-- Migration 00105 (D-04, owner 2026-12-20; KL-51, KL-53): a wrong re-authentication in a live
-- session counts toward the sign-in lockout (password) or the authenticator lock (totp), and the
-- failure that reaches a lock revokes every session of the person; both are audited with the
-- person as actor. app_session_fresh says whether the bound session began within N minutes.
-- Turning two-step on queues the mandatory security.two_step_enabled email. Red first: before
-- 00105 none of these functions exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set u '''00000000-0000-7000-8000-0000001271a1'''
\set v '''00000000-0000-7000-8000-0000001271a2'''
\set tokU '''127a127a127a127a127a127a127a127a127a127a127a127a127a127a127a127a'''
\set tokU2 '''127b127b127b127b127b127b127b127b127b127b127b127b127b127b127b127b'''
\set tokV '''127c127c127c127c127c127c127c127c127c127c127c127c127c127c127c127c'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:u, :A, 'reauth-one@tenant-a.example', 'Reauth One', 'active'),
  (:v, :A, 'reauth-two@tenant-a.example', 'Reauth Two', 'active');
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES
  (:u, :A, '$argon2id$synthetic-127-u'), (:v, :A, '$argon2id$synthetic-127-v');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:v, :A, decode(repeat('5a', 32), 'hex'), now());
INSERT INTO sessions (tenant_id, user_id, token_hash, created_at, idle_expires_at, absolute_expires_at) VALUES
  (:A, :u, sha256(convert_to(:tokU, 'UTF8')), now(), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :u, sha256(convert_to(:tokU2, 'UTF8')), now() - interval '11 minutes', now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :v, sha256(convert_to(:tokV, 'UTF8')), now(), now() + interval '1 hour', now() + interval '2 hours');
CREATE FUNCTION pg_temp.live(p_user uuid) RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM sessions WHERE user_id = p_user AND revoked_at IS NULL
$f$;

-- Who may call it: the auth role only.
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_worker', 'acube_platform']) r
  WHERE has_function_privilege(r, 'app.auth_record_reauth_failure(text, text, text)', 'EXECUTE')), 'acube_auth', 'only the auth role records a failure');
SELECT pg_temp.assert_fails($$SELECT app.auth_record_reauth_failure('x', 'sms', NULL)$$, '22023', 'an unknown method is refused');
SELECT pg_temp.assert_eq(app.auth_record_reauth_failure('no-such-session', 'password', NULL), false, 'an unknown session records nothing');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action LIKE 'auth.reauth_%'), 0::bigint, 'and audits nothing');

-- Password: 4 failures count; the fifth (the company's threshold) locks and signs out everywhere.
SELECT pg_temp.assert_eq((SELECT lockout_threshold FROM organization_settings WHERE tenant_id = :A), 5, 'the fixture threshold is 5');
SELECT app.auth_record_reauth_failure(:tokU, 'password', 'req-127-1') FROM generate_series(1, 4);
SELECT pg_temp.assert_eq((SELECT failed_attempts FROM password_credentials WHERE user_id = :u), 4, 'four failures counted');
SELECT pg_temp.assert_eq(pg_temp.live(:u), 2::bigint, 'still signed in');
SELECT pg_temp.assert_eq(app.auth_record_reauth_failure(:tokU, 'password', 'req-127-5'), true, 'the fifth failure locks');
SELECT pg_temp.assert_true((SELECT locked_until > now() FROM password_credentials WHERE user_id = :u), 'password sign-in is locked');
SELECT pg_temp.assert_eq(pg_temp.live(:u), 0::bigint, 'every session of the person is revoked');
SELECT pg_temp.assert_eq(pg_temp.live(:v), 1::bigint, 'another person is untouched');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'auth.reauth_failed' AND actor_type = 'user' AND actor_user_id = :u AND entity_id = :u
  AND details->>'method' = 'password'), 5::bigint, 'each failure is audited with the person as actor');
SELECT pg_temp.assert_eq((SELECT details->>'request_id' FROM audit_events WHERE action = 'auth.reauth_locked' AND entity_id = :u), 'req-127-5', 'the lock is audited once, with its request');
SELECT pg_temp.assert_eq(app.auth_record_reauth_failure(:tokU, 'password', NULL), false, 'a revoked session records nothing more');

-- Authenticator: the company's otp_max_attempts lock the factor and sign out.
SELECT app.auth_record_reauth_failure(:tokV, 'totp', NULL) FROM generate_series(1, (SELECT otp_max_attempts - 1 FROM organization_settings WHERE tenant_id = :A));
SELECT pg_temp.assert_eq(pg_temp.live(:v), 1::bigint, 'below the attempt limit the session stays');
SELECT pg_temp.assert_eq(app.auth_record_reauth_failure(:tokV, 'totp', NULL), true, 'the last allowed failure locks');
SELECT pg_temp.assert_true((SELECT locked_until > now() FROM mfa_totp_factors WHERE user_id = :v), 'the authenticator is locked');
SELECT pg_temp.assert_eq(pg_temp.live(:v), 0::bigint, 'and the person is signed out');

-- app_session_fresh: the bound session's age.
UPDATE password_credentials SET locked_until = NULL, failed_attempts = 0, first_failed_at = NULL WHERE user_id = :u;
UPDATE sessions SET revoked_at = NULL WHERE user_id = :u;
SELECT pg_temp.assert_true(has_function_privilege('acube_app', 'app.app_session_fresh(integer)', 'EXECUTE'), 'the app role checks freshness');
BEGIN;
SELECT 1 FROM app.bind_session(:tokU);
SELECT pg_temp.assert_eq(app.app_session_fresh(10), true, 'a session that began now is fresh');
ROLLBACK;
BEGIN;
SELECT 1 FROM app.bind_session(:tokU2);
SELECT pg_temp.assert_eq(app.app_session_fresh(10), false, 'one that began 11 minutes ago is not');
ROLLBACK;

-- The enrolment email is a mandatory email.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', category, email::text, mandatory::text) FROM app.notification_types
  WHERE notification_type = 'security.two_step_enabled'), 'system true true', 'security.two_step_enabled is a mandatory email');
