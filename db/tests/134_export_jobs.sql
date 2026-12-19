-- Migration 00112 (Z-09a; owner decision D-08; KL-27, KL-90): the export job and the audit export.
-- * Starting needs audit.export for all branches (a view permission is not enough).
-- * One running export a company; 10 starts a person a company day (export_daily_starts).
-- * The worker binds through the job token tied to its own River job, reads at most the rows it
--   asks for, and stores the file private to the starter; too many rows fails the export.
-- * The file is readable only by the starter until it expires; the purge then deletes it and
--   queues its object; an export that never ran is closed.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set P1 '00000000-0000-7000-8000-000000000e01'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('invitation_max_seconds', 604800, current_date, 'synthetic test value'),
  ('job_token_seconds', 3600, current_date, 'synthetic test value'),
  ('export_max_rows', 3, current_date, 'synthetic test value'),
  ('export_daily_starts', 2, current_date, 'synthetic test value'),
  ('export_file_seconds', 86400, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'P1', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('a1', 32), 'Tau', NULL, 'tau', 'TAU', 'Asia/Kolkata', 't1@tau.example', 'T one') AS tt \gset
SELECT app.platform_create_tenant(repeat('a1', 32), 'Upsilon', NULL, 'upsilon', 'UPS', 'Asia/Kolkata', 'u1@ups.example', 'U one') AS tu \gset
RESET ROLE;
SELECT first_admin_user_id AS t1 FROM tenants WHERE id = :'tt' \gset
SELECT first_admin_user_id AS u1 FROM tenants WHERE id = :'tu' \gset
UPDATE invitations SET accepted_at = now() WHERE user_id IN (:'t1', :'u1');
UPDATE users SET status = 'active' WHERE id IN (:'t1', :'u1');

