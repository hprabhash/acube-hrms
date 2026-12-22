-- Migration 00202 (Z-40a; owner decision D-24 (2), (3); KL-96): who resigned among a period's
-- leavers, within the reader's cover; and a leave request's days inside a period, split at the
-- period's ends with its half days only at its own ends. Red first. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uHr '''00000000-0000-7000-8000-0000000042c1'''
\set uBr '''00000000-0000-7000-8000-0000000042c2'''
\set ria '''00000000-0000-7000-8000-0000000042e1'''
\set tom '''00000000-0000-7000-8000-0000000042e2'''
\set uma '''00000000-0000-7000-8000-0000000042e3'''
\set vik '''00000000-0000-7000-8000-0000000042e4'''
\set wen '''00000000-0000-7000-8000-0000000042e5'''
\set req '''00000000-0000-7000-8000-0000000042f1'''
\set pune '''00000000-0000-7000-8000-0000000042b1'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'z40a-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uBr, :A, 'z40a-branch@tenant-a.example', 'Bindu Branch', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PW', 'Pune west');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, exit_date, status) VALUES
  (:ria, :A, 'ATS-000421', 'Ria', 'R', '2028-01-01', '2031-03-15', 'exited'),
  (:tom, :A, 'ATS-000422', 'Tom', 'T', '2028-01-01', '2031-03-20', 'exited'),
  (:uma, :A, 'ATS-000423', 'Uma', 'U', '2028-01-01', '2031-03-25', 'exited'),
  (:vik, :A, 'ATS-000424', 'Vik', 'V', '2028-01-01', '2031-03-28', 'exited'),
  (:wen, :A, 'ATS-000425', 'Wen', 'W', '2028-01-01', NULL, 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, e, '2028-01-01', :ho, :dep, :des FROM unnest(ARRAY[:ria, :tom, :uma, :vik, :wen]::uuid[]) e;
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000042d1', :A, 'zreports_test', 'Reports test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000042d1', 'reports.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000042a1', :A, :uHr, '00000000-0000-7000-8000-0000000042d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000042a2', :A, :uBr, '00000000-0000-7000-8000-0000000042d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000042a2', :pune);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- Ria resigned; Tom was terminated; Uma left without an exit case; Vik's resignation was withdrawn.
INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
                        final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by, withdrawn_at) VALUES
  (:A, :ria, 'resignation', 'Relocation', '2031-01-14', '2031-03-15', 60, '2031-03-15', '2031-03-15', 0, 0, true, 'clearing', :uHr, :uHr, now(), :uHr, NULL),
  (:A, :tom, 'termination', 'Conduct', '2031-03-20', '2031-03-20', 0, '2031-03-20', '2031-03-20', 0, 0, true, 'clearing', :uHr, :uHr, now(), :uHr, NULL),
  (:A, :vik, 'resignation', 'Changed mind', '2031-01-27', '2031-03-28', 60, '2031-03-28', NULL, NULL, 0, true, 'withdrawn', :uHr, NULL, NULL, :uHr, now());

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

-- D-24 (2): voluntary leavers are those who resigned.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', $$SELECT string_agg(e.first_name, ',' ORDER BY e.first_name) FROM employees e
  WHERE e.id IN (SELECT app.report_voluntary_leavers('2031-03-01', '2031-03-31')) AND e.employee_code BETWEEN 'ATS-000421' AND 'ATS-000425'$$), 'Ria', 'only Ria resigned');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', $$SELECT count(*)::text FROM app.report_voluntary_leavers('2031-03-16', '2031-03-31') v
  WHERE v IN ('00000000-0000-7000-8000-0000000042e1')$$), '0', 'only leavers of the period');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $$SELECT count(*)::text FROM app.report_voluntary_leavers('2031-03-01', '2031-03-31') v
  WHERE v IN ('00000000-0000-7000-8000-0000000042e1')$$), '0', 'never outside the reader''s branches');

-- D-24 (3): Wen's leave from Monday 24 March (afternoon) to Friday 4 April 2031.
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000042f9', :A, 'R40', 'Casual leave 220', true, 12);
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, days, status)
SELECT :req, :A, :wen, '00000000-0000-7000-8000-0000000042f9', '2031-03-24', '2031-04-04', 'second_half',
       app.leave_halves(:A, :wen, '2031-03-24', '2031-04-04', 'second_half', 'full') / 2.0, 'approved';
CREATE FUNCTION pg_temp.working(f date, t date) RETURNS numeric LANGUAGE sql AS $$
  SELECT count(*)::numeric FROM generate_series(f, t, interval '1 day') d
   WHERE NOT extract(isodow FROM d)::smallint = ANY (coalesce((SELECT weekly_off_days FROM leave_settings WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'), '{}'))
$$;
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$SELECT app.report_leave_days_inside(%L, '2031-03-01', '2031-03-31')::text$$, :req)),
  (pg_temp.working('2031-03-24', '2031-03-31') - 0.5)::numeric(4,1)::text, 'March counts its days, the first a half');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$SELECT app.report_leave_days_inside(%L, '2031-04-01', '2031-04-30')::text$$, :req)),
  pg_temp.working('2031-04-01', '2031-04-04')::numeric(4,1)::text, 'April counts the rest');
-- The reader holds reports.view only and cannot read the request itself.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$SELECT (app.report_leave_days_inside(%L, '2031-03-01', '2031-03-31') + app.report_leave_days_inside(%L, '2031-04-01', '2031-04-30'))::text$$, :req, :req)),
  (SELECT days::text FROM leave_requests WHERE id = :req), 'the two parts make the whole');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$SELECT app.report_leave_days_inside(%L, '2031-01-01', '2031-12-31')::text$$, :req)),
  (SELECT days::text FROM leave_requests WHERE id = :req), 'a request inside the period counts whole');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$SELECT app.report_leave_days_inside(%L, '2031-05-01', '2031-05-31')::text$$, :req)), 'null', 'nothing outside it');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($$SELECT app.report_leave_days_inside(%L, '2031-03-01', '2031-03-31')::text$$, :req)), 'null', 'nor outside the reader''s cover');

SELECT 'report definitions (220) passed' AS result;
