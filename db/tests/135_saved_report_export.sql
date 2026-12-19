-- Migration 00113 (Z-09b1; owner decision D-08; KL-27, KL-96): the saved-report export has its
-- own permission and is recorded as a private export file under the export limits. The calls use
-- the content-type form of app.record_export (00114).
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set P1 '00000000-0000-7000-8000-000000000f01'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('invitation_max_seconds', 604800, current_date, 'synthetic test value'),
  ('job_token_seconds', 3600, current_date, 'synthetic test value'),
  ('export_max_rows', 100, current_date, 'synthetic test value'),
  ('export_daily_starts', 2, current_date, 'synthetic test value'),
  ('export_file_seconds', 86400, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'P1', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('a1', 32), 'Phi', NULL, 'phi', 'PHI', 'Asia/Kolkata', 'p1@phi.example', 'P one') AS tp \gset
RESET ROLE;
SELECT first_admin_user_id AS p1 FROM tenants WHERE id = :'tp' \gset
UPDATE invitations SET accepted_at = now() WHERE user_id = :'p1';
UPDATE users SET status = 'active' WHERE id = :'p1';

-- The defaults: HR holds reports.export with reports.view; an org admin may assign it.
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key, grant_kind) FROM app.default_role_permissions
  WHERE permission_code = 'reports.export'), 'hr:use,org_admin:may_assign', 'the default holders of reports.export');
SELECT pg_temp.assert_eq((SELECT sensitive::text || '|' || delegation_policy FROM app.permission_codes WHERE code = 'reports.export'),
  'false|admin_assignable', 'reports.export is an ordinary assignable code');
SELECT pg_temp.assert_eq((SELECT string_agg(r.key || ':' || rp.grant_kind, ',' ORDER BY r.key, rp.grant_kind) FROM role_permissions rp
  JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id WHERE rp.tenant_id = :'tp' AND rp.permission_code = 'reports.export'),
  'hr:use,org_admin:may_assign', 'a company''s system roles carry it');

-- h1 holds HR; v1 holds reports.view only.
\set h1 '00000000-0000-7000-8000-000000000f12'
\set v1 '00000000-0000-7000-8000-000000000f13'
\set rview '00000000-0000-7000-8000-000000000f41'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'h1', :'tp', 'h1@phi.example', 'H one', 'active'), (:'v1', :'tp', 'v1@phi.example', 'V one', 'active');
INSERT INTO roles (id, tenant_id, key, name) VALUES (:'rview', :'tp', 'report_reader', 'Report reader');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:'tp', :'rview', 'reports.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tp', :'h1', r.id, true, :'p1' FROM roles r WHERE r.tenant_id = :'tp' AND r.key = 'hr';
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:'tp', :'v1', :'rview', true, :'p1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tp', :'h1', sha256(convert_to(repeat('c1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tp', :'v1', sha256(convert_to(repeat('c2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

\set f1 '00000000-0000-7000-8000-000000000ff1'
\set f2 '00000000-0000-7000-8000-000000000ff2'
\set f3 '00000000-0000-7000-8000-000000000ff3'

-- reports.view alone records nothing.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c2', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('saved_report', %L, 'leave-2026-12-01-to-2026-12-31.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'reports.view alone cannot export');
ROLLBACK;
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('saved_report', %L, 'a.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'without a session nothing is recorded');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('audit_export', %L, 'a.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'the audit export is not recorded this way');
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('saved_report', %L, '../a.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  '22023', 'a bad name is refused');
SELECT outcome AS big FROM app.record_export('saved_report', :'f1', 'a.csv', 'text/csv', 10, sha256('x'), 101, '{}') \gset
SELECT pg_temp.assert_eq(:'big'::text, 'too_many_rows'::text, 'over the row limit nothing is recorded');
SELECT outcome AS o1, export_id AS x1 FROM app.record_export('saved_report', :'f1', 'leave-2026-12-01-to-2026-12-31.csv', 'text/csv', 120, sha256('x'), 3,
  '{"saved_report_id":"00000000-0000-7000-8000-000000000f99"}') \gset
SELECT pg_temp.assert_eq((SELECT status || '|' || row_count || '|' || (file_id = :'f1') FROM app.get_export(:'x1')), 'succeeded|3|true',
  'the starter sees the export, already made');
SELECT pg_temp.assert_true(app.bound_user_downloads_file(:'f1'), 'and may download its file');
COMMIT;
SELECT pg_temp.assert_eq(:'o1'::text, 'ok'::text, 'the export is recorded');
SELECT pg_temp.assert_eq((SELECT purpose || '|' || status || '|' || uploaded_by_user_id || '|' || object_key FROM files WHERE id = :'f1'),
  'export|ready|' || :'h1' || '|tenants/' || :'tp' || '/export/' || :'f1', 'a private export file under the company');
SELECT pg_temp.assert_true((SELECT expires_at BETWEEN now() + interval '23 hours' AND now() + interval '25 hours' FROM export_jobs WHERE id = :'x1'),
  'deleted after export_file_seconds');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c2', 32)) \gset
SELECT pg_temp.assert_true(NOT app.bound_user_downloads_file(:'f1'), 'another person cannot download it');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.get_export(:'x1')), 0::bigint, 'nor see the export');
ROLLBACK;

-- A running export of the company holds the next one.
INSERT INTO export_jobs (tenant_id, kind, requested_by, params) VALUES (:'tp', 'audit_export', :'p1', '{}');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT outcome AS o2 FROM app.record_export('saved_report', :'f2', 'a.csv', 'text/csv', 10, sha256('x'), 1, '{}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o2'::text, 'export_running'::text, 'it waits while another export runs');
SELECT pg_temp.assert_eq((SELECT count(*) FROM files WHERE id = :'f2'), 0::bigint, 'and records no file');
DELETE FROM export_jobs WHERE tenant_id = :'tp' AND status = 'queued';

-- The daily starts: the second is allowed, the third refused.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT outcome AS o3 FROM app.record_export('saved_report', :'f2', 'a.csv', 'text/csv', 10, sha256('x'), 1, '{}') \gset
SELECT outcome AS o4 FROM app.record_export('saved_report', :'f3', 'b.csv', 'text/csv', 10, sha256('x'), 1, '{}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o3' || '|' || :'o4', 'ok|export_limit', 'the daily starts count saved-report exports');

-- Only the app records exports.
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
  WHERE has_function_privilege(r, 'app.record_export(text,uuid,text,text,bigint,bytea,integer,jsonb)', 'EXECUTE')), 'acube_app', 'only the app records exports');
