-- Migration 00063 (IMP-133): the client directory and project setup. Clients gain industry, city,
-- a primary contact (name, role, email, phone: personal data, validated) and a billing address;
-- projects gain "warn at" (a percentage of the estimate, 80 by default) and an external key (for
-- example a Jira key), unique in the company. app.project_hour_totals and
-- app.project_hour_series give approved and pending (submitted) timesheet hours per project,
-- only for projects the bound user may read (projects.master.view or .manage covering the
-- project), because the timesheet rows themselves are visible only to the employee, their
-- manager and timesheet readers. Billable hours count only days on a billable assignment.
-- Red first: before 00063 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set uAll '''00000000-0000-7000-8000-000000008701'''
\set uPm '''00000000-0000-7000-8000-000000008702'''
\set ePm '''00000000-0000-7000-8000-000000008703'''
\set cl '''00000000-0000-7000-8000-000000008704'''
\set clB '''00000000-0000-7000-8000-000000008705'''
\set pMine '''00000000-0000-7000-8000-000000008706'''
\set pOther '''00000000-0000-7000-8000-000000008707'''
\set pB '''00000000-0000-7000-8000-000000008708'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'cd-all@tenant-a.example', 'Projects all', 'active'),
  (:uPm, :A, 'cd-pm@tenant-a.example', 'Project manager', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id) VALUES
  (:ePm, :A, 'ATS-000087', 'Project', 'Manager', '2026-01-01', :uPm);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000008710', :A, 'cd_view', 'Directory view', false, false),
  ('00000000-0000-7000-8000-000000008711', :A, 'cd_pm', 'Directory PM', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000008710', 'projects.master.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000008711', 'projects.master.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000008712', :A, :uAll, '00000000-0000-7000-8000-000000008710', true, :uAll),
  ('00000000-0000-7000-8000-000000008713', :A, :uPm, '00000000-0000-7000-8000-000000008711', false, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000008713', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPm, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    IF tok <> 'unbound' THEN
      PERFORM app.bind_session(tok);
    END IF;
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;

-- Clients: the new fields, validated.
INSERT INTO clients (id, tenant_id, code, name, industry, city, contact_name, contact_role, contact_email, contact_phone, billing_address)
  VALUES (:cl, :A, 'KAVERI', 'Kaveri Retail', 'Retail', 'Chennai', 'Sunita Rao', 'IT Director', 'sunita.rao@kaveri.example',
          '+91 44 2811 4500', '14 Cathedral Road, Chennai 600086');
INSERT INTO clients (id, tenant_id, code, name) VALUES (:clB, :B, 'KAVERI', 'Client B');
SELECT pg_temp.assert_eq((SELECT contact_email FROM clients WHERE id = :cl), 'sunita.rao@kaveri.example', 'a client keeps its contact');
SELECT pg_temp.assert_fails($$INSERT INTO clients (tenant_id, code, name, contact_email) VALUES ('00000000-0000-7000-8000-00000000000a', 'BAD1', 'Bad', 'not-an-email')$$, '23514', 'a contact email must look like one');
SELECT pg_temp.assert_fails($$INSERT INTO clients (tenant_id, code, name, contact_phone) VALUES ('00000000-0000-7000-8000-00000000000a', 'BAD2', 'Bad', 'call me')$$, '23514', 'a contact phone is digits');
SELECT pg_temp.assert_fails($$INSERT INTO clients (tenant_id, code, name, industry) VALUES ('00000000-0000-7000-8000-00000000000a', 'BAD3', 'Bad', '  ')$$, '23514', 'a blank industry');
SELECT pg_temp.assert_fails($$INSERT INTO clients (tenant_id, code, name, billing_address) VALUES ('00000000-0000-7000-8000-00000000000a', 'BAD4', 'Bad', repeat('x', 1001))$$, '23514', 'a billing address of over 1,000 characters');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = 'clients'::regclass AND a.attnum > 0 AND NOT a.attisdropped
     AND has_column_privilege('acube_app', 'clients', a.attname, 'UPDATE')),
  'billing_address,city,contact_email,contact_name,contact_phone,contact_role,industry,name,status', 'client columns the application may change (never the code)');

-- Projects: warn at 80% by default, 1 to 100; an external key unique in the company.
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, manager_employee_id, external_key) VALUES
  (:pMine, :A, :cl, 'POS', 'POS Modernisation', '2026-01-01', true, :ePm, 'KRT'),
  (:pOther, :A, :cl, 'WH', 'Warehouse App', '2026-01-01', false, NULL, NULL);
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, external_key) VALUES (:pB, :B, :clB, 'POS', 'B project', '2026-01-01', 'KRT');
SELECT pg_temp.assert_eq((SELECT warn_at_percent FROM projects WHERE id = :pMine), 80::smallint, 'warn at is 80% by default');
SELECT pg_temp.assert_fails($$UPDATE projects SET warn_at_percent = 0 WHERE code = 'POS'$$, '23514', 'warn at 0%');
SELECT pg_temp.assert_fails($$UPDATE projects SET warn_at_percent = 101 WHERE code = 'POS'$$, '23514', 'warn at over 100%');
SELECT pg_temp.assert_fails($$UPDATE projects SET external_key = 'krt-1' WHERE code = 'WH'$$, '23514', 'an external key is capitals and digits');
SELECT pg_temp.assert_fails($$UPDATE projects SET external_key = 'KRT' WHERE code = 'WH' AND tenant_id = '00000000-0000-7000-8000-00000000000a'$$, '23505', 'an external key is unique in the company');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = 'projects'::regclass AND a.attnum > 0 AND NOT a.attisdropped
     AND has_column_privilege('acube_app', 'projects', a.attname, 'UPDATE')),
  'billable,description,end_date,estimated_hours,external_key,manager_employee_id,name,status,warn_at_percent', 'project columns the application may change');

-- Timesheet hours: Asha is billable on POS and not billable on the warehouse app.
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
  (:A, :pMine, :asha, '2026-01-05', 50, true),
  (:A, :pOther, :asha, '2026-01-05', 50, false);
INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start) VALUES
  ('00000000-0000-7000-8000-000000008720', :A, :asha, '2026-03-02'),
  ('00000000-0000-7000-8000-000000008721', :A, :asha, '2026-03-09'),
  ('00000000-0000-7000-8000-000000008722', :A, :asha, '2026-04-06'),
  ('00000000-0000-7000-8000-000000008723', :A, :asha, '2026-04-13');
INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours) VALUES
  (:A, '00000000-0000-7000-8000-000000008720', :asha, '2026-03-02', :pMine, 'Billing screens', 8, 8),
  (:A, '00000000-0000-7000-8000-000000008720', :asha, '2026-03-03', :pMine, 'Billing screens', 4, 4),
  (:A, '00000000-0000-7000-8000-000000008720', :asha, '2026-03-02', :pOther, 'Picking flow', 3, 3),
  (:A, '00000000-0000-7000-8000-000000008721', :asha, '2026-03-09', :pMine, 'Offline sync', 5, 5),
  (:A, '00000000-0000-7000-8000-000000008722', :asha, '2026-04-06', :pMine, 'Offline sync', 2, 2),
  (:A, '00000000-0000-7000-8000-000000008723', :asha, '2026-04-13', :pMine, 'Draft only', 6, 6);
INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000008730', :A, 'timesheet.week', '00000000-0000-7000-8000-000000008720', '00000000-0000-7000-8000-0000000000a1'),
  ('00000000-0000-7000-8000-000000008731', :A, 'timesheet.week', '00000000-0000-7000-8000-000000008721', '00000000-0000-7000-8000-0000000000a1'),
  ('00000000-0000-7000-8000-000000008732', :A, 'timesheet.week', '00000000-0000-7000-8000-000000008722', '00000000-0000-7000-8000-0000000000a1');
UPDATE timesheet_weeks w SET status = 'submitted', approval_request_id = r.id, submitted_at = now()
  FROM approval_requests r WHERE r.subject_id = w.id AND r.request_type = 'timesheet.week';
UPDATE timesheet_weeks SET status = 'approved' WHERE id IN ('00000000-0000-7000-8000-000000008720', '00000000-0000-7000-8000-000000008722');

CREATE FUNCTION pg_temp.totals(tok text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, $q$SELECT coalesce(string_agg(p.code || ' ' || t.approved_hours || ' ' || t.billable_hours || ' ' || t.pending_hours, '; ' ORDER BY p.code), 'none')
    FROM app.project_hour_totals() t JOIN projects p ON p.id = t.project_id$q$)
$$;
CREATE FUNCTION pg_temp.series(tok text, grain text, f text, t text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, format($q$SELECT coalesce(string_agg(p.code || ' ' || s.period_start || ' ' || s.approved_hours || ' ' || s.pending_hours, '; ' ORDER BY p.code, s.period_start), 'none')
    FROM app.project_hour_series(%L, %L::date, %L::date) s JOIN projects p ON p.id = s.project_id$q$, grain, f, t))
$$;

SELECT pg_temp.assert_eq(pg_temp.totals(repeat('f', 64)), 'POS 14.00 14.00 5.00; WH 3.00 0.00 0.00',
  'an all-scope reader gets every project''s approved, billable and pending hours (drafts never count)');
SELECT pg_temp.assert_eq(pg_temp.totals(repeat('7', 64)), 'POS 14.00 14.00 5.00', 'a project manager gets only the projects they manage');
SELECT pg_temp.assert_eq(pg_temp.totals(repeat('a', 64)), 'none', 'an employee without the permission gets nothing');
SELECT pg_temp.assert_eq(pg_temp.totals(repeat('b', 64)), 'none', 'another company gets nothing');
SELECT pg_temp.assert_eq(pg_temp.totals('unbound'), 'none', 'an unbound caller gets nothing');
SELECT pg_temp.assert_eq(pg_temp.series(repeat('f', 64), 'month', '2026-03-01', '2026-04-30'),
  'POS 2026-03-01 12.00 5.00; POS 2026-04-01 2.00 0.00; WH 2026-03-01 3.00 0.00', 'hours by month');
SELECT pg_temp.assert_eq(pg_temp.series(repeat('7', 64), 'week', '2026-03-01', '2026-04-12'),
  'POS 2026-03-02 12.00 0.00; POS 2026-03-09 0.00 5.00; POS 2026-04-06 2.00 0.00', 'hours by week, the manager''s projects only');
SELECT pg_temp.assert_eq(pg_temp.series(repeat('f', 64), 'week', '2026-03-03', '2026-03-08'),
  'POS 2026-03-02 4.00 0.00', 'only days inside the range count');
SELECT pg_temp.assert_eq(pg_temp.series(repeat('b', 64), 'month', '2026-01-01', '2026-12-31'), 'none', 'another company''s series is empty');
SELECT pg_temp.assert_eq(pg_temp.series(repeat('f', 64), 'day', '2026-03-01', '2026-03-31'), 'error 22023', 'an unknown grain');
SELECT pg_temp.assert_eq(pg_temp.series(repeat('f', 64), 'week', '2026-03-31', '2026-03-01'), 'error 22023', 'a range that ends before it starts');
SELECT pg_temp.assert_eq(pg_temp.series(repeat('f', 64), 'month', '2024-01-01', '2026-03-01'), 'error 22023', 'a range of over two years');

-- The functions: definer, search_path pinned, for acube_app only.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname || ' ' || p.prosecdef || ' ' || array_to_string(p.proconfig, ';'), ', ' ORDER BY p.proname)
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname IN ('project_hour_totals', 'project_hour_series')),
  'project_hour_series true search_path=pg_catalog, pg_temp, project_hour_totals true search_path=pg_catalog, pg_temp', 'definer functions with a pinned search path');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(r || ':' || f, ', ' ORDER BY r, f) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r,
     unnest(ARRAY['app.project_hour_totals()', 'app.project_hour_series(text, date, date)']) f WHERE has_function_privilege(r, f, 'EXECUTE')),
  'acube_app:app.project_hour_series(text, date, date), acube_app:app.project_hour_totals()', 'only acube_app runs them');
