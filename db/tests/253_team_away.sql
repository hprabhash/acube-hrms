-- Migration 00239 (LVE-006; IMP-384; Leave.dc.html "Who's away this week · Your team"): any employee
-- sees who on their team is away in a week. The team is their reporting manager, the colleagues who
-- report to the same manager, and their own direct reports. Others' approved leave and work from
-- home show; their own pending requests show too; nobody's leave type or reason. At most 14 days.
-- Red first: before 00239 app.team_away does not exist. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-0000000253c3'''
\set uRavi '''00000000-0000-7000-8000-0000000253c4'''
\set mohan '''00000000-0000-7000-8000-0000000253f1'''
\set ravi '''00000000-0000-7000-8000-0000000253f2'''
\set kiran '''00000000-0000-7000-8000-0000000253f3'''
\set priya '''00000000-0000-7000-8000-0000000253f4'''
\set lt '''00000000-0000-7000-8000-0000000253e1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'ta-mohan@tenant-a.example', 'Mohan M', 'active'),
  (:uRavi, :A, 'ta-ravi@tenant-a.example', 'Ravi K', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:mohan, :A, :uMgr, 'ATS-000531', 'Mohan', 'M', '2024-01-08', 'active'),
  (:ravi, :A, :uRavi, 'ATS-000532', 'Ravi', 'K', '2025-01-06', 'active'),
  (:kiran, :A, NULL, 'ATS-000533', 'Kiran', 'S', '2025-01-06', 'active'),
  (:priya, :A, NULL, 'ATS-000534', 'Priya', 'R', '2025-01-06', 'active');
-- Asha and Ravi report to Mohan; Kiran reports to Asha; Priya to nobody.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
SELECT :A, e, '2025-01-06', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', m
  FROM (VALUES (:asha::uuid, :mohan::uuid), (:ravi::uuid, :mohan::uuid), (:kiran::uuid, :asha::uuid), (:priya::uuid, NULL::uuid), (:mohan::uuid, NULL::uuid)) v (e, m);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set mgr '''3333333333333333333333333333333333333333333333333333333333333333'''
\set rv '''4444444444444444444444444444444444444444444444444444444444444444'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:lt, :A, 'TAS', 'Sick leave', true, 12);
INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, reason, status) VALUES
  (:A, :ravi, :lt, '2031-03-04', '2031-03-05', 'full', 'full', 2, 'Fever', 'approved'),
  (:A, :ravi, :lt, '2031-03-06', '2031-03-06', 'full', 'full', 1, 'Check-up', 'pending'),
  (:A, :ravi, :lt, '2031-03-03', '2031-03-03', 'full', 'full', 1, 'Turned down', 'rejected'),
  (:A, :ravi, :lt, '2031-04-01', '2031-04-01', 'full', 'full', 1, 'Later', 'approved'),
  (:A, :mohan, :lt, '2031-02-27', '2031-03-10', 'full', 'full', 8, 'Travel', 'approved'),
  (:A, :priya, :lt, '2031-03-04', '2031-03-04', 'full', 'full', 1, 'Elsewhere', 'approved');
INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES
  (:A, :asha, '2031-03-07', '2031-03-07', 1, 'Plumber visit', 'pending'),
  (:A, :kiran, '2031-03-03', '2031-03-03', 1, 'Internet at home', 'approved');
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
\set week '$q$SELECT string_agg(display_name || '' '' || relation || '' '' || kind || '' '' || status || '' '' || start_date || ''..'' || end_date, ''; '' ORDER BY start_date, display_name, kind) FROM app.team_away(''2031-03-03'', ''2031-03-07'')$q$'

-- 1. Asha: her manager, her colleague's approved leave, her report's work from home, her own pending request.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :week),
  'Mohan M manager leave approved 2031-02-27..2031-03-10; Kiran S report wfh approved 2031-03-03..2031-03-03; Ravi K peer leave approved 2031-03-04..2031-03-05; Asha A self wfh pending 2031-03-07..2031-03-07',
  'Asha sees her team, not Priya, nor a pending, rejected or later request of Ravi''s');
-- 2. Ravi: his manager, his own pending request; not Asha's pending one, nor Asha's report.
SELECT pg_temp.assert_eq(pg_temp.as_app(:rv, :week),
  'Mohan M manager leave approved 2031-02-27..2031-03-10; Ravi K self leave approved 2031-03-04..2031-03-05; Ravi K self leave pending 2031-03-06..2031-03-06',
  'Ravi sees his team');
-- 3. Mohan: his two reports; they are his direct reports, so their approved requests show.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, :week),
  'Mohan M self leave approved 2031-02-27..2031-03-10; Ravi K report leave approved 2031-03-04..2031-03-05',
  'Mohan sees his reports, not their reports');
-- 4. Nothing of the type or the reason; a window of at most 14 days, in order; a session.
SELECT pg_temp.assert_eq(pg_get_function_result('app.team_away(date, date)'::regprocedure) ~ '(reason|leave_type|type_)', false, 'no type or reason column');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM app.team_away('2031-03-01', '2031-03-15')$q$), 'error 22023', 'at most 14 days');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM app.team_away('2031-03-07', '2031-03-03')$q$), 'error 22023', 'the end on or after the start');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.team_away(date, date)', 'EXECUTE'), true, 'the app calls it');
SELECT pg_temp.assert_eq(has_function_privilege('acube_worker', 'app.team_away(date, date)', 'EXECUTE'), false, 'the worker does not');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.team_away(date, date)', 'EXECUTE'), false, 'nor the platform');
