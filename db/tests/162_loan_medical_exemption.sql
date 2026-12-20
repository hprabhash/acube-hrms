-- Migration 00140 (Z-25d, KL-105; owner decisions D-17 (7) and D-10): a loan's perquisite terms.
-- Payroll (salaries managed in every branch) marks a loan for medical treatment and records what
-- insurance reimbursed; nobody sets their own loan's; the borrower and payroll readers read them; the
-- rule family carries the medical switch. Red first: before 00140 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set uSal '''00000000-0000-7000-8000-000000162f31'''
\set uOth '''00000000-0000-7000-8000-000000162f32'''
\set loan '''00000000-0000-7000-8000-000000162f40'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSal, :A, 'lpt-sal@tenant-a.example', 'Salaries', 'active'),
  (:uOth, :A, 'lpt-oth@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000162f33', :A, 'lpt_sal_test', 'Loan terms salaries test', false, false),
  ('00000000-0000-7000-8000-000000162f34', :A, 'lpt_oth_test', 'Loan terms other test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000162f33', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000162f34', 'employees.bank.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000162f35', :A, :uSal, '00000000-0000-7000-8000-000000162f33', true, :uSal),
  ('00000000-0000-7000-8000-000000162f36', :A, :uOth, '00000000-0000-7000-8000-000000162f34', true, :uSal);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSal, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOth, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employee_loans (id, tenant_id, employee_id, number, kind, principal, months, annual_rate_bp, instalment, total_repayable,
    purpose, rule_from, status, requested_by, decided_by, decided_at, start_period) VALUES
  (:loan, :A, :asha, 'LN-2026-162', 'loan', 300000, 24, 0, 12500, 300000, 'Cancer treatment', '2026-04-01', 'approved', :uAsha, :uSal, now(), '2026-12-01');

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
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set set '$q$INSERT INTO loan_perquisite_terms (tenant_id, loan_id, medical, insurance_reimbursed, reason, set_by) VALUES (%L, %L, %s, %s, ''Specified disease'', %L) ON CONFLICT (tenant_id, loan_id) DO UPDATE SET medical = EXCLUDED.medical, insurance_reimbursed = EXCLUDED.insurance_reimbursed, reason = EXCLUDED.reason, set_by = EXCLUDED.set_by RETURNING set_by::text$q$'

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, format(:set, :A, :loan, 'true', 100000, :uOth)), trim(both '''' from :'uSal'), 'payroll marks a medical loan, recorded as themselves');
COMMIT;
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, format(:set, :A, :loan, 'true', 300001, :uSal)), 'error 23514', 'insurance never above the loan');
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, format(:set, :A, :loan, 'false', 100, :uSal)), 'error 23514', 'insurance only on a medical loan');
SELECT pg_temp.assert_eq(pg_temp.as_app(:oth, format(:set, :A, :loan, 'true', 0, :uOth)), 'error 42501', 'not without managing salaries');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, 'SELECT count(*)::text FROM loan_perquisite_terms'), '1', 'the borrower reads hers');
SELECT pg_temp.assert_eq(pg_temp.as_app(:oth, 'SELECT count(*)::text FROM loan_perquisite_terms'), '0', 'others do not');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM loan_perquisite_terms'), '0', 'nor does another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, format('DELETE FROM loan_perquisite_terms WHERE loan_id = %L RETURNING 1', :loan)), 'error 42501', 'never deleted');

-- The borrower given the permission still cannot set her own.
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000162f37', :A, :uAsha, '00000000-0000-7000-8000-000000162f33', true, :uSal);
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:set, :A, :loan, 'true', 0, :uAsha)), 'error 55000', 'nobody sets their own loan''s terms');

SELECT pg_temp.assert_eq((SELECT rule::text FROM app.statutory_rule_defaults WHERE family = 'loan_perquisite'),
  '{"threshold": "200000.00", "medicalExempt": true}', 'the rule exempts medical loans by default');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'loan.perquisite_terms_set'), '1', 'the audit action');
