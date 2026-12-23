-- Migration 00217 (Z-43a, IMP-351; D-37, D-32 (2)): app.app_import_employee keeps a given code
-- exactly as legacy (moving the counter past one in the company's format), issues one when blank,
-- needs records manage covering the branch, and audits the row as imported;
-- app.employee_codes_taken sees codes across the platform for records managers only. Red first:
-- before 00217 neither function exists.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set hr '''00000000-0000-7000-8000-000000023401'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:hr, :A, 'imp-hr@tenant-a.example', 'HR', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000023410', :A, 'imp_hr', 'HR', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000023410', 'employees.records.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :hr, '00000000-0000-7000-8000-000000023410', true, :hr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :hr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.import(tok text, code text, first text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    SELECT i.employee_code INTO v FROM app.app_import_employee(code, first, NULL, 'K', NULL, NULL, NULL, NULL, '2024-04-01', 'active',
      '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL) i;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.taken(tok text, codes text[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  SELECT array_to_string(app.employee_codes_taken(codes), ',') INTO v;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;

SELECT pg_temp.assert_eq(pg_temp.import(repeat('a', 64), 'EMP/7', 'Nobody'), 'error ACB04', 'an employee without records manage cannot import');
SELECT pg_temp.assert_eq(pg_temp.import(repeat('3', 64), 'emp/7', 'Kavya'), 'EMP/7', 'a legacy code is kept exactly, in capitals');
SELECT pg_temp.assert_eq((SELECT code_legacy FROM employees WHERE employee_code = 'EMP/7'), true, 'and marked legacy');
SELECT pg_temp.assert_eq(pg_temp.import(repeat('3', 64), 'ATS-000040', 'Lata'), 'ATS-000040', 'a code in the company''s format is kept');
SELECT pg_temp.assert_eq((SELECT next_value FROM employee_id_sequences WHERE tenant_id = :A), 41, 'and moves the counter past it');
SELECT pg_temp.assert_eq(pg_temp.import(repeat('3', 64), NULL, 'Mani'), 'ATS-000041', 'a blank code is issued by the counter');
SELECT pg_temp.assert_eq((SELECT code_legacy FROM employees WHERE employee_code = 'ATS-000041'), false, 'and is not legacy');
SELECT pg_temp.assert_eq(pg_temp.import(repeat('3', 64), 'TBX-000001', 'Copy'), 'error 23505', 'another company''s code is refused');
SELECT pg_temp.assert_eq(pg_temp.import(repeat('3', 64), 'bad code!', 'Odd'), 'error 23514', 'a legacy code outside the allowed characters is refused');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'employee.created' AND details ->> 'imported' = 'true'), 3::bigint,
  'each imported employee is audited as imported');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_positions p JOIN employees e ON e.id = p.employee_id
   WHERE e.employee_code IN ('EMP/7', 'ATS-000040', 'ATS-000041') AND p.branch_id = :hq AND p.effective_from = '2024-04-01'), 3::bigint,
  'each with a position from the joining date');
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.taken(repeat('3', 64), ARRAY['TBX-000001', 'EMP/7', 'NEW-1']), 'EMP/7,TBX-000001', 'codes taken anywhere, for a records manager');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.taken(repeat('a', 64), ARRAY['TBX-000001', 'EMP/7']), '', 'nothing for anyone else');
COMMIT;
