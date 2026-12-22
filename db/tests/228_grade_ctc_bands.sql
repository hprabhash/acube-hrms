-- Migration 00210 (Z-41b; KL-118; IMP-340): a grade's CTC band is pay data, read only by payroll
-- salary readers and payroll settings managers and written by an all-branch payroll settings
-- manager; every change is a version of the payroll policy area and the area's lock covers it;
-- app.employee_grade_band gives a person's current grade and band to payroll salary readers. Red
-- first: before 00210 none of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uPay '''00000000-0000-7000-8000-0000000228c1'''
\set uRead '''00000000-0000-7000-8000-0000000228c2'''
\set uOrg '''00000000-0000-7000-8000-0000000228c3'''
\set uAdm '''00000000-0000-7000-8000-0000000228c4'''
\set g1 '''00000000-0000-7000-8000-0000000228a1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'band-pay@tenant-a.example', 'Band payroll', 'active'),
  (:uRead, :A, 'band-read@tenant-a.example', 'Band reader', 'active'),
  (:uOrg, :A, 'band-org@tenant-a.example', 'Band structure', 'active'),
  (:uAdm, :A, 'band-adm@tenant-a.example', 'Band admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000228d1', :A, 'band_pay', 'Band pay', false, false),
  ('00000000-0000-7000-8000-0000000228d2', :A, 'band_read', 'Band read', false, false),
  ('00000000-0000-7000-8000-0000000228d3', :A, 'band_org', 'Band org', false, false),
  ('00000000-0000-7000-8000-0000000228d4', :A, 'band_adm', 'Band adm', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000228d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000228d2', 'payroll.salary.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000228d3', 'organization.structure.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000228d4', 'organization.settings.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :uPay, '00000000-0000-7000-8000-0000000228d1', true, :uPay), (:A, :uRead, '00000000-0000-7000-8000-0000000228d2', true, :uPay),
  (:A, :uOrg, '00000000-0000-7000-8000-0000000228d3', true, :uPay), (:A, :uAdm, '00000000-0000-7000-8000-0000000228d4', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uRead, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uOrg, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uAdm, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
\set pay '''5555555555555555555555555555555555555555555555555555555555555555'''
\set rd '''6666666666666666666666666666666666666666666666666666666666666666'''
\set org '''7777777777777777777777777777777777777777777777777777777777777777'''
\set adm '''8888888888888888888888888888888888888888888888888888888888888888'''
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
INSERT INTO grades (id, tenant_id, code, name, level) VALUES (:g1, :A, 'B228', 'Band two', 2);
\set put '$q$INSERT INTO grade_ctc_bands (tenant_id, grade_id, ctc_min, ctc_max) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000228a1'', %s, %s) ON CONFLICT (tenant_id, grade_id) DO UPDATE SET ctc_min = EXCLUDED.ctc_min, ctc_max = EXCLUDED.ctc_max RETURNING ctc_min::text$q$'

-- 1. Written by the payroll settings manager only, within its checks.
SELECT pg_temp.assert_eq(pg_temp.as_app(:rd, format(:put, 600000, 900000)), 'error 42501', 'a salary reader writes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:put, 900000, 600000)), 'error 23514', 'the minimum is at most the maximum');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:put, 0, 600000)), 'error 23514', 'a minimum above nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:put, 600000, 900000)), '600000.00', 'set');

-- 2. Read by payroll readers only, never by everyone who sees the grades.
SELECT pg_temp.assert_eq(pg_temp.as_app(:rd, $q$SELECT ctc_max::text FROM grade_ctc_bands$q$), '900000.00', 'a salary reader');
SELECT pg_temp.assert_eq(pg_temp.as_app(:org, $q$SELECT count(*)::text FROM grade_ctc_bands$q$), '0', 'a structure viewer sees no band');
SELECT pg_temp.assert_eq(pg_temp.as_app(:org, $q$SELECT count(*)::text FROM grades WHERE code = 'B228'$q$), '1', 'though they see the grade');

-- 3. A version of the payroll area, and its lock covers bands.
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'payroll' AND value::text LIKE '%900000%'), '1', 'a new payroll version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('payroll', 'Band review in progress')$q$), 'locked', 'the admin locks payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:put, 650000, 900000)), 'error ACB11', 'a locked band does not change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('payroll', 'Review finished')$q$), 'unlocked', 'unlocked');

-- 4. A person's grade and band, for salary readers.
INSERT INTO designations (id, tenant_id, name, grade_id) VALUES ('00000000-0000-7000-8000-0000000228e1', :A, 'Band engineer', :g1);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
  SELECT :A, e.id, current_date - 1, (SELECT b.id FROM branches b WHERE b.tenant_id = :A ORDER BY b.id LIMIT 1),
         (SELECT d.id FROM departments d WHERE d.tenant_id = :A ORDER BY d.id LIMIT 1), '00000000-0000-7000-8000-0000000228e1'
    FROM employees e WHERE e.employee_code = 'ATS-000001';
SELECT id AS emp FROM employees WHERE employee_code = 'ATS-000001' \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:rd, format($q$SELECT concat_ws(' ', grade_code, ctc_min, ctc_max) FROM app.employee_grade_band(%L)$q$, :'emp')), 'B228 600000.00 900000.00', 'the band of the person''s grade');
SELECT pg_temp.assert_eq(pg_temp.as_app(:org, format($q$SELECT count(*)::text FROM app.employee_grade_band(%L)$q$, :'emp')), '0', 'nothing for anyone else');

SELECT 'grade ctc bands (228) passed' AS result;