-- t2: a second admin; v1: holds audit.view but not audit.export.
\set t2 '00000000-0000-7000-8000-000000000e12'
\set v1 '00000000-0000-7000-8000-000000000e13'
\set rview '00000000-0000-7000-8000-000000000e41'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'t2', :'tt', 't2@tau.example', 'T two', 'active'), (:'v1', :'tt', 'v1@tau.example', 'V one', 'active');
INSERT INTO roles (id, tenant_id, key, name) VALUES (:'rview', :'tt', 'auditor', 'Auditor');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:'tt', :'rview', 'audit.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tt', :'t2', r.id, true, :'t1' FROM roles r WHERE r.tenant_id = :'tt' AND r.key = 'org_admin';
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:'tt', :'v1', :'rview', true, :'t1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tt', :'t1', sha256(convert_to(repeat('b1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tt', :'t2', sha256(convert_to(repeat('b2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tt', :'v1', sha256(convert_to(repeat('b3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tu', :'u1', sha256(convert_to(repeat('b4', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

-- Five audit events in Tau inside the period, one outside it, one in Upsilon.
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, occurred_at, details)
SELECT :'tt', 'user', :'t1', 'auth.signed_out', 'user', :'t1', timestamptz '2026-12-01 10:00+00' + make_interval(mins => g), '{}'
  FROM generate_series(1, 5) g;
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, occurred_at, details) VALUES
  (:'tt', 'user', :'t1', 'auth.signed_out', 'user', :'t1', timestamptz '2026-11-01 10:00+00', '{}'),
  (:'tu', 'user', :'u1', 'auth.signed_out', 'user', :'u1', timestamptz '2026-12-01 10:03+00', '{}');

CREATE FUNCTION pg_temp.running(p_token text) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO river.river_job (state, attempt, attempted_at, kind, args)
  VALUES ('running', 1, now(), 'export_run', jsonb_build_object('job_token', p_token)) RETURNING id
$$;

-- ---------------------------------------------------------------------------
-- Who may start, and the parameters
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT permission_code FROM app.job_kinds WHERE kind = 'export_run' AND purpose = 'audit_export'),
  'audit.export', 'the audit export job kind needs audit.export');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b3', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT * FROM app.start_export('audit_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z"}')$$,
  'ACB04', 'audit.view alone cannot start an export');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT * FROM app.start_export('payroll_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z"}')$$,
  'ACB04', 'an unknown kind is refused');
SELECT pg_temp.assert_fails($$SELECT * FROM app.start_export('audit_export', '{"from":"2026-12-02T00:00:00Z","to":"2026-12-01T00:00:00Z"}')$$,
  '22023', 'a period that ends before it starts is refused');
SELECT pg_temp.assert_fails($$SELECT * FROM app.start_export('audit_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z","tenant_id":"x"}')$$,
  '22023', 'an unknown parameter is refused');
SELECT pg_temp.assert_fails($$SELECT * FROM app.start_export('audit_export', '{"from":"soon","to":"2026-12-02T00:00:00Z"}')$$,
  '22023', 'a bad date is refused');
ROLLBACK;
SELECT pg_temp.assert_fails($$SELECT * FROM app.start_export('audit_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z"}')$$,
  'ACB04', 'without a session nothing starts');

-- A start: the export, and a job token for its kind.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT outcome AS o1, export_id AS x1, job_token AS k1 FROM app.start_export('audit_export',
  '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z","action":"auth.signed_out"}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o1'::text, 'ok'::text, 'the first start is accepted');
SELECT pg_temp.assert_eq((SELECT status || '|' || requested_by || '|' || kind FROM export_jobs WHERE id = :'x1'),
  'queued|' || :'t1' || '|audit_export', 'the export waits, for its starter');
SELECT pg_temp.assert_eq((SELECT kind || '|' || purpose || '|' || user_id FROM app.job_tokens WHERE token_hash = app.token_hash(:'k1')),
  'export_run|audit_export|' || :'t1', 'its token is for the export job kind and the starter');

-- One at a time a company: a second admin is told one is running.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT outcome AS o2 FROM app.start_export('audit_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z"}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o2'::text, 'export_running'::text, 'a second export waits for the first');
SELECT pg_temp.assert_eq((SELECT count(*) FROM export_jobs WHERE tenant_id = :'tt'), 1::bigint, 'and nothing was added');

-- Another company is not held up.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b4', 32)) \gset
SELECT outcome AS o3, export_id AS xu FROM app.start_export('audit_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z"}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o3'::text, 'ok'::text, 'another company exports at the same time');

-- getOperation: only the starter sees an export.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.get_export(:'x1')), 0::bigint, 'another admin does not see the export');
SELECT pg_temp.assert_fails($$SELECT count(*) FROM public.export_jobs$$, '42501', 'the app cannot read the table');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b4', 32)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.get_export(:'x1')), 0::bigint, 'another company does not see the export');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_eq((SELECT status || '|' || (file_id IS NULL) FROM app.get_export(:'x1')), 'queued|true', 'the starter sees it queued');
ROLLBACK;

-- ---------------------------------------------------------------------------
-- The worker
-- ---------------------------------------------------------------------------
SELECT pg_temp.running(:'k1') AS j1 \gset
-- The app cannot run the worker side; the worker cannot run without a job binding.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.export_job_begin(%L)$$, :'x1'), '42501', 'the app cannot begin an export');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.export_job_begin(%L)$$, :'x1'), 'ACB04', 'the worker needs a job binding');
ROLLBACK;

-- Too many rows: five match, the maximum is three. The worker asks for one more than the
-- maximum and fails the export.
BEGIN; SET LOCAL ROLE acube_worker;
SELECT 1 AS b FROM app.bind_job(:'k1', 'export_run', 'audit_export', :'tt', :j1) \gset
SELECT kind AS bk, max_rows AS mr FROM app.export_job_begin(:'x1') \gset
SELECT pg_temp.assert_eq(:mr, 3, 'the maximum comes from export_max_rows');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.export_audit_rows(:'x1', :mr + 1)), 4::bigint, 'the rows stop at the limit asked for');
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.export_audit_rows(%L, 0)$$, :'x1'), '22023', 'a limit below one is refused');
SELECT app.export_job_fail(:'x1', 'too_many_rows');
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || '|' || error_code || '|' || (completed_at IS NOT NULL) FROM export_jobs WHERE id = :'x1'),
  'failed|too_many_rows|true', 'too many rows fails the export');
