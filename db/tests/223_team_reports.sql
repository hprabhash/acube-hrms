-- Migration 00205 (Z-40c1; owner decision D-24 (6); KL-96): a manager's team reports count leave by its
-- days inside the period (D-24 (3)), so app.report_leave_days_inside also answers a manager for their
-- current direct reports (app.bound_user_reports), and nobody else. Red first: before 00205 it answers
-- reports.view holders only. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uMo '''00000000-0000-7000-8000-0000000044c1'''
\set uNo '''00000000-0000-7000-8000-0000000044c2'''
\set mo '''00000000-0000-7000-8000-0000000044e1'''
\set xu '''00000000-0000-7000-8000-0000000044e2'''
\set no '''00000000-0000-7000-8000-0000000044e3'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''
\set req '''00000000-0000-7000-8000-0000000044f1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMo, :A, 'z40c-mo@tenant-a.example', 'Mo Manager', 'active'),
  (:uNo, :A, 'z40c-no@tenant-a.example', 'Nora Other', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:mo, :A, :uMo, 'ATS-000441', 'Mo', 'M', '2028-01-01', 'active'),
  (:no, :A, :uNo, 'ATS-000443', 'Nora', 'O', '2028-01-01', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:xu, :A, 'ATS-000442', 'Xu', 'X', '2028-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :mo, '2020-01-01', :ho, :dep, :des, NULL),
  (:A, :no, '2020-01-01', :ho, :dep, :des, NULL),
  (:A, :xu, '2020-01-01', :ho, :dep, :des, :mo);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMo, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNo, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat(tok, 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000044f9', :A, 'R42', 'Casual leave 223', true, 12);
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
SELECT :req, :A, :xu, '00000000-0000-7000-8000-0000000044f9', '2031-03-30', '2031-04-03',
       app.leave_halves(:A, :xu, '2031-03-30', '2031-04-03', 'full', 'full') / 2.0, 'approved';
CREATE FUNCTION pg_temp.working(f date, t date) RETURNS numeric LANGUAGE sql AS $$
  SELECT count(*)::numeric FROM generate_series(f, t, interval '1 day') d
   WHERE NOT extract(isodow FROM d)::smallint = ANY (coalesce((SELECT weekly_off_days FROM leave_settings WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'), '{}'))
$$;

\set q '$q$SELECT app.report_leave_days_inside(''00000000-0000-7000-8000-0000000044f1'', ''2031-03-01'', ''2031-03-31'')::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app('5', :q), pg_temp.working('2031-03-30', '2031-03-31')::numeric(4,1)::text,
  'Xu''s manager counts the days of the request inside March');
SELECT pg_temp.assert_eq(pg_temp.as_app('6', :q), 'null', 'another employee, manager of no one, counts nothing');

SELECT 'team reports (223) passed' AS result;
