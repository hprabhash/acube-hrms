-- P09 migration 00012: job tokens and job bindings (P09 proposal D-4, approved 2026-12-10;
-- job_token_seconds 3,600, A15; v16 section 13). A tenant job never takes its company from its
-- arguments: the API issues a single-use token inside a bound session, the worker consumes it
-- with bind_job as the first statement of its transaction, and the binding names the token's
-- company and user only. Red first: before 00012 none of these objects exists. Synthetic data only.
\set A '\'00000000-0000-7000-8000-00000000000a\''
\set B '\'00000000-0000-7000-8000-00000000000b\''
\set a1 '\'00000000-0000-7000-8000-0000000000a1\''

INSERT INTO app.security_parameters (key, value, approved_on, approval)
VALUES ('job_token_seconds', 3600, '2026-12-10', 'Owner approval A15 (test copy)');

-- 00107 (KL-40): a token binds only inside its own running River job, which carries it in its
-- arguments. pg_temp.running puts such a job on the queue, as the owner; its id is kept in a psql
-- variable, so bind_job is still the first statement of the worker's transaction.
CREATE FUNCTION pg_temp.running(p_token text, p_kind text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO river.river_job (state, attempt, attempted_at, kind, args)
  VALUES ('running', 1, now(), p_kind, jsonb_build_object('job_token', p_token))
$$;
CREATE FUNCTION pg_temp.jobid(p_token text, p_kind text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT id FROM river.river_job WHERE kind = p_kind AND args ->> 'job_token' = p_token), -1)
$$;
SELECT pg_temp.running(repeat('f', 64), 'p09_probe');
SELECT pg_temp.jobid(repeat('f', 64), 'p09_probe') AS jf \gset

-- The catalogue holds only reviewed kinds (00112: the audit export, Z-09a) and nothing but the owner
-- may change it.
SELECT pg_temp.assert_eq((SELECT string_agg(kind || '/' || purpose || '/' || permission_code, ',' ORDER BY kind, purpose) FROM app.job_kinds),
  'export_run/audit_export/audit.export', 'the job kind catalogue holds only reviewed kinds');
SELECT pg_temp.assert_eq((SELECT string_agg(r || ':' || c, ',') FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r,
   unnest(ARRAY['app.job_kinds', 'app.job_tokens', 'app.job_bindings']) c
   WHERE has_table_privilege(r, c, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), NULL::text, 'no runtime role touches the job tables');

-- Without a catalogued kind, nothing is issued.
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT pg_temp.assert_fails($$SELECT app.issue_job_token('p09_probe', 'probe')$$, 'ACB04', 'an uncatalogued kind is refused');
ROLLBACK;

INSERT INTO app.job_kinds (kind, purpose, permission_code, description)
VALUES ('p09_probe', 'probe', 'employees.directory.view', 'Synthetic kind for tests');
SELECT pg_temp.assert_fails($$INSERT INTO app.job_kinds (kind, purpose, permission_code, description) VALUES ('Bad Kind', 'p', 'employees.directory.view', 'x')$$,
  '23514', 'a malformed kind is refused');
SELECT pg_temp.assert_fails($$INSERT INTO app.job_kinds (kind, purpose, permission_code, description) VALUES ('p09_other', 'p', 'no.such.code', 'x')$$,
  '23503', 'a kind names a real permission');

-- Authorization: a bound session and the kind's permission are both required.
BEGIN;
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.issue_job_token('p09_probe', 'probe')$$, 'ACB04', 'no token without a bound session');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT pg_temp.assert_fails($$SELECT app.issue_job_token('p09_probe', 'probe')$$, 'ACB04', 'no token without the kind''s permission');
ROLLBACK;
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-0000000000c1', :A, 'directory_viewer', 'Directory viewer', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000000c1', 'employees.directory.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES (:A, :a1, '00000000-0000-7000-8000-0000000000c1', :a1);
SET ROLE acube_worker;
SELECT pg_temp.assert_fails($$SELECT app.issue_job_token('p09_probe', 'probe')$$, '42501', 'the worker cannot issue tokens');
RESET ROLE;

-- Issue: the company and user come from the binding; only the hash is stored; expiry is job_token_seconds.
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT app.issue_job_token('p09_probe', 'probe') AS t1 \gset
COMMIT;
SELECT pg_temp.running(:'t1', 'p09_probe'), pg_temp.running(:'t1', 'p09_other');
SELECT pg_temp.jobid(:'t1', 'p09_probe') AS j1, pg_temp.jobid(:'t1', 'p09_other') AS j1o \gset
SELECT pg_temp.assert_true(:'t1' ~ '^[0-9a-f]{64}$', 'a token is 32 random bytes from the database (app.new_token)');
SELECT pg_temp.assert_eq((SELECT tenant_id::text || ' ' || user_id::text || ' ' || kind || ' ' || purpose || ' ' || (consumed_at IS NULL)::text
     || ' ' || (expires_at - created_at = interval '3600 seconds')::text FROM app.job_tokens),
  '00000000-0000-7000-8000-00000000000a 00000000-0000-7000-8000-0000000000a1 p09_probe probe true true', 'the token row');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.job_tokens WHERE token_hash = app.token_hash(:'t1')), 1::bigint, 'only the hash is stored');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.job_tokens j, pg_catalog.jsonb_each_text(to_jsonb(j)) e WHERE e.value = :'t1'), 0::bigint,
  'the raw token is stored nowhere in the row');