SELECT pg_temp.assert_true((SELECT consumed_at IS NOT NULL FROM app.job_tokens WHERE token_hash = app.token_hash(:'k1')), 'its token is spent');
BEGIN; SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.bind_job(%L, 'export_run', 'audit_export', %L, %s)$$, :'k1', :'tt', :j1),
  'ACB04', 'a spent token does not bind again');
ROLLBACK;

-- A narrower export that fits: the period and action select three of Tau's rows.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT outcome AS o4, export_id AS x2, job_token AS k2 FROM app.start_export('audit_export',
  '{"from":"2026-12-01T10:01:00Z","to":"2026-12-01T10:04:00Z","action":"auth.signed_out","entity_type":"user"}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o4'::text, 'ok'::text, 'after a finished export the next one starts');
-- A failure recorded after the job's transaction rolled back: the export is still queued.
SELECT pg_temp.running(:'k2') AS j2 \gset
BEGIN; SET LOCAL ROLE acube_worker;
SELECT 1 AS b FROM app.bind_job(:'k2', 'export_run', 'audit_export', :'tt', :j2) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.export_job_finish(%L, gen_random_uuid(), 'a.csv', 10, sha256('x'), 1)$$, :'x2'),
  'ACB04', 'a queued export cannot finish without beginning');
ROLLBACK;
-- The token binds only its own export: Tau's job token cannot run Upsilon's export.
BEGIN; SET LOCAL ROLE acube_worker;
SELECT 1 AS b FROM app.bind_job(:'k2', 'export_run', 'audit_export', :'tt', :j2) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.export_job_begin(%L)$$, :'xu'), 'ACB04', 'a job cannot run another company''s export');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_worker;
SELECT 1 AS b FROM app.bind_job(:'k2', 'export_run', 'audit_export', :'tt', :j2) \gset
SELECT kind AS bk2, max_rows AS mr2 FROM app.export_job_begin(:'x2') \gset
SELECT pg_temp.assert_eq((SELECT string_agg(to_char(occurred_at AT TIME ZONE 'UTC', 'HH24:MI') || ' ' || action || ' ' || actor_name, ',' ORDER BY occurred_at)
  FROM app.export_audit_rows(:'x2', :mr2 + 1)), '10:01 auth.signed_out T one,10:02 auth.signed_out T one,10:03 auth.signed_out T one',
  'the rows are the company''s, in the period, oldest first, with the actor''s name');
SELECT pg_temp.assert_fails(format($$SELECT app.export_job_finish(%L, %L, 'audit-log.csv', 10, sha256('x'), 4)$$, :'x2', gen_random_uuid()),
  '22023', 'a finish over the maximum is refused');
SELECT pg_temp.assert_fails(format($$SELECT app.export_job_finish(%L, %L, '../x.csv', 10, sha256('x'), 3)$$, :'x2', gen_random_uuid()),
  '22023', 'a bad file name is refused');
\set f2 '00000000-0000-7000-8000-000000000ef2'
SELECT app.export_job_finish(:'x2', :'f2', 'audit-log-2026-12-01.csv', 120, sha256('x'), 3) AS exp2 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || '|' || row_count || '|' || (file_id = :'f2') FROM export_jobs WHERE id = :'x2'),
  'succeeded|3|true', 'the export succeeded with its file');
SELECT pg_temp.assert_eq((SELECT purpose || '|' || status || '|' || uploaded_by_user_id || '|' || content_type || '|' || object_key FROM files WHERE id = :'f2'),
  'export|ready|' || :'t1' || '|text/csv|tenants/' || :'tt' || '/export/' || :'f2', 'the file is private to the starter, under the company');
SELECT pg_temp.assert_true((SELECT expires_at BETWEEN now() + interval '23 hours' AND now() + interval '25 hours' FROM export_jobs WHERE id = :'x2'),
  'the file expires after export_file_seconds');

-- Reading the file: the starter only.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_eq((SELECT status || '|' || (file_id = :'f2') || '|' || row_count FROM app.get_export(:'x2')), 'succeeded|true|3', 'the starter sees the result');
SELECT pg_temp.assert_true(app.bound_user_downloads_file(:'f2'), 'the starter may download the file');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_true(NOT app.bound_user_downloads_file(:'f2'), 'another admin may not');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b4', 32)) \gset
SELECT pg_temp.assert_true(NOT app.bound_user_downloads_file(:'f2'), 'nor another company');
ROLLBACK;

