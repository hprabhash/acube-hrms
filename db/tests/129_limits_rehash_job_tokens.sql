-- Z-04 (2026-12-20), migration 00107. Red first: before 00107, app.auth_rehash_password does not
-- exist and app.bind_job takes no job id. Synthetic data only.
\set A '\'00000000-0000-7000-8000-00000000000a\''
\set a1 '\'00000000-0000-7000-8000-0000000000a1\''

-- 1. KL-46: a stronger hash of the same password, stored after a password sign-in.
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_rehash_password(app.assertion, text)', 'EXECUTE')), 'acube_auth', 'only the auth role stores a rehash');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
   WHERE has_table_privilege(r, 'app.password_rehash_marks', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), NULL::text, 'no runtime role touches the rehash marks');

INSERT INTO app.security_parameters (key, value, approved_on, approval)
VALUES ('assertion_max_seconds', 60, '2026-12-10', 'Owner approval A6 (test copy)') ON CONFLICT (key) DO NOTHING;
INSERT INTO app.assertion_keys (kid, secret, status) VALUES ('z04', decode(repeat('5a', 32), 'hex'), 'verify_only') ON CONFLICT (kid) DO NOTHING;
-- pg_temp.signed: an assertion for a1, signed as the API would.
CREATE FUNCTION pg_temp.signed(p_purpose text, p_ctx text, p_cv text, p_amr text DEFAULT 'password') RETURNS app.assertion
LANGUAGE plpgsql AS $$
DECLARE a app.assertion; now_s bigint := floor(extract(epoch FROM clock_timestamp()))::bigint;
BEGIN
  a := ROW(1, 'z04', gen_random_uuid(), '00000000-0000-7000-8000-0000000000a1'::uuid, p_amr, p_cv, 'acube-db', p_purpose, p_ctx, now_s, now_s + 60, NULL)::app.assertion;
  a.mac := ext.hmac(convert_to(format('acube-assertion|v1|%s|%s|%s|%s|%s|acube-db|%s|%s|%s|%s',
             a.kid, a.aid::text, a.sub::text, a.amr, a.cv, a.purpose, a.ctx, a.iat, a.exp), 'UTF8'),
             decode(repeat('5a', 32), 'hex'), 'sha256');
  RETURN a;
END $$;

SELECT set_epoch AS e0, password_hash AS h0 FROM password_credentials WHERE user_id = :a1 \gset
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
VALUES (:A, :a1, sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set newhash '\'$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g\''
-- Signed as the owner (the signing key is not the auth role's), used as acube_auth.
SELECT pg_temp.signed('sign_in', '-', :'e0') AS plain, pg_temp.signed('sign_in', 'rehash', (:'e0'::bigint + 1)::text) AS stale,
       pg_temp.signed('sign_in', 'rehash', :'e0', 'google') AS google, pg_temp.signed('sign_in', 'rehash', :'e0') AS spare,
       pg_temp.signed('sign_in', 'rehash', :'e0') AS good \gset
SET ROLE acube_auth;
SELECT pg_temp.assert_eq(app.auth_rehash_password(:'plain'::app.assertion, :newhash), false,
  'a sign-in assertion (ctx "-") is not a rehash assertion');
SELECT pg_temp.assert_eq(app.auth_rehash_password(:'stale'::app.assertion, :newhash), false,
  'another credential version is refused');
SELECT pg_temp.assert_eq(app.auth_rehash_password(:'google'::app.assertion, :newhash), false,
  'only a password sign-in rehashes');
SELECT pg_temp.assert_eq(app.auth_rehash_password(:'spare'::app.assertion, 'not-a-hash'), false,
  'a malformed hash is refused');
SELECT pg_temp.assert_eq(app.auth_rehash_password(:'good'::app.assertion, :newhash), true, 'a rehash is stored');
SELECT pg_temp.assert_eq(app.auth_rehash_password(:'good'::app.assertion, :newhash), false, 'its assertion is used once');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT password_hash FROM password_credentials WHERE user_id = :a1), :newhash, 'the new hash');
SELECT pg_temp.assert_eq((SELECT set_epoch FROM password_credentials WHERE user_id = :a1), :'e0'::bigint, 'the credential version stays');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :a1 AND token_hash = sha256(convert_to(repeat('e', 64), 'UTF8')) AND revoked_at IS NULL),
  1::bigint, 'no session is revoked');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.password_rehash_marks), 0::bigint, 'the mark is gone');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'auth.password_rehashed' AND entity_id = :a1), 1::bigint, 'audited');

-- A real change after a rehash still bumps the version and revokes sessions.
UPDATE password_credentials SET password_hash = :'h0' WHERE user_id = :a1;
SELECT pg_temp.assert_true((SELECT set_epoch FROM password_credentials WHERE user_id = :a1) > :'e0'::bigint, 'a change still bumps the version');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :a1 AND revoked_at IS NULL), 0::bigint, 'a change still revokes sessions');

-- 2. KL-40: a job token binds only inside its own running job.
INSERT INTO app.security_parameters (key, value, approved_on, approval)
VALUES ('job_token_seconds', 3600, '2026-12-10', 'Owner approval A15 (test copy)') ON CONFLICT (key) DO NOTHING;
INSERT INTO app.job_kinds (kind, purpose, permission_code, description) VALUES ('z04_probe', 'probe', 'employees.directory.view', 'Synthetic kind for tests');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-0000000000d4', :A, 'jobs.z04@tenant-a.example', 'Jobs Z04', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
VALUES (:A, '00000000-0000-7000-8000-0000000000d4', sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-0000000000d5', :A, 'jobviewer', 'Job viewer', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000000d5', 'employees.directory.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by)
VALUES (:A, '00000000-0000-7000-8000-0000000000d4', '00000000-0000-7000-8000-0000000000d5', '00000000-0000-7000-8000-0000000000d4');
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('d', 64));
SELECT app.issue_job_token('z04_probe', 'probe') AS tok \gset
COMMIT;
INSERT INTO river.river_job (state, kind, args) VALUES ('available', 'z04_probe', jsonb_build_object('job_token', :'tok')) RETURNING id AS queued \gset
INSERT INTO river.river_job (state, attempt, attempted_at, kind, args) VALUES ('running', 1, now(), 'z04_probe', '{"job_token": "other"}') RETURNING id AS stranger \gset

BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'z04_probe', 'probe', %L, %s)$$, :'tok', :A, :queued), 'ACB04', 'a queued job''s token does not bind yet');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'z04_probe', 'probe', %L, %s)$$, :'tok', :A, :stranger), 'ACB04', 'a token read from one job does not bind another');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'z04_probe', 'probe', %L, %s)$$, :'tok', :A, -1), 'ACB04', 'no job, no binding');
ROLLBACK;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.job_tokens WHERE consumed_at IS NULL AND kind = 'z04_probe'), 1::bigint, 'refusals consumed nothing');
UPDATE river.river_job SET state = 'running', attempt = 1, attempted_at = now() WHERE id = :queued;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_eq((SELECT tenant_id FROM app.bind_job(:'tok', 'z04_probe', 'probe', :A, :queued)), :A::uuid, 'its own running job binds');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.job_tokens WHERE consumed_at IS NOT NULL AND kind = 'z04_probe'), 1::bigint, 'consumed once');
