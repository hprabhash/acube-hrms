-- Migration 00115 (Z-09b3a; owner decision D-08; KL-27): a live report's table is an export of its
-- own kind, 'report', recorded like the saved-report export: it needs reports.export, never only
-- reports.view, and is counted with every other export.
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
SELECT app.platform_create_tenant(repeat('a1', 32), 'Rho', NULL, 'rho', 'RHO', 'Asia/Kolkata', 'p1@rho.example', 'P one') AS tp \gset
RESET ROLE;
SELECT first_admin_user_id AS p1 FROM tenants WHERE id = :'tp' \gset
UPDATE invitations SET accepted_at = now() WHERE user_id = :'p1';
UPDATE users SET status = 'active' WHERE id = :'p1';

-- h1 holds HR (reports.view and reports.export); v1 holds reports.view only.
\set h1 '00000000-0000-7000-8000-000000000f12'
\set v1 '00000000-0000-7000-8000-000000000f13'
\set rview '00000000-0000-7000-8000-000000000f41'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'h1', :'tp', 'h1@rho.example', 'H one', 'active'), (:'v1', :'tp', 'v1@rho.example', 'V one', 'active');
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

-- reports.view alone records no report export.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c2', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('report', %L, 'headcount-2026-12-20.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'reports.view alone cannot export a report''s table');
ROLLBACK;

-- With reports.export it is kept as a private export file, and counts with the saved reports'.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT outcome AS o1, export_id AS x1 FROM app.record_export('report', :'f1', 'headcount-2026-12-20.csv', 'text/csv', 40, sha256('x'), 3,
  '{"report":"headcount","to":"2026-12-20"}') \gset
SELECT outcome AS o2 FROM app.record_export('saved_report', :'f2', 'leave-2026-12-01-to-2026-12-31.csv', 'text/csv', 40, sha256('x'), 2, '{}') \gset
SELECT outcome AS o3 FROM app.record_export('report', :'f3', 'leave-2026-12-01-to-2026-12-31.csv', 'text/csv', 40, sha256('x'), 2, '{}') \gset
SELECT pg_temp.assert_true(app.bound_user_downloads_file(:'f1'), 'the starter downloads it');
COMMIT;
SELECT pg_temp.assert_eq(:'o1' || '|' || :'o2' || '|' || :'o3', 'ok|ok|export_limit', 'recorded, then the daily starts (2) count both kinds');
SELECT pg_temp.assert_eq((SELECT kind || ':' || status || ':' || row_count FROM export_jobs WHERE id = :'x1'), 'report:succeeded:3', 'a succeeded report export');
SELECT pg_temp.assert_eq((SELECT count(*) FROM files WHERE id = :'f3'), 0::bigint, 'a refused export keeps no file');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c2', 32)) \gset
SELECT pg_temp.assert_true(NOT app.bound_user_downloads_file(:'f1'), 'nobody else downloads it');
ROLLBACK;

-- Its audit action is the app's to write.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'report.exported'), 1::bigint, 'report.exported is an app audit action');
