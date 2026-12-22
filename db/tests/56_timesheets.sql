-- S12 migration 00026 (IMP-068): timesheet access. Only the employee writes entries, on
-- projects assigned to them that day, within 12 actual hours a day, while the week is a
-- draft or rejected; only the week's approver, never the employee, decides it; an approved
-- week never changes. Weeks and entries are seen by the employee, the reporting manager,
-- timesheets.view holders covering the employee, and the approver. Red first: before 00026
-- none of these tables or rules exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaU '''00000000-0000-7000-8000-0000000000a1'''
\set uMgr '''00000000-0000-7000-8000-000000000e01'''
\set uHr '''00000000-0000-7000-8000-000000000e02'''
\set uOther '''00000000-0000-7000-8000-000000000e03'''
\set eMgr '''00000000-0000-7000-8000-000000000e04'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'ts-manager@tenant-a.example', 'Manager', 'active'),
  (:uHr, :A, 'ts-hr@tenant-a.example', 'HR', 'active'),
  (:uOther, :A, 'ts-other@tenant-a.example', 'Other', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id) VALUES
  (:eMgr, :A, 'ATS-000095', 'Timesheet', 'Manager', '2026-01-01', :uMgr);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
  VALUES (:A, :asha, '2026-01-01', :hq, :dept, :desig, :eMgr);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000e10', :A, 'timesheet_test', 'Timesheet test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000e10', 'timesheets.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000e11', :A, :uHr, '00000000-0000-7000-8000-000000000e10', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.do_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE || ' ' || SQLERRM;
END
$$;

\set cl '''00000000-0000-7000-8000-000000000e20'''
\set p1 '''00000000-0000-7000-8000-000000000e21'''
\set p2 '''00000000-0000-7000-8000-000000000e22'''
\set wk '''00000000-0000-7000-8000-000000000e30'''
INSERT INTO clients (id, tenant_id, code, name) VALUES (:cl, :A, 'TSC', 'Timesheet client');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable) VALUES
  (:p1, :A, :cl, 'TSP1', 'Assigned', '2026-01-01', true), (:p2, :A, :cl, 'TSP2', 'Not assigned', '2026-01-01', true);
-- Asha is on P1 until Wednesday 2 December 2026.
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable) VALUES
  (:A, :p1, :asha, '2026-11-01', '2026-12-02', 100, true);

-- Weeks start on Monday; only the employee opens her own.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES (%L, %L, '2026-12-01') RETURNING 'ok'$q$, :A, :asha)), 'error 23514', 'a week starts on a Monday');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES (%L, %L, '2026-11-30') RETURNING 'ok'$q$, :A, :asha)), 'error 42501', 'nobody opens a week for someone else');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start) VALUES (%L, %L, %L, '2026-11-30') RETURNING status$q$, :wk, :A, :asha)), 'draft', 'Asha opens 30 Nov as a draft');

-- Entries: on an assigned project and day, inside the week, at most 12 hours a day.
CREATE FUNCTION pg_temp.entry(d text, p uuid, hrs text) RETURNS text LANGUAGE sql AS $$
  SELECT format($q$INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, jira_ref, title, estimated_hours, actual_hours)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e30', '00000000-0000-7000-8000-0000000000a5', %L, %L, 'KRT-1051', 'Work', 1, %s) RETURNING 'ok'$q$, d, p, hrs)
$$;
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), pg_temp.entry('2026-11-30', :p1, '8')), 'ok', 'Asha logs 8 hours on Monday');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), pg_temp.entry('2026-11-30', :p1, '4.25')), 'error 23514', 'not more than 12 hours a day');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), pg_temp.entry('2026-11-30', :p1, '4')), 'ok', 'exactly 12 is allowed');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), pg_temp.entry('2026-12-01', :p2, '1')), 'error 23514', 'only on an assigned project');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), pg_temp.entry('2026-12-03', :p1, '1')), 'error 23514', 'only while assigned');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), pg_temp.entry('2026-12-07', :p1, '1')), 'error 23514', 'only inside the week');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), pg_temp.entry('2026-12-01', :p1, '1.1')), 'error 23514', 'hours are in quarters');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), replace(pg_temp.entry('2026-12-01', :p1, '1'), 'KRT-1051', 'krt 1051')), 'error 23514', 'a Jira reference looks like KRT-1051');
-- Review CL-S12-1 #4: never on a closed project, even while assigned.
UPDATE projects SET status = 'closed' WHERE id = :p1;
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), pg_temp.entry('2026-12-01', :p1, '1')), 'error 23514', 'not on a closed project');
UPDATE projects SET status = 'active' WHERE id = :p1;
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), pg_temp.entry('2026-12-01', :p1, '1')), 'error 42501', 'nobody else writes her entries, not even the manager');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE timesheet_entries SET actual_hours = 5 WHERE actual_hours = 4 RETURNING 1) SELECT count(*)::text FROM u'), 'error 23514', 'an edit keeps the day within 12 hours');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), 'WITH u AS (UPDATE timesheet_entries SET actual_hours = 3 WHERE actual_hours = 4 RETURNING 1) SELECT count(*)::text FROM u'), '1', 'and may lower it');

-- Readers.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), 'SELECT count(*)::text FROM timesheet_entries'), '2', 'the reporting manager sees her entries');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), 'SELECT count(*)::text FROM timesheet_weeks'), '1', 'a timesheets.view holder covering her sees the week');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM timesheet_entries'), '0', 'others see no entries');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM timesheet_weeks'), '0', 'nor weeks');

-- Submit: the employee routes it to the approver (here Other, who is not her manager).
-- Review CL-S12-1 #3: a week is submitted only with its own pending timesheet request.
SELECT pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id) VALUES (%L, 'leave.request', %L, %L) RETURNING id::text$q$, :A, :wk, :ashaU)) AS other \gset
\set other '''':other''''
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$WITH u AS (UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = %L, submitted_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$, :other)), 'error 23514', 'not with a request of another type');
SELECT pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id) VALUES (%L, 'timesheet.week', %L, %L) RETURNING id::text$q$, :A, :wk, :ashaU)) AS apr \gset
\set apr '''':apr''''
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (%L, %L, 1, %L) RETURNING 'ok'$q$, :A, :apr, :uOther)), 'ok', 'Asha routes the week');
-- 00075 (IMP-160, BR-TIM-001): Monday's 12 hours pass the 9-hour note threshold, so one entry carries a note.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), $q$UPDATE timesheet_entries SET note = 'Release night' WHERE id = (SELECT id FROM timesheet_entries WHERE work_date = '2026-11-30' ORDER BY id LIMIT 1) RETURNING 'ok'$q$), 'ok', 'Asha notes the long Monday');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$WITH u AS (UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = %L, submitted_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$, :apr)), '1', 'Asha submits it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$WITH u AS (UPDATE timesheet_weeks SET status = 'approved' RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 42501', 'Asha never approves her own week');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), pg_temp.entry('2026-12-01', :p1, '1')), 'error 23514', 'a submitted week takes no entries');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (DELETE FROM timesheet_entries RETURNING 1) SELECT count(*)::text FROM u'), 'error 23514', 'nor loses any');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM timesheet_entries'), '2', 'the approver now sees its entries');

-- The approver rejects it with a reason; Asha edits and resubmits; the approver approves.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('3', 64), $q$WITH u AS (UPDATE timesheet_weeks SET status = 'rejected', decision_comment = 'Split Monday' RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'the approver rejects it');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), pg_temp.entry('2026-12-01', :p1, '2')), 'ok', 'a rejected week takes entries again');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$WITH u AS (UPDATE timesheet_weeks SET decision_comment = NULL RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'Asha cannot clear the reason without resubmitting');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), $q$WITH u AS (UPDATE timesheet_weeks SET status = 'submitted', decision_comment = NULL, submitted_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'Asha resubmits');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('3', 64), $q$WITH u AS (UPDATE timesheet_weeks SET status = 'approved' RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'the approver approves it');
SELECT pg_temp.assert_fails(format('UPDATE timesheet_weeks SET status = ''submitted'' WHERE id = %L', :wk), '23514', 'an approved week stays approved');
SELECT pg_temp.assert_fails(format('UPDATE timesheet_weeks SET decision_comment = ''later'' WHERE id = %L', :wk), '23514', 'and keeps its decision');
SELECT pg_temp.assert_fails(format('UPDATE timesheet_entries SET title = ''later'' WHERE week_id = %L', :wk), '23514', 'its entries never change');
SELECT pg_temp.assert_fails(format('DELETE FROM timesheet_entries WHERE week_id = %L', :wk), '23514', 'nor are deleted');

-- Permissions. 00186 (Z-34b, D-23 (4)) adds timesheets.settings.manage (HR and org admin use) and 00187
-- (Z-34c, D-23 (5)) timesheets.export (HR and project manager use); caught by checkpoint cp13.
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code, grant_kind) FROM app.default_role_permissions WHERE permission_code LIKE 'timesheets.%'),
  'hr:timesheets.export:use,hr:timesheets.settings.manage:use,hr:timesheets.view:use,org_admin:timesheets.export:may_assign,org_admin:timesheets.settings.manage:may_assign,org_admin:timesheets.settings.manage:use,org_admin:timesheets.view:may_assign,project_manager:timesheets.export:use', 'the matrix''s timesheet roles');

SELECT 'PASS 56_timesheets' AS result;
