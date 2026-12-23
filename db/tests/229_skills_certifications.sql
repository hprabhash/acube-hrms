-- Migration 00211 (Z-41c1; KL-117; IMP-341): skills and certifications. The employee and HR
-- managing their records write them; records viewers and the reporting manager read them, nobody
-- else; the reporting manager, never the employee, endorses a skill, and a change of name, category
-- or proficiency clears it; HR managing the records, never the employee, verifies a certification,
-- and any change clears it; a certificate is one of the employee's own documents; who endorsed or
-- verified changes only through the functions. Red first: before 00211 none of this exists.
-- Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000229c1'''
\set uView '''00000000-0000-7000-8000-0000000229c2'''
\set uMgr '''00000000-0000-7000-8000-0000000229c3'''
\set uRavi '''00000000-0000-7000-8000-0000000229c4'''
\set mohan '''00000000-0000-7000-8000-0000000229f1'''
\set ravi '''00000000-0000-7000-8000-0000000229f2'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'sk-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uView, :A, 'sk-view@tenant-a.example', 'Vani Viewer', 'active'),
  (:uMgr, :A, 'sk-mohan@tenant-a.example', 'Mohan M', 'active'),
  (:uRavi, :A, 'sk-ravi@tenant-a.example', 'Ravi K', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:mohan, :A, :uMgr, 'ATS-000291', 'Mohan', 'M', '2024-01-08', 'active'),
  (:ravi, :A, :uRavi, 'ATS-000292', 'Ravi', 'K', '2025-01-06', 'active');
-- Asha reports to Mohan; Ravi reports to nobody.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :asha, '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :mohan),
  (:A, :ravi, '2025-01-06', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL),
  (:A, :mohan, '2024-01-08', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000229d1', :A, 'sk_hr_test', 'Skills HR test', false, false),
  ('00000000-0000-7000-8000-0000000229d2', :A, 'sk_view_test', 'Skills viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000229d1', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000229d2', 'employees.records.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000229e1', :A, :uHr, '00000000-0000-7000-8000-0000000229d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000229e2', :A, :uView, '00000000-0000-7000-8000-0000000229d2', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set vw '''2222222222222222222222222222222222222222222222222222222222222222'''
\set mgr '''3333333333333333333333333333333333333333333333333333333333333333'''
\set rv '''4444444444444444444444444444444444444444444444444444444444444444'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set addSkill '$q$INSERT INTO employee_skills (tenant_id, employee_id, name, category, proficiency, years, created_by, updated_by) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', %L, ''cloud_devops'', 3, 4, app.current_user_id(), app.current_user_id()) RETURNING id::text$q$'

-- 1. Writers: the employee and HR; not a viewer, the manager or a colleague.
SELECT pg_temp.as_app(:ashaT, format(:addSkill, 'Kubernetes')) AS sk \gset
SELECT pg_temp.assert_eq(length(:'sk'), 36, 'the employee adds a skill');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:addSkill, 'Terraform')) ~ '^[0-9a-f-]{36}$', true, 'HR adds one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addSkill, 'kubernetes')), 'error 23505', 'one skill of a name, ignoring case');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, format(:addSkill, 'Go')), 'error 42501', 'a viewer writes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:addSkill, 'Go')), 'error 42501', 'nor the manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:rv, format(:addSkill, 'Go')), 'error 42501', 'nor a colleague');

-- 2. Readers: the employee, HR, viewers and the reporting manager; nobody else.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT count(*)::text FROM employee_skills$q$), '2', 'the manager reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, $q$SELECT count(*)::text FROM employee_skills$q$), '2', 'a viewer reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:rv, $q$SELECT count(*)::text FROM employee_skills$q$), '0', 'a colleague reads none');

-- 3. Endorsement: the manager only; a change of level clears it; the columns are the function's.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.endorse_skill(%L, true)$q$, :'sk')), 'forbidden', 'not one''s own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT app.endorse_skill(%L, true)$q$, :'sk')), 'forbidden', 'nor HR');
SELECT pg_temp.assert_eq(pg_temp.as_app(:rv, format($q$SELECT app.endorse_skill(%L, true)$q$, :'sk')), 'not_found', 'a colleague sees no skill');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT app.endorse_skill(%L, true)$q$, :'sk')), 'ok', 'the manager endorses');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT app.endorse_skill(%L, true)$q$, :'sk')), 'unchanged', 'once');
SELECT pg_temp.assert_eq((SELECT endorsed_by = :uMgr FROM employee_skills WHERE id = :'sk'), true, 'stamped with the manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$UPDATE employee_skills SET endorsed_by = app.current_user_id() WHERE id = %L RETURNING 1$q$, :'sk')), 'error 42501', 'nobody writes the endorsement');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$UPDATE employee_skills SET years = 5, updated_by = app.current_user_id() WHERE id = %L RETURNING (endorsed_by IS NOT NULL)::text || version$q$, :'sk')), 'true2', 'more years keep it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$UPDATE employee_skills SET proficiency = 4, updated_by = app.current_user_id() WHERE id = %L RETURNING (endorsed_by IS NOT NULL)::text || version$q$, :'sk')), 'false3', 'a new level clears it');

-- 4. Certifications: dates in order, the certificate the employee's own, HR verifies, a change clears it.
\set addCert '$q$INSERT INTO employee_certifications (tenant_id, employee_id, name, issuer, issued_on, expires_on, document_id, created_by, updated_by) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', ''CKA'', ''The Linux Foundation'', %L, %L, %s, app.current_user_id(), app.current_user_id()) RETURNING id::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addCert, '2026-05-01', '2026-04-01', 'NULL')), 'error 23514', 'expiry not before issue');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addCert, '2026-05-01', '2028-05-01', quote_literal('00000000-0000-7000-8000-0000000229bf'))), 'error 23503', 'a certificate that is not hers');
SELECT pg_temp.as_app(:ashaT, format(:addCert, '2026-05-01', '2028-05-01', 'NULL')) AS ct \gset
SELECT pg_temp.assert_eq(length(:'ct'), 36, 'the employee adds a certification');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.verify_certification(%L)$q$, :'ct')), 'forbidden', 'not one''s own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT app.verify_certification(%L)$q$, :'ct')), 'forbidden', 'nor the manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, format($q$SELECT app.verify_certification(%L)$q$, :'ct')), 'forbidden', 'nor a viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT app.verify_certification(%L)$q$, :'ct')), 'ok', 'HR verifies');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT app.verify_certification(%L)$q$, :'ct')), 'unchanged', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$UPDATE employee_certifications SET expires_on = '2029-05-01', updated_by = app.current_user_id() WHERE id = %L RETURNING (verified_by IS NOT NULL)::text || version$q$, :'ct')), 'false2', 'a change clears it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:rv, $q$SELECT count(*)::text FROM employee_certifications$q$), '0', 'a colleague reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$DELETE FROM employee_certifications WHERE id = %L RETURNING 'gone'$q$, :'ct')), 'gone', 'the employee removes it');

SELECT 'skills and certifications (229) passed' AS result;
