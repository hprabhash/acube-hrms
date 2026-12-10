-- S2 W5 migration 00015: app.auth_password_reset_context gives acube_auth, for a live reset
-- token only, the company's minimum password length and the account's email, so the API can
-- apply BR-SEC-001 (company minimum; not the email) before setting the password. Red first:
-- before 00015 the function does not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a8 '''00000000-0000-7000-8000-0000000000a8'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:a8, :A, 'reset@tenant-a.example', 'Reset A', 'active');
UPDATE organization_settings SET password_min_length = 16 WHERE tenant_id = :A;
INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at) VALUES
  (:A, :a8, app.token_hash(repeat('a', 64)), now() + interval '30 minutes');
INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, created_at, expires_at, used_at) VALUES
  (:A, :a8, app.token_hash(repeat('b', 64)), now() - interval '1 minute', now() + interval '30 minutes', now());
INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, created_at, expires_at) VALUES
  (:A, :a8, app.token_hash(repeat('c', 64)), now() - interval '2 hours', now() - interval '1 second');

SET ROLE acube_auth;
SELECT min_length AS ml, email AS em FROM app.auth_password_reset_context(repeat('a', 64)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_password_reset_context(repeat('b', 64))), 0::bigint, 'a used token has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_password_reset_context(repeat('c', 64))), 0::bigint, 'an expired token has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_password_reset_context(repeat('d', 64))), 0::bigint, 'an unknown token has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_password_reset_context(NULL)), 0::bigint, 'no token has no context');
RESET ROLE;
SELECT pg_temp.assert_eq(:'ml'::integer, 16, 'the context carries the company minimum');
SELECT pg_temp.assert_eq(:'em'::text, 'reset@tenant-a.example', 'the context carries the account email');

UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :a8;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_password_reset_context(repeat('a', 64))), 0::bigint, 'a disabled user has no context');
RESET ROLE;
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :a8;
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :A;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_password_reset_context(repeat('a', 64))), 0::bigint, 'a suspended company has no context');
RESET ROLE;
-- Reading the context consumes nothing.
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens WHERE used_at IS NULL AND token_hash = app.token_hash(repeat('a', 64))), 1::bigint, 'the token is not consumed');

SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_password_reset_context(text)', 'EXECUTE')), 'acube_auth', 'only acube_auth reads a reset context');
