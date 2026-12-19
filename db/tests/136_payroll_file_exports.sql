-- Migration 00114 (Z-09b2; owner decision D-08; KL-27): the payroll files (the bank advice and
-- the statutory files) are exports with their own permissions, recorded as private export files
-- under the export limits, in the text, CSV or PDF they are.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set P1 '00000000-0000-7000-8000-000000000f01'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('invitation_max_seconds', 604800, current_date, 'synthetic test value'),
  ('job_token_seconds', 3600, current_date, 'synthetic test value'),
  ('export_max_rows', 100, current_date, 'synthetic test value'),
  ('export_daily_starts', 10, current_date, 'synthetic test value'),
  ('export_file_seconds', 86400, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'P1', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('a1', 32), 'Chi', NULL, 'chi', 'CHI', 'Asia/Kolkata', 'c1@chi.example', 'C one') AS tc \gset
RESET ROLE;
SELECT first_admin_user_id AS c1 FROM tenants WHERE id = :'tc' \gset
UPDATE invitations SET accepted_at = now() WHERE user_id = :'c1';
UPDATE users SET status = 'active' WHERE id = :'c1';

-- The codes: sensitive, held by Payroll, assignable by an org admin.
SELECT pg_temp.assert_eq((SELECT string_agg(code || ':' || sensitive || ':' || delegation_policy, ',' ORDER BY code) FROM app.permission_codes
  WHERE code IN ('payroll.bank_advice.export', 'payroll.filings.export')),
  'payroll.bank_advice.export:true:admin_assignable,payroll.filings.export:true:admin_assignable', 'two sensitive export codes');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code, grant_kind)
  FROM app.default_role_permissions WHERE permission_code IN ('payroll.bank_advice.export', 'payroll.filings.export')),
  'org_admin:payroll.bank_advice.export:may_assign,org_admin:payroll.filings.export:may_assign,payroll:payroll.bank_advice.export:use,payroll:payroll.filings.export:use',
  'Payroll holds them; an org admin may assign them');
SELECT pg_temp.assert_eq((SELECT count(*) FROM role_permissions rp JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id
  WHERE rp.tenant_id = :'tc' AND r.key = 'payroll' AND rp.permission_code IN ('payroll.bank_advice.export', 'payroll.filings.export')), 2::bigint,
  'a company''s Payroll role carries them');

-- y1 holds the Payroll role for all branches; b1 holds the bank advice code for one branch only;
-- m1 holds payroll.runs.manage only.
\set y1 '00000000-0000-7000-8000-000000000f21'
\set b1 '00000000-0000-7000-8000-000000000f22'
\set m1 '00000000-0000-7000-8000-000000000f23'
\set br '00000000-0000-7000-8000-000000000f31'
\set rb '00000000-0000-7000-8000-000000000f41'
\set rm '00000000-0000-7000-8000-000000000f42'
INSERT INTO branches (id, tenant_id, code, name, city, state) VALUES (:'br', :'tc', 'B1', 'Branch one', 'Pune', 'Maharashtra');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'y1', :'tc', 'y1@chi.example', 'Y one', 'active'), (:'b1', :'tc', 'b1@chi.example', 'B one', 'active'),
  (:'m1', :'tc', 'm1@chi.example', 'M one', 'active');
INSERT INTO roles (id, tenant_id, key, name) VALUES (:'rb', :'tc', 'bank_branch', 'Bank one branch'), (:'rm', :'tc', 'runs_only', 'Runs only');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:'tc', :'rb', 'payroll.bank_advice.export', 'use'), (:'tc', :'rm', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tc', :'y1', r.id, true, :'c1' FROM roles r WHERE r.tenant_id = :'tc' AND r.key = 'payroll';
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:'tc', :'b1', :'rb', false, :'c1'), (:'tc', :'m1', :'rm', true, :'c1');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id)
SELECT :'tc', ur.id, :'br' FROM user_roles ur WHERE ur.tenant_id = :'tc' AND ur.user_id = :'b1';
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tc', :'y1', sha256(convert_to(repeat('d1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tc', :'b1', sha256(convert_to(repeat('d2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tc', :'m1', sha256(convert_to(repeat('d3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

