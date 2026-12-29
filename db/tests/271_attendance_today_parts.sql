-- Migration 00261 (review of D-77): app.attendance_today_parts, today's work from home and full-day leave
-- for "Attendance today" in one statement over the people the bound user's attendance.view covers
-- (optionally one branch), counting only people employed on the day; and app.users_last_sign_in asks
-- the users.view scope once a user, after the latest sign-in is taken. Red first: before 00261 the
-- parts function does not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set brHQ '''00000000-0000-7000-8000-0000000000a2'''
\set brMU '''00000000-0000-7000-8000-000000027108'''
\set uAll '''00000000-0000-7000-8000-000000027101'''
\set uLtd '''00000000-0000-7000-8000-000000027102'''
\set uNone '''00000000-0000-7000-8000-000000027103'''
\set lt '''00000000-0000-7000-8000-000000027109'''
\set day '''2026-11-10'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'parts-all@tenant-a.example', 'Attendance reader', 'active'),
  (:uLtd, :A, 'parts-ltd@tenant-a.example', 'Head office reader', 'active'),
  (:uNone, :A, 'parts-none@tenant-a.example', 'No rights', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000027110', :A, 'parts_reader', 'Attendance reader', false, false),
  ('00000000-0000-7000-8000-000000027112', :B, 'parts_reader', 'Attendance reader', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000027110', 'attendance.view', 'use'),
  (:B, '00000000-0000-7000-8000-000000027112', 'attendance.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000027113', :A, :uAll, '00000000-0000-7000-8000-000000027110', true, :uAll),
  ('00000000-0000-7000-8000-000000027114', :A, :uLtd, '00000000-0000-7000-8000-000000027110', false, :uAll),
  ('00000000-0000-7000-8000-000000027115', :B, '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000027112', true, '00000000-0000-7000-8000-0000000000b1');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000027114', :brHQ);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLtd, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNone, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, '00000000-0000-7000-8000-0000000000b1', sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:brMU, :A, 'MUP', 'Mumbai parts');
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:lt, :A, 'PCL', 'Parts casual leave', true, 12);

-- e1 head office, work from home. e2 head office, full-day leave. e3 Mumbai, full-day leave.
-- e4 head office, leave from the second half only. e5 head office, on leave but checked in.
-- e6 exited before the day, with leave over it. e7 head office, work from home and leave (counted
-- as working from home). e8 joins after the day, with work from home on it.
WITH x(n, code, branch, joined, exited) AS (VALUES
  (1, 'ATS-027101', :brHQ::uuid, '2025-01-01'::date, NULL::date), (2, 'ATS-027102', :brHQ, '2025-01-01', NULL),
  (3, 'ATS-027103', :brMU, '2025-01-01', NULL), (4, 'ATS-027104', :brHQ, '2025-01-01', NULL),
  (5, 'ATS-027105', :brHQ, '2025-01-01', NULL), (6, 'ATS-027106', :brHQ, '2025-01-01', '2026-11-01'),
  (7, 'ATS-027107', :brHQ, '2025-01-01', NULL), (8, 'ATS-027108', :brHQ, '2026-12-01', NULL)),
e AS (INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, exit_date, status)
      SELECT ('00000000-0000-7000-8000-00000002712' || x.n)::uuid, :A, x.code, 'P' || x.n, 'Test', x.joined, x.exited,
             CASE WHEN x.exited IS NULL THEN 'active' ELSE 'exited' END FROM x RETURNING id, employee_code)
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, e.id, '2025-01-01', x.branch, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'
  FROM e JOIN x ON x.code = e.employee_code;
INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES
  (:A, '00000000-0000-7000-8000-000000027121', :day, :day, 1, 'Plumber', 'approved'),
  (:A, '00000000-0000-7000-8000-000000027127', '2026-11-09', '2026-11-11', 3, 'Plumber', 'approved'),
  (:A, '00000000-0000-7000-8000-000000027128', :day, :day, 1, 'Plumber', 'approved');
INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, status) VALUES
  (:A, '00000000-0000-7000-8000-000000027122', :lt, '2026-11-09', '2026-11-11', 'full', 'full', 3, 'approved'),
  (:A, '00000000-0000-7000-8000-000000027123', :lt, :day, :day, 'full', 'full', 1, 'approved'),
  (:A, '00000000-0000-7000-8000-000000027124', :lt, :day, '2026-11-11', 'second_half', 'full', 1.5, 'approved'),
  (:A, '00000000-0000-7000-8000-000000027125', :lt, :day, :day, 'full', 'full', 1, 'approved'),
  (:A, '00000000-0000-7000-8000-000000027126', :lt, '2026-10-20', '2026-11-20', 'full', 'full', 20, 'approved'),
  (:A, '00000000-0000-7000-8000-000000027127', :lt, :day, :day, 'full', 'full', 1, 'approved');
INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
  (:A, '00000000-0000-7000-8000-000000027125', 'in', '2026-11-10 03:30Z');

CREATE FUNCTION pg_temp.parts(p_token text, p_branch uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE out text;
BEGIN
  PERFORM app.bind_session(p_token);
  SELECT p.work_from_home || ' ' || p.on_leave INTO out FROM app.attendance_today_parts('2026-11-10', p_branch) p;
  RETURN out;
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.parts(text, uuid) TO acube_app;

-- Catalogue.
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || provolatile::text FROM pg_proc WHERE oid = 'app.attendance_today_parts(date, uuid)'::regprocedure), 'true s', 'security definer, stable');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.attendance_today_parts(date, uuid)', 'EXECUTE'), false, 'not for the platform role');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.attendance_today_parts(date, uuid)', 'EXECUTE'), true, 'for the app role');
SELECT pg_temp.assert_eq((SELECT prosrc ~ 'GROUP BY s.user_id\) g' FROM pg_proc WHERE oid = 'app.users_last_sign_in(uuid[])'::regprocedure), true, 'last sign-in: the scope asked once a user, after grouping');

BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.parts(repeat('5', 64), NULL) AS p_all \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.parts(repeat('5', 64), :brHQ) AS p_hq \gset
COMMIT;
-- Work from home: e1 and e7 (e8 not yet joined). On leave: e2 and e3 (e4 a half day, e5 checked in,
-- e6 exited, e7 working from home).
SELECT pg_temp.assert_eq(:'p_all'::text, '2 2', 'all branches');
SELECT pg_temp.assert_eq(:'p_hq'::text, '2 1', 'the head office');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.parts(repeat('6', 64), NULL) AS p_ltd \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.parts(repeat('6', 64), :brMU) AS p_ltd_mu \gset
COMMIT;
SELECT pg_temp.assert_eq(:'p_ltd'::text, '2 1', 'a head-office grant: its people only');
SELECT pg_temp.assert_eq(:'p_ltd_mu'::text, '0 0', 'a head-office grant asking for Mumbai: nobody');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.parts(repeat('8', 64), NULL) AS p_b \gset
COMMIT;
SELECT pg_temp.assert_eq(:'p_b'::text, '0 0', 'the other company sees none of this company');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('7', 64)) \gset
SELECT pg_temp.assert_fails($q$SELECT * FROM app.attendance_today_parts('2026-11-10', NULL)$q$, 'ACB04', 'needs attendance.view');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails($q$SELECT * FROM app.attendance_today_parts('2026-11-10', NULL)$q$, 'ACB04', 'needs a bound session');
COMMIT;
