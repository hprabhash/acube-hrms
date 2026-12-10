-- S2 W4b migration 00014: app.auth_pending_totp and app.auth_reauth_context give acube_auth,
-- for a live tenant session only, the credential material the API verifies before signing a
-- totp_enrol or reauth assertion (§9.2, owner condition 1). Red first: before 00014 neither
-- function exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set a8 '''00000000-0000-7000-8000-0000000000a8'''
\set b8 '''00000000-0000-7000-8000-0000000000b8'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:a8, :A, 'enrol@tenant-a.example', 'Enrol A', 'active'),
  (:b8, :B, 'enrol@tenant-b.example', 'Enrol B', 'active');
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES
  (:a8, :A, '$argon2id$synthetic-a8'), (:b8, :B, '$argon2id$synthetic-b8');
SELECT token AS sa FROM app.create_session(:A, :a8, false, NULL, NULL, NULL, NULL) \gset
SELECT token AS sb FROM app.create_session(:B, :b8, false, now(), NULL, NULL, NULL) \gset

-- No authenticator: nothing pending, and the reauth context has the password only.
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_pending_totp(:'sa')), 0::bigint, 'no authenticator, nothing pending');
SELECT session_id::text AS rs, user_id::text AS ru, password_hash AS rh, set_epoch AS re, totp_secret_ciphertext IS NULL AS no_totp
  FROM app.auth_reauth_context(:'sa') \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'rs'::text, (SELECT id::text FROM sessions WHERE token_hash = app.token_hash(:'sa')), 'the context names the session');
SELECT pg_temp.assert_eq(:'ru'::text, :a8::text, 'the context names the session''s user');
SELECT pg_temp.assert_eq(:'rh'::text, '$argon2id$synthetic-a8', 'the context carries the password hash');
SELECT pg_temp.assert_eq(:'re'::bigint, (SELECT set_epoch FROM password_credentials WHERE user_id = :a8), 'the context carries the password version');
SELECT pg_temp.assert_eq(:'no_totp'::boolean, true, 'no confirmed authenticator in the context');

-- A pending authenticator is returned to its own session only; once confirmed it is no longer
-- pending and appears in the reauth context with its version.
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext) VALUES (:a8, :A, decode(repeat('6b', 32), 'hex'));
SET ROLE acube_auth;
SELECT user_id::text AS pu, encode(secret_ciphertext, 'hex') AS pc FROM app.auth_pending_totp(:'sa') \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_pending_totp(:'sb')), 0::bigint, 'another user''s pending authenticator is not returned');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_reauth_context(:'sa') WHERE totp_secret_ciphertext IS NULL), 1::bigint, 'a pending authenticator is not a reauth factor');
RESET ROLE;
SELECT pg_temp.assert_eq(:'pu'::text, :a8::text, 'the pending row names its user');
SELECT pg_temp.assert_eq(:'pc'::text, repeat('6b', 32), 'the pending row carries its ciphertext');
UPDATE mfa_totp_factors SET confirmed_at = now() WHERE user_id = :a8;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_pending_totp(:'sa')), 0::bigint, 'a confirmed authenticator is not pending');
SELECT encode(totp_secret_ciphertext, 'hex') AS tc, totp_confirmed_epoch AS te FROM app.auth_reauth_context(:'sa') \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'tc'::text, repeat('6b', 32), 'the reauth context carries the authenticator');
SELECT pg_temp.assert_eq(:'te'::bigint, (SELECT confirmed_epoch FROM mfa_totp_factors WHERE user_id = :a8), 'the reauth context carries its version');

-- Unknown, revoked and expired sessions, a disabled user and a suspended company: nothing.
SELECT token AS sr FROM app.create_session(:A, :a8, false, NULL, NULL, NULL, NULL) \gset
SELECT token AS se FROM app.create_session(:A, :a8, false, NULL, NULL, NULL, NULL) \gset
UPDATE sessions SET revoked_at = now() WHERE token_hash = app.token_hash(:'sr');
UPDATE sessions SET idle_expires_at = now() - interval '1 second' WHERE token_hash = app.token_hash(:'se');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_reauth_context(repeat('e', 64))), 0::bigint, 'an unknown session has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_reauth_context(:'sr')), 0::bigint, 'a revoked session has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_reauth_context(:'se')), 0::bigint, 'an expired session has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_reauth_context(NULL)), 0::bigint, 'no token has no context');
RESET ROLE;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :b8;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_reauth_context(:'sb')), 0::bigint, 'a disabled user has no context');
RESET ROLE;
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :A;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_reauth_context(:'sa')), 0::bigint, 'a suspended company has no context');
RESET ROLE;

-- Only acube_auth may call them; the session lookup is internal.
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_pending_totp(text)', 'EXECUTE')), 'acube_auth', 'only acube_auth reads a pending authenticator');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_reauth_context(text)', 'EXECUTE')), 'acube_auth', 'only acube_auth reads the reauth context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.find_live_session(text)', 'EXECUTE')), 0::bigint, 'no runtime role calls the session lookup directly');