-- ---------------------------------------------------------------------------
-- The daily limit: two starts a day in this test; the third is refused.
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT outcome AS o5 FROM app.start_export('audit_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z"}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o5'::text, 'export_limit'::text, 'the third start of the day is refused');
-- Starts of an earlier company day do not count.
UPDATE export_jobs SET created_at = created_at - interval '2 days' WHERE id = :'x1';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT outcome AS o6, export_id AS x3 FROM app.start_export('audit_export', '{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z"}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o6'::text, 'ok'::text, 'yesterday''s starts do not count');

-- ---------------------------------------------------------------------------
-- The purge: expired files are deleted; an export that never ran is closed.
-- ---------------------------------------------------------------------------
SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.export_expiry_purge(10)$$, '42501', 'the app cannot purge');
RESET ROLE;
-- Without job_token_seconds (a database never given the approved values) the purge still runs.
BEGIN;
DELETE FROM app.security_parameters WHERE key = 'job_token_seconds';
SET LOCAL ROLE acube_worker;
SELECT pg_temp.assert_eq(app.export_expiry_purge(10), 0, 'the purge runs without job_token_seconds');
ROLLBACK;
SET ROLE acube_worker;
SELECT pg_temp.assert_fails($$SELECT app.export_expiry_purge(0)$$, '22023', 'the batch is bounded');
SELECT pg_temp.assert_eq(app.export_expiry_purge(10), 0, 'nothing has expired yet');
RESET ROLE;
UPDATE export_jobs SET expires_at = now() - interval '1 second' WHERE id = :'x2';
UPDATE export_jobs SET created_at = now() - interval '3 hours' WHERE id = :'x3';
SET ROLE acube_worker;
SELECT pg_temp.assert_eq(app.export_expiry_purge(10), 1, 'the expired file is deleted');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT f.status || '|' || (e.deleted_at IS NOT NULL) FROM export_jobs e JOIN files f ON f.id = e.file_id WHERE e.id = :'x2'),
  'deleted|true', 'the file row is marked deleted');
SELECT pg_temp.assert_eq((SELECT count(*) FROM file_object_purges WHERE object_key = 'tenants/' || :'tt' || '/export/' || :'f2'), 1::bigint,
  'its object waits for the storage sweeper');
SELECT pg_temp.assert_eq((SELECT status || '|' || error_code FROM export_jobs WHERE id = :'x3'), 'failed|failed',
  'an export that never ran is closed after two job-token lifetimes');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_eq((SELECT status || '|' || (file_id = :'f2') FROM app.get_export(:'x2')), 'succeeded|true', 'an expired export still names its file');
SELECT pg_temp.assert_true(NOT app.bound_user_downloads_file(:'f2'), 'and its file cannot be downloaded');
ROLLBACK;

-- The grants.
SELECT pg_temp.assert_eq((SELECT string_agg(r || ':' || f, ',' ORDER BY r, f) FROM
  unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r,
  unnest(ARRAY['app.start_export(text,jsonb)', 'app.get_export(uuid)', 'app.export_job_begin(uuid)', 'app.export_audit_rows(uuid,integer)',
               'app.export_job_finish(uuid,uuid,text,bigint,bytea,integer)', 'app.export_job_fail(uuid,text)', 'app.export_expiry_purge(integer)',
               'app.export_close_stale(uuid)', 'app.export_bound(uuid,text)']) f
  WHERE has_function_privilege(r, f, 'EXECUTE')),
  'acube_app:app.get_export(uuid),acube_app:app.start_export(text,jsonb),acube_worker:app.export_audit_rows(uuid,integer),'
  || 'acube_worker:app.export_expiry_purge(integer),acube_worker:app.export_job_begin(uuid),acube_worker:app.export_job_fail(uuid,text),'
  || 'acube_worker:app.export_job_finish(uuid,uuid,text,bigint,bytea,integer)', 'each side runs only its own functions');

