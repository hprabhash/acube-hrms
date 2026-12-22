-- Migration 00203 (Z-40b1; owner decision D-24 (3), (5)): a saved report may be the timesheet
-- utilisation, assets or help desk report; app.report_leave_days gives each covered person's approved
-- leave days inside a period, for utilisation's available hours, to report readers without leave.view.
-- Red first: before 00203 the check refuses the keys and the function does not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set uHr '''00000000-0000-7000-8000-0000000043c1'''
\set uBr '''00000000-0000-7000-8000-0000000043c2'''
\set xia '''00000000-0000-7000-8000-0000000043e1'''
\set pune '''00000000-0000-7000-8000-0000000043b1'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''
\set lt '''00000000-0000-7000-8000-0000000043f9'''

INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES
  (:A, :ashaUser, 'utilisation', 'Utilisation', 'this_month'),
  (:A, :ashaUser, 'assets', 'Assets', 'this_month'),
  (:A, :ashaUser, 'helpdesk', 'Help desk', 'this_month');
SELECT pg_temp.assert_eq((SELECT string_agg(report_key, ',' ORDER BY report_key) FROM saved_reports WHERE tenant_id = :A AND name IN ('Utilisation', 'Assets', 'Help desk')),
  'assets,helpdesk,utilisation', 'the three reports may be saved');
SELECT pg_temp.assert_fails($q$INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'payroll', 'No', 'this_month')$q$,
  '23514', 'but no other new kind');

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'z40b-hr@tenant-a.example', 'Hari HR', 'active'),
  (:uBr, :A, 'z40b-branch@tenant-a.example', 'Bina Branch', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PE', 'Pune east');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:xia, :A, 'ATS-000431', 'Xia', 'X', '2028-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES (:A, :xia, '2028-01-01', :ho, :dep, :des);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000043d1', :A, 'zutil_test', 'Utilisation test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000043d1', 'reports.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000043a1', :A, :uHr, '00000000-0000-7000-8000-0000000043d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000043a2', :A, :uBr, '00000000-0000-7000-8000-0000000043d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000043a2', :pune);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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

-- Xia: an approved request crossing the end of March, a pending one and a rejected one inside it.
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:lt, :A, 'R41', 'Casual leave 221', true, 12);
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, days, status)
SELECT '00000000-0000-7000-8000-0000000043f1', :A, :xia, :lt, '2031-03-24', '2031-04-04', 'second_half',
       app.leave_halves(:A, :xia, '2031-03-24', '2031-04-04', 'second_half', 'full') / 2.0, 'approved';
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) VALUES
  ('00000000-0000-7000-8000-0000000043f2', :A, :xia, :lt, '2031-03-10', '2031-03-10', 1, 'pending'),
  ('00000000-0000-7000-8000-0000000043f3', :A, :xia, :lt, '2031-03-11', '2031-03-11', 1, 'rejected');

CREATE FUNCTION pg_temp.working(f date, t date) RETURNS numeric LANGUAGE sql AS $$
  SELECT count(*)::numeric FROM generate_series(f, t, interval '1 day') d
   WHERE NOT extract(isodow FROM d)::smallint = ANY (coalesce((SELECT weekly_off_days FROM leave_settings WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'), '{}'))
$$;
\set q '$q$SELECT days::text FROM app.report_leave_days(''2031-03-01'', ''2031-03-31'') WHERE employee_id = ''00000000-0000-7000-8000-0000000043e1''$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app('3', :q),
  (pg_temp.working('2031-03-24', '2031-03-31') - 0.5)::numeric(6,1)::text, 'March counts only the approved days inside it');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', $q$SELECT (a.days + b.days)::text FROM app.report_leave_days('2031-03-01', '2031-03-31') a, app.report_leave_days('2031-04-01', '2031-04-30') b
  WHERE a.employee_id = '00000000-0000-7000-8000-0000000043e1' AND b.employee_id = a.employee_id$q$),
  (SELECT days::numeric(6,1)::text FROM leave_requests WHERE id = '00000000-0000-7000-8000-0000000043f1'), 'March and April make the whole request');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', :q), 'null', 'never outside the reader''s branches');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.report_leave_days('2031-03-01', '2031-03-31')), 0, 'nor to the owner, bound to no one');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.report_leave_days(date, date)', 'EXECUTE')::text, 'false', 'nor the platform role');

SELECT 'operational reports (221) passed' AS result;
