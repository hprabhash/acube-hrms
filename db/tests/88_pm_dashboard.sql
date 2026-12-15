-- Migration 00064 (IMP-131): the project manager dashboard. project_settings holds a company's
-- working week (40 h), the hours a leave day takes (8 h), the utilisation bands (under 60%, over
-- 110%) and the approval wait (2 days): provisional defaults in app.project_policy until a
-- company saves its own (version 0 means the defaults). Only all-branch holders of
-- projects.master.manage write them. app.pm_team_week gives, for a week, the people assigned to
-- the projects the bound user covers: their timesheet status, the hours of a submitted or
-- approved week (never a draft's) and their approved leave days on working days. Nothing names
-- an entry or a leave reason. app.project_hours_between gives approved, billable and pending
-- hours per covered project over a date range. Red first: before 00064 none of this exists.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set uAll '''00000000-0000-7000-8000-000000008801'''
\set uPm '''00000000-0000-7000-8000-000000008802'''
\set ePm '''00000000-0000-7000-8000-000000008803'''
\set eRavi '''00000000-0000-7000-8000-000000008804'''
\set eMeena '''00000000-0000-7000-8000-000000008805'''
\set cl '''00000000-0000-7000-8000-000000008806'''
\set pMine '''00000000-0000-7000-8000-000000008807'''
\set pOther '''00000000-0000-7000-8000-000000008808'''
\set lt '''00000000-0000-7000-8000-000000008809'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'pd-all@tenant-a.example', 'Projects all', 'active'),
  (:uPm, :A, 'pd-pm@tenant-a.example', 'Project manager', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id) VALUES
  (:ePm, :A, 'ATS-000881', 'Karthik', 'Raman', '2026-01-01', :uPm),
  (:eRavi, :A, 'ATS-000882', 'Ravi', 'Shankar', '2026-01-01', NULL),
  (:eMeena, :A, 'ATS-000883', 'Meena', 'Krishnan', '2026-01-01', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000008810', :A, 'pd_all', 'Dashboard all', false, false),
  ('00000000-0000-7000-8000-000000008811', :A, 'pd_pm', 'Dashboard PM', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000008810', 'projects.master.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000008810', 'projects.master.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000008811', 'projects.master.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000008811', 'projects.master.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000008812', :A, :uAll, '00000000-0000-7000-8000-000000008810', true, :uAll),
  ('00000000-0000-7000-8000-000000008813', :A, :uPm, '00000000-0000-7000-8000-000000008811', false, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000008813', :hq);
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

-- Settings: the defaults until saved; all-branch projects.master.manage holders write them.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$SELECT concat_ws(' ', weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days, version) FROM app.project_policy(app.current_tenant_id())$q$),
  '40.0 8.0 60 110 2 0', 'the provisional defaults, version 0');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$INSERT INTO project_settings (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days)
  VALUES ('00000000-0000-7000-8000-00000000000a', 45, 9, 50, 120, 3) RETURNING 'ok'$q$), 'error 42501', 'a project-scope manager does not write the settings');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('f', 64), $q$INSERT INTO project_settings (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days)
  VALUES ('00000000-0000-7000-8000-00000000000a', 45, 9, 50, 120, 3) RETURNING concat_ws(' ', version, (updated_by = app.current_user_id())::text)$q$), '1 true', 'an all-branch manager writes them; who and the version are stamped');
INSERT INTO project_settings (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days, updated_by)
  VALUES (:A, 40, 8, 60, 110, 2, :uAll);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('f', 64), $q$UPDATE project_settings SET weekly_hours = 37.5 RETURNING concat_ws(' ', weekly_hours, version)$q$), '37.5 2', 'the version counts');
SELECT pg_temp.assert_fails($$UPDATE project_settings SET weekly_hours = 37.3$$, '23514', 'hours in half hours');
SELECT pg_temp.assert_fails($$UPDATE project_settings SET under_percent = 110, over_percent = 110$$, '23514', 'under comes below over');
SELECT pg_temp.assert_fails($$UPDATE project_settings SET approval_wait_days = 0$$, '23514', 'a wait of at least a day');
SELECT pg_temp.assert_fails($$DELETE FROM project_settings$$, 'P0001', 'settings are not deleted');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT count(*)::text FROM project_settings$q$), '0', 'another company does not read them');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT version::text FROM app.project_policy('00000000-0000-7000-8000-00000000000a')$q$), '0', 'nor through the policy');

-- The team: Asha and Ravi on the manager's project, Meena only on another.
INSERT INTO clients (id, tenant_id, code, name) VALUES (:cl, :A, 'PD-KAVERI', 'Kaveri Retail');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, manager_employee_id) VALUES
  (:pMine, :A, :cl, 'PD-POS', 'POS Modernisation', '2026-01-01', true, :ePm),
  (:pOther, :A, :cl, 'PD-WH', 'Warehouse App', '2026-01-01', false, NULL);
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable) VALUES
  (:A, :pMine, :asha, '2026-01-05', NULL, 50, true),
  (:A, :pOther, :asha, '2026-01-05', NULL, 50, false),
  (:A, :pMine, :eRavi, '2026-02-02', '2026-03-04', 100, true),
  (:A, :pOther, :eMeena, '2026-01-05', NULL, 100, false),
  (:A, :pMine, :eMeena, '2026-03-09', NULL, 100, true);
-- Asha's week of 2 March is approved (12 h on POS, 3 h on the warehouse app); Ravi's is a draft.
INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start) VALUES
  ('00000000-0000-7000-8000-000000008820', :A, :asha, '2026-03-02'),
  ('00000000-0000-7000-8000-000000008821', :A, :eRavi, '2026-03-02');
INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours) VALUES
  (:A, '00000000-0000-7000-8000-000000008820', :asha, '2026-03-02', :pMine, 'Billing screens', 8, 8),
  (:A, '00000000-0000-7000-8000-000000008820', :asha, '2026-03-03', :pMine, 'Billing screens', 4, 4),
  (:A, '00000000-0000-7000-8000-000000008820', :asha, '2026-03-02', :pOther, 'Picking flow', 3, 3),
  (:A, '00000000-0000-7000-8000-000000008821', :eRavi, '2026-03-02', :pMine, 'Draft only', 6, 6);
INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000008830', :A, 'timesheet.week', '00000000-0000-7000-8000-000000008820', '00000000-0000-7000-8000-0000000000a1');
UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = '00000000-0000-7000-8000-000000008830', submitted_at = now()
  WHERE id = '00000000-0000-7000-8000-000000008820';
UPDATE timesheet_weeks SET status = 'approved' WHERE id = '00000000-0000-7000-8000-000000008820';
-- Leave: Asha two full days and a Saturday (an off day: not counted); Ravi an afternoon and a
-- pending day (not counted).
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:lt, :A, 'PDL', 'Casual leave', true, 12);
INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, status) VALUES
  (:A, :asha, :lt, '2026-03-04', '2026-03-05', 'full', 'full', 2, 'approved'),
  (:A, :asha, :lt, '2026-03-07', '2026-03-07', 'full', 'full', 1, 'approved'),
  (:A, :eRavi, :lt, '2026-03-06', '2026-03-06', 'second_half', 'full', 0.5, 'approved'),
  (:A, :eRavi, :lt, '2026-03-03', '2026-03-03', 'full', 'full', 1, 'pending');

CREATE FUNCTION pg_temp.team(tok text, wk text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, format($q$SELECT coalesce(string_agg(concat_ws(' ', t.employee_code, t.display_name, t.week_status, coalesce(t.logged_hours::text, '-'), t.leave_days), '; ' ORDER BY t.employee_code), 'none')
    FROM app.pm_team_week(%L::date) t$q$, wk))
$$;

SELECT pg_temp.assert_eq(pg_temp.team(repeat('7', 64), '2026-03-02'),
  'ATS-000001 Asha A approved 15.00 2.0; ATS-000882 Ravi Shankar draft - 0.5',
  'the manager''s team that week: a submitted week''s hours on every project, never a draft''s; approved leave on working days');
SELECT pg_temp.assert_eq(pg_temp.team(repeat('7', 64), '2026-03-09'),
  'ATS-000001 Asha A none - 0.0; ATS-000883 Meena Krishnan none - 0.0', 'a week later: Ravi has left the project, Meena has joined it');
SELECT pg_temp.assert_eq(pg_temp.team(repeat('f', 64), '2026-03-02'),
  'ATS-000001 Asha A approved 15.00 2.0; ATS-000882 Ravi Shankar draft - 0.5; ATS-000883 Meena Krishnan none - 0.0', 'an all-scope reader covers every project');
SELECT pg_temp.assert_eq(pg_temp.team(repeat('a', 64), '2026-03-02'), 'none', 'an employee without the permission gets nobody');
SELECT pg_temp.assert_eq(pg_temp.team(repeat('b', 64), '2026-03-02'), 'none', 'another company gets nobody');
SELECT pg_temp.assert_eq(pg_temp.team('unbound', '2026-03-02'), 'none', 'an unbound caller gets nobody');
SELECT pg_temp.assert_eq(pg_temp.team(repeat('7', 64), '2026-03-03'), 'error 22023', 'a week starts on a Monday');

CREATE FUNCTION pg_temp.between(tok text, f text, t text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, format($q$SELECT coalesce(string_agg(p.code || ' ' || h.approved_hours || ' ' || h.billable_hours || ' ' || h.pending_hours, '; ' ORDER BY p.code), 'none')
    FROM app.project_hours_between(%L::date, %L::date) h JOIN projects p ON p.id = h.project_id$q$, f, t))
$$;
SELECT pg_temp.assert_eq(pg_temp.between(repeat('f', 64), '2026-03-01', '2026-03-31'), 'PD-POS 12.00 12.00 0.00; PD-WH 3.00 0.00 0.00', 'approved and billable hours per project in March');
SELECT pg_temp.assert_eq(pg_temp.between(repeat('7', 64), '2026-03-01', '2026-03-31'), 'PD-POS 12.00 12.00 0.00', 'the manager''s projects only');
SELECT pg_temp.assert_eq(pg_temp.between(repeat('f', 64), '2026-03-03', '2026-03-31'), 'PD-POS 4.00 4.00 0.00', 'only days inside the range');
SELECT pg_temp.assert_eq(pg_temp.between(repeat('b', 64), '2026-01-01', '2026-12-31'), 'none', 'another company gets nothing');
SELECT pg_temp.assert_eq(pg_temp.between(repeat('f', 64), '2026-03-31', '2026-03-01'), 'error 22023', 'a range that ends before it starts');
SELECT pg_temp.assert_eq(pg_temp.between(repeat('f', 64), '2024-01-01', '2026-03-01'), 'error 22023', 'a range of over two years');

-- The functions: the two readers are definers with a pinned search path; all three for acube_app only.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname || ' ' || p.prosecdef || ' ' || array_to_string(p.proconfig, ';'), ', ' ORDER BY p.proname)
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname IN ('pm_team_week', 'project_hours_between', 'project_policy')),
  'pm_team_week true search_path=pg_catalog, pg_temp, project_hours_between true search_path=pg_catalog, pg_temp, project_policy false search_path=pg_catalog, pg_temp',
  'definer readers and an invoker policy, each with a pinned search path');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(r || ':' || f, ', ' ORDER BY r, f) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r,
     unnest(ARRAY['app.pm_team_week(date)', 'app.project_hours_between(date, date)', 'app.project_policy(uuid)']) f WHERE has_function_privilege(r, f, 'EXECUTE')),
  'acube_app:app.pm_team_week(date), acube_app:app.project_hours_between(date, date), acube_app:app.project_policy(uuid)', 'only acube_app runs them');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'project.settings_updated'), '1', 'the settings change is an audit action');
