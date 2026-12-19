-- Migration 00116 (Z-09b3b; owner decision D-08; KL-27): the payroll register, journal and payroll
-- reports' tables are exports of their own kind, 'payroll_report', with their own permission,
-- payroll.reports.export: sensitive, held by payroll, never implied by reading payroll.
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
SELECT app.platform_create_tenant(repeat('a1', 32), 'Sigma', NULL, 'sigma', 'SIG', 'Asia/Kolkata', 'p1@sigma.example', 'P one') AS tp \gset
RESET ROLE;
SELECT first_admin_user_id AS p1 FROM tenants WHERE id = :'tp' \gset
UPDATE invitations SET accepted_at = now() WHERE user_id = :'p1';
UPDATE users SET status = 'active' WHERE id = :'p1';

-- The code and its defaults: payroll uses it; an org admin may assign it.
SELECT pg_temp.assert_eq((SELECT sensitive::text || '|' || delegation_policy FROM app.permission_codes WHERE code = 'payroll.reports.export'),
  'true|admin_assignable', 'payroll.reports.export is a sensitive assignable code');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key, grant_kind) FROM app.default_role_permissions
  WHERE permission_code = 'payroll.reports.export'), 'org_admin:may_assign,payroll:use', 'its default holders');
SELECT pg_temp.assert_eq((SELECT string_agg(r.key || ':' || rp.grant_kind, ',' ORDER BY r.key, rp.grant_kind) FROM role_permissions rp
  JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id WHERE rp.tenant_id = :'tp' AND rp.permission_code = 'payroll.reports.export'),
  'org_admin:may_assign,payroll:use', 'a company''s system roles carry it');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'payroll.report_exported'), 1::bigint,
  'payroll.report_exported is an app audit action');

-- y1 holds the payroll role; f1 holds the finance viewer's (payroll.runs.view, payroll.salary.view).
\set y1 '00000000-0000-7000-8000-000000000f14'
\set fv '00000000-0000-7000-8000-000000000f15'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'y1', :'tp', 'y1@sigma.example', 'Y one', 'active'), (:'fv', :'tp', 'fv@sigma.example', 'F one', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tp', :'y1', r.id, true, :'p1' FROM roles r WHERE r.tenant_id = :'tp' AND r.key = 'payroll';
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tp', :'fv', r.id, true, :'p1' FROM roles r WHERE r.tenant_id = :'tp' AND r.key = 'finance_viewer';
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tp', :'y1', sha256(convert_to(repeat('c3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tp', :'fv', sha256(convert_to(repeat('c4', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

\set f1 '00000000-0000-7000-8000-000000000ff1'
\set f2 '00000000-0000-7000-8000-000000000ff2'

-- Reading payroll is not exporting it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c4', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('payroll_report', %L, 'payroll-register-2026-11.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'the finance viewer cannot export a payroll table');
ROLLBACK;

-- Payroll can, as a private export file.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT outcome AS o1, export_id AS x1 FROM app.record_export('payroll_report', :'f1', 'payroll-register-2026-11.csv', 'text/csv', 40, sha256('x'), 3,
  '{"report":"register"}') \gset
SELECT pg_temp.assert_true(app.bound_user_downloads_file(:'f1'), 'the starter downloads it');
COMMIT;
SELECT pg_temp.assert_eq(:'o1'::text, 'ok', 'recorded');
SELECT pg_temp.assert_eq((SELECT kind || ':' || status FROM export_jobs WHERE id = :'x1'), 'payroll_report:succeeded', 'a payroll report export');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c4', 32)) \gset
SELECT pg_temp.assert_true(NOT app.bound_user_downloads_file(:'f1'), 'nobody else downloads it');
ROLLBACK;