-- Only acube_worker binds. Every refusal is the same ACB04 and consumes nothing.
BEGIN;
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t1', :A, :j1), '42501', 'J12 acube_app cannot bind a job');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'other', %L, %s)$$, :'t1', :A, :j1), 'ACB04', 'J9 another purpose is refused');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_other', 'probe', %L, %s)$$, :'t1', :A, :j1o), 'ACB04', 'J9 another kind is refused');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t1', :B, :j1), 'ACB04',
  'J10 a job claiming company B cannot bind a company A token');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, repeat('f', 64), :A, :jf), 'ACB04', 'an unknown token is refused');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT txid_current() IS NOT NULL AS started \gset
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t1', :A, :j1), 'ACB01', 'J11 not the first statement');
ROLLBACK;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.job_tokens WHERE consumed_at IS NULL), 1::bigint, 'refused binds consumed nothing');

-- A legitimate bind: the binding names the token's company and user, for this transaction only.
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT tenant_id AS bt, user_id AS bu FROM app.bind_job(:'t1', 'p09_probe', 'probe', :A, :j1) \gset
SELECT pg_temp.assert_eq(:'bt'::uuid, :A::uuid, 'bind_job returns the token''s company');
SELECT pg_temp.assert_eq(:'bu'::uuid, :a1::uuid, 'bind_job returns the token''s user');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT tenant_id::text || ' ' || kind || ' ' || purpose FROM app.current_job()),
  '00000000-0000-7000-8000-00000000000a p09_probe probe', 'current_job names the bound job');
SELECT pg_temp.assert_eq(app.current_tenant_id(), NULL::uuid, 'a job binding is not a session binding: tenant policies see nothing');
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails($$SELECT count(*) FROM public.employees$$, '42501', 'a bound worker still cannot read tenant tables');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.current_job()), 0::bigint, 'the job binding ends with its transaction');
SELECT pg_temp.assert_true((SELECT consumed_at IS NOT NULL FROM app.job_tokens WHERE token_hash = app.token_hash(:'t1')), 'the token is consumed on commit');

-- J13 replay.
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t1', :A, :j1), 'ACB04', 'J13 a consumed token is refused');
ROLLBACK;

-- A failed job transaction gives the token back: consumption commits only with the work (D-5).
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT app.issue_job_token('p09_probe', 'probe') AS t2 \gset
COMMIT;
SELECT pg_temp.running(:'t2', 'p09_probe');
SELECT pg_temp.jobid(:'t2', 'p09_probe') AS j2 \gset
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT 1 FROM app.bind_job(:'t2', 'p09_probe', 'probe', :A, :j2);
ROLLBACK;
SELECT pg_temp.assert_true((SELECT consumed_at IS NULL FROM app.job_tokens WHERE token_hash = app.token_hash(:'t2')), 'a rolled-back job leaves its token usable');

-- J14 suspended company, disabled user, expired token.
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :A;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t2', :A, :j2), 'ACB04', 'J14 a suspended company''s job is refused');
ROLLBACK;
UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = :A;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :a1;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t2', :A, :j2), 'ACB04', 'a disabled user''s job is refused');
ROLLBACK;
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :a1;
-- No token is issued once the company or the user stops being active, even inside a transaction
-- whose session was bound before the change (CX-P09-2 #1).
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
RESET ROLE;
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :A;
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.issue_job_token('p09_probe', 'probe')$$, 'ACB04', 'no token for a company suspended after binding');
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
RESET ROLE;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :a1;
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.issue_job_token('p09_probe', 'probe')$$, 'ACB04', 'no token for a user disabled after binding');
ROLLBACK;
UPDATE app.job_tokens SET expires_at = now() - interval '1 second', created_at = now() - interval '2 seconds' WHERE token_hash = app.token_hash(:'t2');
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t2', :A, :j2), 'ACB04', 'an expired token is refused');
ROLLBACK;

-- A user who lost the kind's permission after issue: the job is refused.
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT app.issue_job_token('p09_probe', 'probe') AS t3 \gset
COMMIT;
SELECT pg_temp.running(:'t3', 'p09_probe');
SELECT pg_temp.jobid(:'t3', 'p09_probe') AS j3 \gset
DELETE FROM user_roles WHERE tenant_id = :A AND user_id = :a1 AND role_id = '00000000-0000-7000-8000-0000000000c1';
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT app.bind_job(%L, 'p09_probe', 'probe', %L, %s)$$, :'t3', :A, :j3), 'ACB04', 'a revoked permission refuses the job');
ROLLBACK;

-- Purge: consumed or expired tokens go (neither can bind again); live ones stay.
SET ROLE acube_worker;
SELECT pg_temp.assert_eq(app.job_token_purge(1000), 2, 'the worker purges the consumed and the expired token');
SELECT pg_temp.assert_fails($$SELECT app.job_token_purge(0)$$, '22023', 'a purge limit below 1 is refused');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.job_tokens WHERE token_hash = app.token_hash(:'t3')), 1::bigint, 'a live token stays');

-- Missing parameter: issue refuses (ACB02) rather than inventing a lifetime.
DELETE FROM app.security_parameters WHERE key = 'job_token_seconds';
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES (:A, :a1, '00000000-0000-7000-8000-0000000000c1', :a1);
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT pg_temp.assert_fails($$SELECT app.issue_job_token('p09_probe', 'probe')$$, 'ACB02', 'no token without an approved lifetime');
ROLLBACK;
