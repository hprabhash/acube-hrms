-- Migration 00249 (D-61 (d), 2026-12-25; KL-87): "Request a person". A project's manager asks HR
-- for a person (a profile, a share, from a month, for one of their projects); HR (projects.
-- assignments.manage covering the project) closes the request as fulfilled or declined, once.
-- The requester and HR see it; nobody else does, nor another company. Red first: the table does
-- not exist before 00249. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uHr '''00000000-0000-7000-8000-0000000048c1'''
\set uPm '''00000000-0000-7000-8000-0000000048c2'''
\set uNo '''00000000-0000-7000-8000-0000000048c3'''
\set e1 '''00000000-0000-7000-8000-0000000048e1'''
\set pj '''00000000-0000-7000-8000-0000000048f1'''
\set pk '''00000000-0000-7000-8000-0000000048f2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'w263-hr@tenant-a.example', 'HR 263', 'active'),
  (:uPm, :A, 'w263-pm@tenant-a.example', 'PM 263', 'active'),
  (:uNo, :A, 'w263-none@tenant-a.example', 'None 263', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, user_id) VALUES
  (:e1, :A, 'ATS-000481', 'Pia', 'M', '2025-01-01', 'active', :uPm);
INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-0000000048a1', :A, 'C263', 'Client 263');
INSERT INTO projects (id, tenant_id, client_id, code, name, manager_employee_id, start_date) VALUES
  (:pj, :A, '00000000-0000-7000-8000-0000000048a1', 'P263', 'Project 263', :e1, '2026-01-01'),
  (:pk, :A, '00000000-0000-7000-8000-0000000048a1', 'Q263', 'Other 263', NULL, '2026-01-01');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000048d1', :A, 'w_two_sixty_three_hr', 'Assignments 263', false, false),
  ('00000000-0000-7000-8000-0000000048d2', :A, 'w_two_sixty_three_pm', 'Projects 263', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000048d1', 'projects.assignments.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000048d2', 'projects.master.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :uHr, '00000000-0000-7000-8000-0000000048d1', true, :uHr),
  (:A, :uPm, '00000000-0000-7000-8000-0000000048d2', false, :uHr),
  (:A, :uNo, '00000000-0000-7000-8000-0000000048d2', false, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPm, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNo, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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

-- The project's manager asks; a share in steps of 5 from 5 to 100, from the first of a month.
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month, note)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f1', '00000000-0000-7000-8000-0000000048c2', 'React engineer', 100, '2027-01-01', 'For the POS work')
  RETURNING status$q$), 'open', 'the manager asks');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f1', '00000000-0000-7000-8000-0000000048c2', 'QA', 57, '2027-01-01') RETURNING status$q$), 'error 23514', 'a share in steps of 5');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f1', '00000000-0000-7000-8000-0000000048c2', 'QA', 50, '2027-01-15') RETURNING status$q$), 'error 23514', 'from the first of a month');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f1', '00000000-0000-7000-8000-0000000048c2', '  ', 50, '2027-01-01') RETURNING status$q$), 'error 23514', 'a profile is named');
-- Not for a project they do not manage, not as someone else, and not for a non-manager.
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f2', '00000000-0000-7000-8000-0000000048c2', 'QA', 50, '2027-01-01') RETURNING status$q$), 'error 42501', 'not another manager''s project');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f1', '00000000-0000-7000-8000-0000000048c3', 'QA', 50, '2027-01-01') RETURNING status$q$), 'error 42501', 'not in another''s name');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f1', '00000000-0000-7000-8000-0000000048c3', 'QA', 50, '2027-01-01') RETURNING status$q$), 'error 42501', 'not by someone who does not manage it');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$INSERT INTO staffing_requests (tenant_id, project_id, requested_by_user_id, profile, percent, from_month, status)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000048f1', '00000000-0000-7000-8000-0000000048c2', 'QA', 50, '2027-01-01', 'fulfilled') RETURNING status$q$), 'error 42501', 'it starts open');

-- Who sees it: the requester and HR; not another manager, nor another company.
SELECT pg_temp.assert_eq(pg_temp.as_app('2', 'SELECT count(*)::text FROM staffing_requests'), '1', 'the requester sees it');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'SELECT count(*)::text FROM staffing_requests'), '1', 'HR sees it');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', 'SELECT count(*)::text FROM staffing_requests'), '0', 'another manager does not');
SELECT pg_temp.assert_eq((SELECT count(*) FROM staffing_requests WHERE tenant_id <> :A)::int, 0, 'only company A''s');

-- The requester cannot close it; HR closes it once, as the bound user.
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$WITH u AS (UPDATE staffing_requests SET status = 'fulfilled', decided_by_user_id = '00000000-0000-7000-8000-0000000048c2', decided_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'the requester does not close it');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', $q$WITH u AS (UPDATE staffing_requests SET status = 'fulfilled', decided_by_user_id = '00000000-0000-7000-8000-0000000048c2', decided_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 42501', 'the decider is the bound user');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', $q$WITH u AS (UPDATE staffing_requests SET status = 'fulfilled', decided_by_user_id = '00000000-0000-7000-8000-0000000048c1', decided_at = now(), decision_note = 'Kavya joins on 4 Jan' RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'HR closes it');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', $q$WITH u AS (UPDATE staffing_requests SET status = 'declined', decided_by_user_id = '00000000-0000-7000-8000-0000000048c1', decided_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', 'SELECT status FROM staffing_requests'), 'fulfilled', 'the requester sees the outcome');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('staffing.requested', 'staffing.fulfilled', 'staffing.declined'))::int, 3, 'its audit actions');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type IN ('staffing.requested', 'staffing.closed'))::int, 2, 'its notices');
