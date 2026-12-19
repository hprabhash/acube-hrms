-- Migration 00119 (Z-11; owner decision D-01, 2026-12-20; KL-80, RBAC-006): each manager sees a
-- limited view of their current direct reports' records, from the reporting line in effect on the
-- company's date, without any grant. They see the name, employee ID, job title, department, branch,
-- work email and phone, joining date and reporting line; never pay, bank, tax or statutory numbers,
-- Aadhaar, personal contact details, documents or family. Direct reports only; access moves on the
-- day the reporting line changes: a former manager loses it, a future manager has none yet.
\i db/tests/_assertions.sql

\set A '00000000-0000-7000-8000-00000000000a'
\set asha '00000000-0000-7000-8000-0000000000a5'
\set r1 '00000000-0000-7000-8000-0000001410e1'
\set r2 '00000000-0000-7000-8000-0000001410e2'
\set r3 '00000000-0000-7000-8000-0000001410e3'
\set r4 '00000000-0000-7000-8000-0000001410e4'
\set u1 '00000000-0000-7000-8000-0000001410a1'
SELECT app.company_today(:'A') AS today \gset

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:'u1', :'A', 'ravi@tenant-a.example', 'Ravi One', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, preferred_name, work_email, mobile_phone, joining_date, status,
                       personal_email, current_address, emergency_contact_name) VALUES
  (:'r1', :'A', :'u1', 'ATS-141001', 'Ravi', 'One', NULL, 'ravi@tenant-a.example', '+91 98450 00001', '2026-03-01', 'active',
   'ravi.home@example.com', '12 Private Lane', 'Kin Person'),
  (:'r2', :'A', NULL, 'ATS-141002', 'Indu', 'Two', NULL, 'indu@tenant-a.example', NULL, '2026-03-02', 'active', NULL, NULL, NULL),
  (:'r3', :'A', NULL, 'ATS-141003', 'Former', 'Three', NULL, 'former@tenant-a.example', NULL, '2026-03-03', 'active', NULL, NULL, NULL),
  (:'r4', :'A', NULL, 'ATS-141004', 'Future', 'Four', NULL, 'future@tenant-a.example', NULL, '2026-03-04', 'active', NULL, NULL, NULL),
  -- r5 has left (not shown); r6 is a joiner before their first day (shown, as onboarding).
  ('00000000-0000-7000-8000-0000001410e6', :'A', NULL, 'ATS-141006', 'Joiner', 'Six', NULL, NULL, NULL, :'today'::date + 10, 'onboarding', NULL, NULL, NULL);
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
  ('00000000-0000-7000-8000-0000001410e5', :'A', 'ATS-141005', 'Left', 'Five', '2026-03-05', 'exited', '2026-06-30');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  -- Asha's position (no manager); r1 reports to Asha; r2 to r1 (indirect for Asha).
  (:'A', :'asha', '2026-01-05', NULL, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL),
  (:'A', :'r1', '2026-03-01', NULL, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'asha'),
  (:'A', :'r2', '2026-03-02', NULL, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'r1'),
  -- r3 reported to Asha until yesterday; from today to r1.
  (:'A', :'r3', '2026-03-03', :'today'::date, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'asha'),
  (:'A', :'r3', :'today'::date, NULL, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'r1'),
  -- r4 reports to r1 until tomorrow, then to Asha.
  (:'A', :'r4', '2026-03-04', :'today'::date + 1, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'r1'),
  (:'A', :'r4', :'today'::date + 1, NULL, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'asha'),
  (:'A', '00000000-0000-7000-8000-0000001410e5', '2026-03-05', NULL, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'r1'),
  (:'A', '00000000-0000-7000-8000-0000001410e6', :'today'::date - 1, NULL, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :'r1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:'A', :'u1', sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- The limited view: exactly these columns, never pay, bank, tax, Aadhaar, personal contact,
-- documents or family.
SELECT pg_temp.assert_eq(pg_get_function_result('app.my_team()'::regprocedure),
  'TABLE(employee_id uuid, employee_code text, display_name text, job_title text, department text, branch text, work_email text, work_phone text, joining_date date, status text)',
  'the team view''s columns');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_eq((SELECT string_agg(employee_code, ',' ORDER BY employee_code) FROM app.my_team()), 'ATS-141001',
  'Asha sees her current direct report only: not the indirect one, the former one or the future one');
SELECT pg_temp.assert_eq((SELECT display_name || '|' || job_title || '|' || department || '|' || branch || '|' || work_email || '|' || work_phone || '|' || joining_date || '|' || status
  FROM app.my_team()), 'Ravi One|Engineer|Engineering|Head office A|ravi@tenant-a.example|+91 98450 00001|2026-03-01|active', 'the fields');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team_member(:'r1')), 1::bigint, 'one direct report''s card');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team_member(:'r2')), 0::bigint, 'not an indirect report''s');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team_member(:'r3')), 0::bigint, 'a former manager has lost access');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team_member(:'r4')), 0::bigint, 'a future manager has none yet');
SELECT pg_temp.assert_true(app.bound_user_manages_team(), 'Asha manages a team');
COMMIT;

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.assert_eq((SELECT string_agg(employee_code, ',' ORDER BY employee_code) FROM app.my_team()), 'ATS-141002,ATS-141003,ATS-141004,ATS-141006',
  'Ravi sees Indu, Former from today, Future until tomorrow and the joiner, not the leaver: the line in effect today');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team_member(:'r4')), 1::bigint, 'the line in effect today counts');
COMMIT;

-- The balance's adjustments are readable to the manager for a current direct report only.
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000001410f1', :'A', 'CL', 'Casual leave', true, 12);
INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id) VALUES
  (:'A', :'r1', '00000000-0000-7000-8000-0000001410f1', 2026, 2, 'Synthetic', :'u1'),
  (:'A', :'r2', '00000000-0000-7000-8000-0000001410f1', 2026, 1, 'Synthetic', :'u1');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_eq((SELECT string_agg(employee_id::text, ',') FROM leave_adjustments), :'r1'::text,
  'Asha reads her direct report''s adjustment, not the indirect one''s');
COMMIT;

-- Bala (Tenant B) manages no one, and cannot reach Tenant A's people.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b', 64)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team()), 0::bigint, 'no reports');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team_member(:'r1')), 0::bigint, 'another company''s employee is not visible');
SELECT pg_temp.assert_true(NOT app.bound_user_manages_team(), 'Bala manages no team');
COMMIT;

-- Without a session, nothing.
SET ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.my_team()), 0::bigint, 'no session, no team');
RESET ROLE;
