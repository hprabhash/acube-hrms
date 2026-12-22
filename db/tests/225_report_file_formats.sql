-- Migration 00207 (Z-40d1; owner decision D-24 (7)): reports export as CSV, Excel or PDF, so
-- app.record_export keeps an Excel workbook (.xlsx) with its one content type, as it keeps .csv and
-- .pdf; a name and a type that do not go together, or another extension, are still refused. Red
-- first: before 00207 an .xlsx file is refused. Synthetic data only.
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
SELECT app.platform_create_tenant(repeat('a1', 32), 'Sigma', NULL, 'sigma', 'SGM', 'Asia/Kolkata', 'p1@sigma.example', 'P one') AS tp \gset
RESET ROLE;
SELECT first_admin_user_id AS p1 FROM tenants WHERE id = :'tp' \gset
UPDATE invitations SET accepted_at = now() WHERE user_id = :'p1';
UPDATE users SET status = 'active' WHERE id = :'p1';

-- h1 holds HR (reports.view and reports.export); v1 holds reports.view only.
\set h1 '00000000-0000-7000-8000-000000000f12'
\set v1 '00000000-0000-7000-8000-000000000f13'
\set rview '00000000-0000-7000-8000-000000000f41'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'h1', :'tp', 'h1@sigma.example', 'H one', 'active'), (:'v1', :'tp', 'v1@sigma.example', 'V one', 'active');
INSERT INTO roles (id, tenant_id, key, name) VALUES (:'rview', :'tp', 'report_reader', 'Report reader');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:'tp', :'rview', 'reports.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tp', :'h1', r.id, true, :'p1' FROM roles r WHERE r.tenant_id = :'tp' AND r.key = 'hr';
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:'tp', :'v1', :'rview', true, :'p1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tp', :'h1', sha256(convert_to(repeat('c1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tp', :'v1', sha256(convert_to(repeat('c2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

\set f1 '00000000-0000-7000-8000-000000000fe1'
\set f2 '00000000-0000-7000-8000-000000000fe2'
\set xl 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('report', %L, 'leave-2026-12-01-to-2026-12-31.xlsx', 'text/csv', 40, sha256('x'), 3, '{}')$$, :'f2'),
  '22023', 'an .xlsx name with the CSV type is refused');
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('report', %L, 'leave-2026-12-01-to-2026-12-31.xlsm', %L, 40, sha256('x'), 3, '{}')$$, :'f2', :'xl'),
  '22023', 'a macro workbook is refused');
SELECT outcome AS o1 FROM app.record_export('report', :'f1', 'leave-2026-12-01-to-2026-12-31.xlsx', :'xl', 40, sha256('x'), 3,
  '{"report":"leave","from":"2026-12-01","to":"2026-12-31","format":"xlsx"}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o1'::text, 'ok', 'an Excel workbook is kept as an export file');
SELECT pg_temp.assert_eq((SELECT content_type || ' ' || original_name FROM files WHERE id = :'f1'), :'xl' || ' leave-2026-12-01-to-2026-12-31.xlsx', 'with its type and name');

SELECT 'report file formats (225) passed' AS result;