\set f1 '00000000-0000-7000-8000-000000000fe1'
\set f2 '00000000-0000-7000-8000-000000000fe2'
\set f3 '00000000-0000-7000-8000-000000000fe3'
\set f4 '00000000-0000-7000-8000-000000000fe4'

-- payroll.runs.manage alone exports no payroll file; a branch grant is not enough either (the
-- files are company-wide).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('bank_advice', %L, 'bank-advice-2026-11-1.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'payroll.runs.manage alone cannot export the bank advice');
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('statutory_file', %L, 'ECR_2026-11_X_VERIFY-BEFORE-FILING.txt', 'text/plain', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'nor a statutory file');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('bank_advice', %L, 'bank-advice-2026-11-1.csv', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  'ACB04', 'a one-branch grant cannot export the bank advice');
ROLLBACK;

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
-- The name, its extension and the content type agree.
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('statutory_file', %L, 'ECR_2026-11.txt', 'text/csv', 10, sha256('x'), 3, '{}')$$, :'f1'),
  '22023', 'a text file named as CSV is refused');
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('statutory_file', %L, 'a b.pdf', 'application/pdf', 10, sha256('x'), 3, '{}')$$, :'f1'),
  '22023', 'a name with a space is refused');
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('statutory_file', %L, 'a.exe', 'application/pdf', 10, sha256('x'), 3, '{}')$$, :'f1'),
  '22023', 'an unknown extension is refused');
SELECT outcome AS o1, export_id AS x1 FROM app.record_export('statutory_file', :'f1', 'ECR_2026-11_KN12345_VERIFY-BEFORE-FILING.txt', 'text/plain', 40, sha256('x'), 3,
  '{"kind":"ecr","run_id":"00000000-0000-7000-8000-000000000f99"}') \gset
SELECT outcome AS o2 FROM app.record_export('bank_advice', :'f2', 'bank-advice-2026-11-batch-1.csv', 'text/csv', 40, sha256('x'), 2, '{}') \gset
SELECT outcome AS o3 FROM app.record_export('statutory_file', :'f3', 'Form130_PartBC_DRAFT_2026-27_E1_VERIFY-BEFORE-FILING.pdf', 'application/pdf', 40, sha256('x'), 1, '{}') \gset
-- An empty file is not kept (the API answers with the warnings and no file instead).
SELECT pg_temp.assert_fails(format($$SELECT * FROM app.record_export('statutory_file', %L, 'ECR_2026-10_KN12345_VERIFY-BEFORE-FILING.txt', 'text/plain', 0, sha256(''), 0, '{}')$$, :'f4'),
  '22023', 'an empty file is refused');
SELECT pg_temp.assert_true(app.bound_user_downloads_file(:'f1') AND app.bound_user_downloads_file(:'f3'), 'the starter downloads them');
COMMIT;
SELECT pg_temp.assert_eq(:'o1' || '|' || :'o2' || '|' || :'o3', 'ok|ok|ok', 'the payroll files are recorded');
SELECT pg_temp.assert_eq((SELECT string_agg(e.kind || ':' || f.content_type || ':' || f.purpose, ',' ORDER BY f.id) FROM export_jobs e JOIN files f ON f.tenant_id = e.tenant_id AND f.id = e.file_id
  WHERE e.tenant_id = :'tc'), 'statutory_file:text/plain:export,bank_advice:text/csv:export,statutory_file:application/pdf:export', 'each with its own type');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.assert_true(NOT app.bound_user_downloads_file(:'f2'), 'another payroll user cannot download the bank advice');
ROLLBACK;

-- The 7-argument form is gone; only the app records exports.
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_proc WHERE proname = 'record_export'), 1::bigint, 'one record_export');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
  WHERE has_function_privilege(r, 'app.record_export(text,uuid,text,text,bigint,bytea,integer,jsonb)', 'EXECUTE')), 'acube_app', 'only the app records exports');
