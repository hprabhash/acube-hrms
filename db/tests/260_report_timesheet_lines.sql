-- Migration 00246 (NFR-004; IMP-387): app.report_timesheet_lines gives approved and submitted
-- timesheet hours by person, project and week status for a period, with the billable hours. It answers
-- exactly what the timesheet row policies let the caller read: all-scope timesheets.view, their own,
-- their direct reports, the people their timesheets.view covers, or a week they approve. It checks once
-- a person rather than once an entry, so a year of entries reads in time. Each caller's answer is
-- compared with a direct read under the policies. Red first: the function does not exist before
-- 00246. Also the set versions of two per-row checks the reports use: app.never_joined_employees
-- (app.joiner_never_joined) and app.bound_user_covered_branches (app.bound_user_covers_branch),
-- compared with the row checks for every employee and branch. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uAll '''00000000-0000-7000-8000-0000000046c1'''
\set uBr '''00000000-0000-7000-8000-0000000046c2'''
\set uAp '''00000000-0000-7000-8000-0000000046c3'''
\set uNo '''00000000-0000-7000-8000-0000000046c4'''
\set e1 '''00000000-0000-7000-8000-0000000046e1'''
\set e2 '''00000000-0000-7000-8000-0000000046e2'''
\set e3 '''00000000-0000-7000-8000-0000000046e3'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set east '''00000000-0000-7000-8000-0000000046b1'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''
\set cl '''00000000-0000-7000-8000-0000000046a1'''
\set p1 '''00000000-0000-7000-8000-0000000046a2'''
\set p2 '''00000000-0000-7000-8000-0000000046a3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'r260-all@tenant-a.example', 'All 260', 'active'),
  (:uBr, :A, 'r260-branch@tenant-a.example', 'Branch 260', 'active'),
  (:uAp, :A, 'r260-approver@tenant-a.example', 'Approver 260', 'active'),
  (:uNo, :A, 'r260-none@tenant-a.example', 'None 260', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:east, :A, 'E260', 'East 260');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:e1, :A, 'ATS-000461', 'Ena', 'E', '2025-01-01', 'active'),
  (:e2, :A, 'ATS-000462', 'Dev', 'D', '2025-01-01', 'active'),
  (:e3, :A, 'ATS-000463', 'Tara', 'T', '2025-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :e1, '2025-01-01', :ho, :dep, :des), (:A, :e2, '2025-01-01', :east, :dep, :des), (:A, :e3, '2025-01-01', :ho, :dep, :des);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000046d1', :A, 'r_two_sixty_ts', 'Timesheets 260', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000046d1', 'timesheets.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000046f1', :A, :uAll, '00000000-0000-7000-8000-0000000046d1', true, :uAll),
  ('00000000-0000-7000-8000-0000000046f2', :A, :uBr, '00000000-0000-7000-8000-0000000046d1', false, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000046f2', :east);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAp, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNo, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Two projects; Ena is billable on p1 from 5 March (the period's start, so all her counted hours), Dev billable on p2, Tara not billable.
INSERT INTO clients (id, tenant_id, code, name) VALUES (:cl, :A, 'CL260', 'Client 260');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable) VALUES
  (:p1, :A, :cl, 'P260A', 'One 260', '2025-01-01', true), (:p2, :A, :cl, 'P260B', 'Two 260', '2025-01-01', true);
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable) VALUES
  (:A, :p1, :e1, '2025-01-01', '2025-03-04', 50, false), (:A, :p1, :e1, '2025-03-05', NULL, 50, true),
  (:A, :p2, :e2, '2025-01-01', NULL, 100, true), (:A, :p1, :e3, '2025-01-01', NULL, 100, false);
-- Weeks of 3 and 10 March 2025 (Mondays): approved for Ena and Dev, submitted for Tara; a draft is never counted.
WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start)
           SELECT :A, e, ws FROM unnest(ARRAY[:e1, :e2, :e3]::uuid[]) e, unnest(ARRAY['2025-03-03', '2025-03-10']::date[]) ws RETURNING id, employee_id, week_start)
INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
SELECT :A, w.id, w.employee_id, w.week_start + d, CASE WHEN w.employee_id = :e2 THEN :p2 ELSE :p1 END::uuid, 'Work 260', 1, 2 + d
  FROM w, generate_series(0, 4) d;
WITH r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
           SELECT :A, 'timesheet.week', id, :uAll FROM timesheet_weeks WHERE employee_id IN (:e1, :e2, :e3) RETURNING id, subject_id)
UPDATE timesheet_weeks t SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE t.id = r.subject_id;
UPDATE timesheet_weeks SET status = 'approved' WHERE employee_id IN (:e1, :e2);
INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES (:A, :e1, '2025-03-17');
INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
SELECT :A, id, :e1, '2025-03-17', :p1, 'Draft 260', 1, 9 FROM timesheet_weeks WHERE employee_id = :e1 AND week_start = '2025-03-17';
-- The approver approves Tara's week of 10 March only.
INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
SELECT :A, approval_request_id, 1, :uAp FROM timesheet_weeks WHERE employee_id = :e3 AND week_start = '2025-03-10';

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
GRANT EXECUTE ON FUNCTION pg_temp.as_app(text, text) TO acube_app;

-- The function's answer, and the same read straight through the row policies.
\set fn '$q$SELECT string_agg(l.employee_id::text || ''/'' || l.project_id || ''/'' || l.status || ''/'' || l.hours || ''/'' || l.billable_hours, '','' ORDER BY 1) FROM (SELECT * FROM app.report_timesheet_lines(''2025-03-05'', ''2025-03-31'', ARRAY[''00000000-0000-7000-8000-0000000046e1'', ''00000000-0000-7000-8000-0000000046e2'', ''00000000-0000-7000-8000-0000000046e3'']::uuid[])) l$q$'
\set direct '$q$SELECT string_agg(x, '','' ORDER BY 1) FROM (SELECT te.employee_id::text || ''/'' || te.project_id || ''/'' || w.status || ''/'' || sum(te.actual_hours) || ''/'' || coalesce(sum(te.actual_hours) FILTER (WHERE a.id IS NOT NULL), 0) x FROM timesheet_entries te JOIN timesheet_weeks w ON w.id = te.week_id AND w.status IN (''approved'', ''submitted'') LEFT JOIN project_assignments a ON a.project_id = te.project_id AND a.employee_id = te.employee_id AND a.billable AND a.start_date <= te.work_date AND (a.end_date IS NULL OR a.end_date >= te.work_date) WHERE te.work_date BETWEEN ''2025-03-05'' AND ''2025-03-31'' AND te.employee_id IN (''00000000-0000-7000-8000-0000000046e1'', ''00000000-0000-7000-8000-0000000046e2'', ''00000000-0000-7000-8000-0000000046e3'') GROUP BY te.employee_id, te.project_id, w.status) s$q$'

SELECT pg_temp.as_app('1', :fn) AS f1 \gset
SELECT pg_temp.as_app('1', :direct) AS d1 \gset
SELECT pg_temp.assert_eq(:'f1'::text, :'d1'::text, 'all-scope timesheets.view: the same as the policies');
SELECT pg_temp.assert_eq(:'f1'::text,
  '00000000-0000-7000-8000-0000000046e1/00000000-0000-7000-8000-0000000046a2/approved/35.00/35.00,00000000-0000-7000-8000-0000000046e2/00000000-0000-7000-8000-0000000046a3/approved/35.00/35.00,00000000-0000-7000-8000-0000000046e3/00000000-0000-7000-8000-0000000046a2/submitted/35.00/0',
  'from 5 March: Ena billable from her new assignment, Dev billable, Tara submitted and not billable, no draft');
SELECT pg_temp.as_app('2', :fn) AS f2 \gset
SELECT pg_temp.as_app('2', :direct) AS d2 \gset
SELECT pg_temp.assert_eq(:'f2'::text, :'d2'::text, 'branch-limited: the same as the policies');
SELECT pg_temp.assert_eq(:'f2'::text, '00000000-0000-7000-8000-0000000046e2/00000000-0000-7000-8000-0000000046a3/approved/35.00/35.00', 'only Dev, of the East branch');
SELECT pg_temp.as_app('3', :fn) AS f3 \gset
SELECT pg_temp.as_app('3', :direct) AS d3 \gset
SELECT pg_temp.assert_eq(:'f3'::text, :'d3'::text, 'an approver: the same as the policies');
SELECT pg_temp.assert_eq(:'f3'::text, '00000000-0000-7000-8000-0000000046e3/00000000-0000-7000-8000-0000000046a2/submitted/20.00/0', 'only the week they approve');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', :fn), 'null', 'someone with no timesheet access reads nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', :direct), 'null', 'as the policies say');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.report_timesheet_lines('2025-03-03', '2025-03-31', ARRAY[:e1]::uuid[]))::int, 0, 'unbound: nothing');
SELECT pg_temp.assert_eq((SELECT string_agg(grantee, ',' ORDER BY grantee) FROM information_schema.routine_privileges
   WHERE routine_schema = 'app' AND routine_name = 'report_timesheet_lines'), 'acube_app,acube_owner', 'only the API role may call it');

-- The set versions agree with the row checks, for every employee and every branch of the company.
UPDATE employees SET status = 'onboarding' WHERE id = :e3;
SELECT pg_temp.as_app('1', $q$SELECT count(*) FILTER (WHERE app.joiner_never_joined(e.id) <> (e.id IN (SELECT app.never_joined_employees())))::text || '/' || count(*) FILTER (WHERE app.joiner_never_joined(e.id)) FROM employees e$q$) AS nj \gset
SELECT pg_temp.assert_eq(split_part(:'nj', '/', 1), '0', 'never_joined_employees agrees with joiner_never_joined for every employee');
SELECT pg_temp.assert_eq((split_part(:'nj', '/', 2)::int > 0)::text, 'true', 'and the fixture has one at least');
-- One statement a caller: a transaction binds one session only.
\set cb '$q$SELECT count(*) FILTER (WHERE app.bound_user_covers_branch(''timesheets.view'', b.id) <> ((SELECT app.bound_user_covers_branch(''timesheets.view'', NULL)) OR b.id IN (SELECT app.bound_user_covered_branches(''timesheets.view''))))::text FROM (SELECT id FROM branches UNION ALL SELECT NULL) b$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app('1', :cb), '0', 'covered_branches agrees with covers_branch for every branch: all branches');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', :cb), '0', 'the same: one branch');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', :cb), '0', 'the same: no grant');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', :cb), '0', 'the same: nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$SELECT string_agg(x::text, ',') FROM app.bound_user_covered_branches('timesheets.view') x$q$), '00000000-0000-7000-8000-0000000046b1', 'the branch-limited grant names East');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.never_joined_employees())::int, 0, 'unbound: nothing');
