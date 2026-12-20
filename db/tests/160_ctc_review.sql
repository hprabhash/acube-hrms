-- Migration 00138 (Z-24, IMP-257; owner decision D-16b): whoever records salaries learns only whether
-- an employee is a person with a disability for the ESI ceiling, not the professional-tax class;
-- the CTC review's audit actions. Red first: before 00138 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uSal '''00000000-0000-7000-8000-000000160f31'''
\set uOth '''00000000-0000-7000-8000-000000160f32'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSal, :A, 'ctcr-sal@tenant-a.example', 'Salaries', 'active'),
  (:uOth, :A, 'ctcr-oth@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000160f33', :A, 'ctcr_sal_test', 'CTC review salaries test', false, false),
  ('00000000-0000-7000-8000-000000160f34', :A, 'ctcr_oth_test', 'CTC review other test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000160f33', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000160f34', 'employees.bank.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000160f35', :A, :uSal, '00000000-0000-7000-8000-000000160f33', true, :uSal),
  ('00000000-0000-7000-8000-000000160f36', :A, :uOth, '00000000-0000-7000-8000-000000160f34', true, :uSal);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSal, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOth, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employee_pt_exemptions (tenant_id, employee_id, class) VALUES (:A, :asha, 'disability');

CREATE FUNCTION pg_temp.as_app(token text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set sal '''6666666666666666666666666666666666666666666666666666666666666666'''
\set oth '''7777777777777777777777777777777777777777777777777777777777777777'''
\set disabled '$q$SELECT coalesce(string_agg(x::text, '',''), ''-'') FROM app.payroll_esi_disabled(ARRAY[%L]::uuid[]) x$q$'

SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, format(:disabled, :asha)), trim(both '''' from :'asha'), 'whoever records salaries learns of the disability');
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, 'SELECT count(*)::text FROM employee_pt_exemptions'), '0', 'but does not read the class');
SELECT pg_temp.assert_eq(pg_temp.as_app(:oth, format(:disabled, :asha)), '-', 'others learn nothing through it');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:disabled, :asha)), '-', 'nor does another company');
UPDATE employee_pt_exemptions SET class = 'armed_forces' WHERE employee_id = :asha;
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, format(:disabled, :asha)), '-', 'another exemption class is not a disability');

SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'employee_salary.ctc%'),
  'employee_salary.ctc_review_viewed,employee_salary.ctc_revised', 'the review and each revision are audited');
