-- Migration 00153 (Z-27c; owner decisions D-14 and D-10): the settlement's statutory heads. The rule
-- family exit_compensation is seeded and accepted; a settlement records a retrenchment or a dismissal
-- for misconduct, never both; app.persons_employed_max gives the most persons on the rolls on one day
-- of a period, to all-branch payroll run managers only. Red first: before 00153 none of it exists.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.statutory_rule_defaults WHERE family = 'exit_compensation'), '1', 'the family is seeded');
SELECT pg_temp.assert_eq((SELECT rule->>'retrenchmentDaysPerYear' FROM app.statutory_rule_defaults WHERE family = 'exit_compensation'), '15', '15 days a year');
SELECT pg_temp.assert_eq((SELECT tag FROM app.statutory_rule_defaults WHERE family = 'exit_compensation'), 'S', 'from secondary sources');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%exit_compensation%' FROM pg_constraint WHERE conname = 'statutory_rule_versions_family_check')::text,
  'true', 'a company version may be of the family');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'settlements_termination_record_check'),
  'CHECK ((NOT (retrenchment AND misconduct)))', 'never both');
SELECT pg_temp.assert_eq((has_column_privilege('acube_app', 'settlements', 'retrenchment', 'INSERT') AND has_column_privilege('acube_app', 'settlements', 'misconduct', 'INSERT')
  AND NOT has_column_privilege('acube_app', 'settlements', 'retrenchment', 'UPDATE'))::text, 'true', 'inserted with the settlement, never updated');

-- 2090: Ira and Jai join on 1 January, Jai leaves on 31 March, Kiran joins on 1 June. The peak is
-- 1 January: everyone on the rolls through the year, plus Jai.
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date) VALUES
  ('00000000-0000-7000-8000-000000017301', :A, 'ATS-017301', 'Ira', 'I', 'ira-173@tenant-a.example', '2090-01-01', 'active', NULL),
  ('00000000-0000-7000-8000-000000017302', :A, 'ATS-017302', 'Jai', 'J', 'jai-173@tenant-a.example', '2090-01-01', 'exited', '2090-03-31'),
  ('00000000-0000-7000-8000-000000017303', :A, 'ATS-017303', 'Kiran', 'K', 'kiran-173@tenant-a.example', '2090-06-01', 'active', NULL);
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000017311', :A, 'pay-173@tenant-a.example', 'Payroll', 'active'),
  ('00000000-0000-7000-8000-000000017312', :A, 'branch-173@tenant-a.example', 'Branch payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000017313', :A, 'pay_test', 'Payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000017313', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000017315', :A, '00000000-0000-7000-8000-000000017311', '00000000-0000-7000-8000-000000017313', true,
   '00000000-0000-7000-8000-000000017311'),
  ('00000000-0000-7000-8000-000000017316', :A, '00000000-0000-7000-8000-000000017312', '00000000-0000-7000-8000-000000017313', false,
   '00000000-0000-7000-8000-000000017311');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, '00000000-0000-7000-8000-000000017311', sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, '00000000-0000-7000-8000-000000017312', sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.peak_as(token text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  SELECT app.persons_employed_max('2090-01-01', '2090-12-31')::text INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
SELECT pg_temp.assert_eq(pg_temp.peak_as(repeat('e', 64)),
  ((SELECT count(*) FROM employees WHERE tenant_id = :A AND joining_date <= '2090-01-01' AND (exit_date IS NULL OR exit_date >= '2090-12-31')) + 1)::text,
  'the peak is 1 January, with Jai');
SELECT pg_temp.assert_eq(pg_temp.peak_as(repeat('f', 64)), '0', 'a branch-limited run manager gets nothing');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.persons_employed_max(date, date)', 'EXECUTE')::text, 'false', 'not for acube_platform');
