-- Migration 00065 (IMP-140): the resource planner (PRJ-006). project_settings gains the planner's
-- thresholds (target 85%, over-allocated above 100%, bench below 50%: provisional defaults from
-- the design Resources.dc.html, illustrative), null until a company saves its own, read through
-- app.planner_policy. app.resource_planner_month gives, for a month, the people in the bound
-- user's scope with their allocation weighted by the company working days each assignment
-- covers: all scope (an all-branch grant of projects.assignments.view or .manage) lists every
-- employee active in the month and names every project; project scope lists the people on the
-- projects the caller manages and folds their other projects into one unnamed segment.
-- Red first: before 00065 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set uAll '''00000000-0000-7000-8000-000000008901'''
\set uPm '''00000000-0000-7000-8000-000000008902'''
\set ePm '''00000000-0000-7000-8000-000000008903'''
\set eRavi '''00000000-0000-7000-8000-000000008904'''
\set eMeena '''00000000-0000-7000-8000-000000008905'''
\set eNew '''00000000-0000-7000-8000-000000008906'''
\set eGone '''00000000-0000-7000-8000-000000008907'''
\set cl '''00000000-0000-7000-8000-000000008908'''
\set pMine '''00000000-0000-7000-8000-000000008909'''
\set pOther '''00000000-0000-7000-8000-00000000890a'''
\set uTeam '''00000000-0000-7000-8000-00000000890b'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'rp-all@tenant-a.example', 'Planner all', 'active'),
  (:uPm, :A, 'rp-pm@tenant-a.example', 'Project manager', 'active'),
  (:uTeam, :A, 'rp-team@tenant-a.example', 'Team lead', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id, status, exit_date) VALUES
  (:ePm, :A, 'ATS-000891', 'Karthik', 'Raman', '2026-01-01', :uPm, 'active', NULL),
  (:eRavi, :A, 'ATS-000892', 'Ravi', 'Shankar', '2026-01-01', NULL, 'active', NULL),
  (:eMeena, :A, 'ATS-000893', 'Meena', 'Krishnan', '2026-01-01', NULL, 'active', NULL),
  (:eNew, :A, 'ATS-000894', 'Rahul', 'Menon', '2026-03-16', NULL, 'onboarding', NULL),
  (:eGone, :A, 'ATS-000895', 'Vikram', 'Iyer', '2025-01-01', NULL, 'exited', '2026-02-27');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :eRavi, '2026-01-01', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000008910', :A, 'rp_all', 'Planner all', false, false),
  ('00000000-0000-7000-8000-000000008911', :A, 'rp_pm', 'Planner PM', false, false),
  ('00000000-0000-7000-8000-000000008912', :A, 'rp_mgr', 'Planner settings', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000008910', 'projects.assignments.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000008911', 'projects.assignments.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000008912', 'projects.master.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000008913', :A, :uAll, '00000000-0000-7000-8000-000000008910', true, :uAll),
  ('00000000-0000-7000-8000-000000008914', :A, :uPm, '00000000-0000-7000-8000-000000008911', false, :uAll),
  ('00000000-0000-7000-8000-000000008915', :A, :uTeam, '00000000-0000-7000-8000-000000008911', false, :uAll),
  ('00000000-0000-7000-8000-000000008916', :A, :uAll, '00000000-0000-7000-8000-000000008912', true, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000008914', :hq), (:A, '00000000-0000-7000-8000-000000008915', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPm, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uTeam, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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

-- Thresholds: the defaults (null until saved, version 0); saved by all-branch projects.master.manage.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$SELECT concat_ws(' ', target_percent, over_percent, bench_percent, is_default, version) FROM app.planner_policy(app.current_tenant_id())$q$),
  '85 100 50 t 0', 'the provisional planner defaults');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('f', 64), $q$INSERT INTO project_settings (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days, planner_target_percent, planner_over_percent, planner_bench_percent)
  VALUES ('00000000-0000-7000-8000-00000000000a', 40, 8, 60, 110, 2, 80, 110, 40) RETURNING 'ok'$q$), 'ok', 'an all-branch manager writes the planner thresholds');
INSERT INTO project_settings (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days, updated_by)
  VALUES (:A, 40, 8, 60, 110, 2, :uAll);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('f', 64), $q$SELECT concat_ws(' ', target_percent, over_percent, bench_percent, is_default, version) FROM app.planner_policy(app.current_tenant_id())$q$),
  '85 100 50 t 1', 'project settings saved, planner thresholds still the defaults');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$WITH u AS (UPDATE project_settings SET planner_target_percent = 70 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'a holder without all-branch projects.master.manage changes nothing');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('f', 64), $q$UPDATE project_settings SET planner_target_percent = 80, planner_over_percent = 110, planner_bench_percent = 40 RETURNING version::text$q$),
  '2', 'the planner thresholds share the settings version');
SELECT pg_temp.assert_fails($$UPDATE project_settings SET planner_target_percent = 0$$, '23514', 'a target of 1 to 100');
SELECT pg_temp.assert_fails($$UPDATE project_settings SET planner_over_percent = 99$$, '23514', 'over-allocation from 100');
SELECT pg_temp.assert_fails($$UPDATE project_settings SET planner_bench_percent = 0$$, '23514', 'a bench of 1 to 99, so always below over-allocation');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT concat_ws(' ', target_percent, is_default) FROM app.planner_policy('00000000-0000-7000-8000-00000000000a')$q$),
  '85 t', 'another company does not read them');

-- March 2026: 22 working days (Saturday and Sunday off).
INSERT INTO clients (id, tenant_id, code, name) VALUES (:cl, :A, 'RP-KAVERI', 'Kaveri Retail');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, manager_employee_id) VALUES
  (:pMine, :A, :cl, 'RP-POS', 'POS Modernisation', '2026-01-01', true, :ePm),
  (:pOther, :A, :cl, 'RP-WH', 'Warehouse App', '2026-01-01', false, NULL);
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable) VALUES
  (:A, :pMine, :asha, '2026-01-05', NULL, 50, true),
  (:A, :pOther, :asha, '2026-01-05', NULL, 70, false),
  (:A, :pMine, :eRavi, '2026-02-02', '2026-03-13', 100, true),
  (:A, :pOther, :eMeena, '2026-01-05', NULL, 100, false),
  (:A, :pOther, :eGone, '2025-06-02', '2026-02-27', 100, false);

CREATE FUNCTION pg_temp.month(tok text, m text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, format($q$SELECT coalesce(string_agg(concat_ws(' ', r.employee_code, r.display_name, coalesce(r.designation, '-'), coalesce(r.project_code, CASE WHEN r.weighted_percent IS NULL THEN 'none' ELSE 'other' END),
      coalesce(r.billable::text, '-'), coalesce(r.weighted_percent::text, '-')), '; ' ORDER BY r.employee_code, r.project_code NULLS LAST), 'nobody')
    FROM app.resource_planner_month(%L::date) r$q$, m))
$$;

SELECT pg_temp.assert_eq(pg_temp.month(repeat('7', 64), '2026-03-01'),
  'ATS-000001 Asha A - RP-POS true 50.00; ATS-000001 Asha A - other - 70.00; ATS-000892 Ravi Shankar Engineer RP-POS true 45.45',
  'project scope: the manager''s people; another manager''s project folded and unnamed; Ravi''s 10 of 22 working days');
SELECT pg_temp.assert_eq(pg_temp.month(repeat('f', 64), '2026-03-01'),
  'ATS-000001 Asha A - RP-POS true 50.00; ATS-000001 Asha A - RP-WH false 70.00; ATS-000891 Karthik Raman - none - -; ATS-000892 Ravi Shankar Engineer RP-POS true 45.45; ATS-000893 Meena Krishnan - RP-WH false 100.00; ATS-000894 Rahul Menon - none - -',
  'all scope: everyone active in March, every project named; the joiner on the bench; the leaver of February left out');
SELECT pg_temp.assert_eq(pg_temp.month(repeat('f', 64), '2026-02-01'),
  'ATS-000001 Asha A - RP-POS true 50.00; ATS-000001 Asha A - RP-WH false 70.00; ATS-000891 Karthik Raman - none - -; ATS-000892 Ravi Shankar Engineer RP-POS true 100.00; ATS-000893 Meena Krishnan - RP-WH false 100.00; ATS-000895 Vikram Iyer - RP-WH false 100.00',
  'February: Ravi whole month, the leaver still there, the joiner not yet');
SELECT pg_temp.assert_eq(pg_temp.month(repeat('6', 64), '2026-03-01'), 'nobody', 'a holder who manages no project gets nobody');
SELECT pg_temp.assert_eq(pg_temp.month(repeat('a', 64), '2026-03-01'), 'nobody', 'an employee without the permission gets nobody');
SELECT pg_temp.assert_eq(pg_temp.month(repeat('b', 64), '2026-03-01'), 'nobody', 'another company gets nobody');
SELECT pg_temp.assert_eq(pg_temp.month('unbound', '2026-03-01'), 'nobody', 'an unbound caller gets nobody');
SELECT pg_temp.assert_eq(pg_temp.month(repeat('7', 64), '2026-03-02'), 'error 22023', 'a month starts on its first day');
-- Weekly offs come from the leave settings: with only Sunday off March has 26 working days, and
-- Ravi's 2 to 13 March are 11 of them.
UPDATE leave_settings SET weekly_off_days = '{7}' WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.month(repeat('7', 64), '2026-03-01'),
  'ATS-000001 Asha A - RP-POS true 50.00; ATS-000001 Asha A - other - 70.00; ATS-000892 Ravi Shankar Engineer RP-POS true 42.31',
  'the company''s weekly off days weight the month');

-- The functions: the month is a definer with a pinned search path; both for acube_app only.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname || ' ' || p.prosecdef || ' ' || array_to_string(p.proconfig, ';'), ', ' ORDER BY p.proname)
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname IN ('planner_policy', 'resource_planner_month')),
  'planner_policy false search_path=pg_catalog, pg_temp, resource_planner_month true search_path=pg_catalog, pg_temp',
  'a definer month and an invoker policy, each with a pinned search path');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(r || ':' || f, ', ' ORDER BY r, f) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r,
     unnest(ARRAY['app.planner_policy(uuid)', 'app.resource_planner_month(date)']) f WHERE has_function_privilege(r, f, 'EXECUTE')),
  'acube_app:app.planner_policy(uuid), acube_app:app.resource_planner_month(date)', 'only acube_app runs them');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'project.planner_settings_updated'), '1', 'the planner thresholds change is an audit action');

-- Codex review (IMP-140): an assignment counts only the days the person is employed, and a
-- position that has ended gives no designation, branch or department. Rahul joins on 16 March
-- with an assignment from the 2nd: 12 of 22 working days. Sanjay leaves on 13 March with an open
-- assignment: 10 of 22. Sanjay's only position ended on 1 February.
UPDATE leave_settings SET weekly_off_days = '{6,7}' WHERE tenant_id = :A;
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id, status, exit_date) VALUES
  ('00000000-0000-7000-8000-000000008917', :A, 'ATS-000896', 'Sanjay', 'Rao', '2025-01-01', NULL, 'exited', '2026-03-13');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id) VALUES
  (:A, '00000000-0000-7000-8000-000000008917', '2025-01-01', '2026-02-01', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable) VALUES
  (:A, :pOther, :eNew, '2026-03-02', NULL, 100, false),
  (:A, :pOther, '00000000-0000-7000-8000-000000008917', '2026-01-05', NULL, 100, false);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('f', 64), $q$SELECT string_agg(concat_ws(' ', r.employee_code, coalesce(r.designation, '-'), coalesce(r.branch_id::text, '-'), r.weighted_percent), '; ' ORDER BY r.employee_code)
    FROM app.resource_planner_month('2026-03-01') r WHERE r.employee_code IN ('ATS-000894', 'ATS-000896')$q$),
  'ATS-000894 - - 54.55; ATS-000896 - - 45.45', 'weighted over the days employed; an ended position is not used');