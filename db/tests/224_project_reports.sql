-- Migration 00206 (Z-40c2; owner decision D-24 (6); KL-96): project managers get utilisation and hours
-- for their projects. app.report_project_people gives the people assigned in the period to a project
-- whose manager is the caller's own employee record, with their approved and billable hours and
-- approved leave days inside the period; app.report_project_hours gives those projects' approved and
-- billable hours. Both need projects.master.view or .manage; anyone else gets nothing. Red first:
-- the functions do not exist before 00206. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uPm '''00000000-0000-7000-8000-0000000045c1'''
\set uNc '''00000000-0000-7000-8000-0000000045c2'''
\set pm '''00000000-0000-7000-8000-0000000045e1'''
\set nc '''00000000-0000-7000-8000-0000000045e2'''
\set on1 '''00000000-0000-7000-8000-0000000045e3'''
\set off1 '''00000000-0000-7000-8000-0000000045e4'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''
\set cl '''00000000-0000-7000-8000-0000000045a1'''
\set mine '''00000000-0000-7000-8000-0000000045a2'''
\set theirs '''00000000-0000-7000-8000-0000000045a3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPm, :A, 'z40c2-pm@tenant-a.example', 'Priya PM', 'active'),
  (:uNc, :A, 'z40c2-nc@tenant-a.example', 'Nikhil NoCode', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:pm, :A, :uPm, 'ATS-000451', 'Priya', 'P', '2030-01-01', 'active'),
  (:nc, :A, :uNc, 'ATS-000452', 'Nikhil', 'N', '2030-01-01', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:on1, :A, 'ATS-000453', 'Omar', 'O', '2030-01-01', 'active'),
  (:off1, :A, 'ATS-000454', 'Fatima', 'F', '2030-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, x, '2030-01-01', :ho, :dep, :des FROM unnest(ARRAY[:pm, :nc, :on1, :off1]::uuid[]) x;
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000045d1', :A, 'zc_project_manager', 'Project manager 224', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000045d1', 'projects.master.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000045f1', :A, :uPm, '00000000-0000-7000-8000-0000000045d1', true, :uPm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPm, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNc, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Priya manages "mine", on which Omar works billable; Fatima works on "theirs" (Nikhil's, who holds no code).
INSERT INTO clients (id, tenant_id, code, name) VALUES (:cl, :A, 'CL224', 'Client 224');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, manager_employee_id) VALUES
  (:mine, :A, :cl, 'P224A', 'Mine 224', '2030-01-01', true, :pm),
  (:theirs, :A, :cl, 'P224B', 'Theirs 224', '2030-01-01', true, :nc);
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
  (:A, :mine, :on1, '2030-01-01', 100, true),
  (:A, :theirs, :off1, '2030-01-01', 100, true);
WITH w AS (INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start)
           VALUES (:A, :on1, '2031-03-03'), (:A, :off1, '2031-03-03') RETURNING id, employee_id)
INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
SELECT :A, w.id, w.employee_id, '2031-03-04', CASE WHEN w.employee_id = :on1 THEN :mine ELSE :theirs END::uuid, 'Work', 1, 6 FROM w;
WITH r AS (INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
           SELECT :A, 'timesheet.week', id, :uPm FROM timesheet_weeks WHERE employee_id IN (:on1, :off1) RETURNING id, subject_id)
UPDATE timesheet_weeks t SET status = 'submitted', approval_request_id = r.id, submitted_at = now() FROM r WHERE t.id = r.subject_id;
UPDATE timesheet_weeks SET status = 'approved' WHERE employee_id IN (:on1, :off1);
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000045f9', :A, 'R45', 'Casual leave 224', true, 12);
INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
SELECT :A, :on1, '00000000-0000-7000-8000-0000000045f9', '2031-03-05', '2031-03-05', 1, 'approved';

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

\set people '$q$SELECT string_agg(employee_code || '' '' || approved_hours || '' '' || billable_hours || '' '' || leave_days || '' '' || days, '','' ORDER BY employee_code) FROM app.report_project_people(''2031-03-01'', ''2031-03-31'')$q$'
\set hours '$q$SELECT string_agg(project_code || '' '' || client_code || '' '' || approved_hours || '' '' || billable_hours || '' '' || people, '','' ORDER BY project_code) FROM app.report_project_hours(''2031-03-01'', ''2031-03-31'')$q$'

SELECT pg_temp.assert_eq(pg_temp.as_app('7', :people), 'ATS-000453 6.00 6.00 1.0 31', 'Priya sees Omar on her project: 6 hours, all billable, a day of leave, 31 days employed');
SELECT pg_temp.assert_eq(pg_temp.as_app('7', :hours), 'P224A CL224 6.00 6.00 1', 'Priya sees her project''s hours, not Nikhil''s project');
SELECT pg_temp.assert_eq(pg_temp.as_app('8', :people), 'null', 'Nikhil manages a project but holds no project code: nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app('8', :hours), 'null', 'nor any project hours');
SELECT pg_temp.assert_eq(pg_temp.as_app('7', $q$SELECT count(*)::text FROM app.report_project_people('2031-03-31', '2031-03-01')$q$), 'error 22023', 'the period runs forwards');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.report_project_people(date, date)', 'EXECUTE')::text, 'false', 'the platform role cannot call it');

SELECT 'project reports (224) passed' AS result;
