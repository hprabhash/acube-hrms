-- Migration 00152 (Z-27d; owner decision D-14 (5)): the leavers an approved run's ESI file reports.
-- app.payroll_run_esi_exits(run) gives each person who left in the run's month with a line in the run
-- (exit_row false: their own row carries the exit when nothing was paid), and, for a regular run, the
-- leavers outside it whose exit row belongs in this month's file (exit_row true): those paid ESI in
-- the month before, in which they left, and those who left this month without an ESI-paid line. The
-- separation type comes from their exit. Only for all-branch run managers who export filings, in
-- the company. Red first: before 00152 there is no such function. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set esha '''00000000-0000-7000-8000-000000017201'''
\set hari '''00000000-0000-7000-8000-000000017202'''
\set iqbal '''00000000-0000-7000-8000-000000017203'''
\set jaya '''00000000-0000-7000-8000-000000017204'''
\set uExp '''00000000-0000-7000-8000-000000017211'''
\set uRun '''00000000-0000-7000-8000-000000017212'''
\set st '''00000000-0000-7000-8000-000000017220'''
\set oct '''00000000-0000-7000-8000-000000017230'''
\set nov '''00000000-0000-7000-8000-000000017231'''
\set ocNov '''00000000-0000-7000-8000-000000017232'''

INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date) VALUES
  (:esha, :A, 'ATS-017201', 'Esha', 'I', 'esha-172@tenant-a.example', '2026-01-05', 'exited', '2026-10-20'),
  (:hari, :A, 'ATS-017202', 'Hari', 'P', 'hari-172@tenant-a.example', '2026-01-05', 'exited', '2026-11-05'),
  (:iqbal, :A, 'ATS-017203', 'Iqbal', 'K', 'iqbal-172@tenant-a.example', '2026-01-05', 'exited', '2026-11-03'),
  (:jaya, :A, 'ATS-017204', 'Jaya', 'M', 'jaya-172@tenant-a.example', '2026-01-05', 'exited', '2026-10-10');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uExp, :A, 'exp-172@tenant-a.example', 'Exporter', 'active'),
  (:uRun, :A, 'run-172@tenant-a.example', 'Runs only', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000017213', :A, 'exp_test', 'Exporter test', false, false),
  ('00000000-0000-7000-8000-000000017214', :A, 'run_test', 'Runs test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000017213', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000017213', 'payroll.filings.export', 'use'),
  (:A, '00000000-0000-7000-8000-000000017214', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000017215', :A, :uExp, '00000000-0000-7000-8000-000000017213', true, :uExp),
  ('00000000-0000-7000-8000-000000017216', :A, :uRun, '00000000-0000-7000-8000-000000017214', true, :uRun);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uExp, sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRun, sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set exp '''eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'''
\set runs '''ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff'''

INSERT INTO salary_structures (id, tenant_id, name) VALUES (:st, :A, 'Standard 172');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES
  ('00000000-0000-7000-8000-000000017241', :A, :esha, '2026-04-01', 216000, :st, 'Joining'),
  ('00000000-0000-7000-8000-000000017242', :A, :hari, '2026-04-01', 216000, :st, 'Joining'),
  ('00000000-0000-7000-8000-000000017243', :A, :iqbal, '2026-04-01', 216000, :st, 'Joining'),
  ('00000000-0000-7000-8000-000000017244', :A, :jaya, '2026-04-01', 216000, :st, 'Joining');

-- Exits: Esha retired, Hari died in service, Iqbal resigned, Jaya's first exit was withdrawn and her
-- second was a termination (fixtures written with triggers off).
SET session_replication_role = replica;
INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
  final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, withdrawn_at, updated_by) VALUES
  ('00000000-0000-7000-8000-000000017251', :A, :esha, 'retirement', 'Retired', '2026-09-20', '2026-10-20', 30, '2026-10-20', '2026-10-20', 0, 0, false, 'closed', :uExp, :uExp, now(), NULL, :uExp),
  ('00000000-0000-7000-8000-000000017252', :A, :hari, 'death', 'Died in service', '2026-11-05', '2026-11-05', 0, '2026-11-05', '2026-11-05', 0, 0, false, 'settling', :uExp, :uExp, now(), NULL, :uExp),
  ('00000000-0000-7000-8000-000000017253', :A, :iqbal, 'resignation', 'Moving', '2026-10-04', '2026-11-03', 30, '2026-11-03', '2026-11-03', 0, 0, false, 'clearing', :uExp, :uExp, now(), NULL, :uExp),
  ('00000000-0000-7000-8000-000000017254', :A, :jaya, 'retirement', 'Withdrawn', '2026-08-01', '2026-10-10', 70, '2026-10-10', NULL, NULL, 0, false, 'withdrawn', :uExp, NULL, NULL, now(), :uExp),
  ('00000000-0000-7000-8000-000000017255', :A, :jaya, 'termination', 'Misconduct', '2026-09-20', '2026-10-10', 20, '2026-10-10', '2026-10-10', 0, 0, false, 'closed', :uExp, :uExp, now(), NULL, :uExp);
-- October (approved): Esha paid ESI, Jaya paid without ESI. November (approved): Hari paid; Iqbal is
-- not in it. A November off-cycle run (approved) adds no one's exit row.
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  (:oct, :A, '2026-10-01', '2026-10-31', 'approved', now(), :uRun, now(), :uExp, 'PR-2026-10-01'),
  (:nov, :A, '2026-11-01', '2026-11-30', 'approved', now(), :uRun, now(), :uExp, 'PR-2026-11-01');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  (:ocNov, :A, '2026-11-01', '2026-11-20', 'off_cycle', 'Bonus 172', 'approved', now(), :uRun, now(), :uExp, 'PR-2026-11-02');
INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, esi_employee, esi_employer) VALUES
  ('00000000-0000-7000-8000-000000017261', :A, :oct, :esha, '00000000-0000-7000-8000-000000017241', 31, 20, 1161300, 1161300, 8700, 1152600, 8700, 37800),
  ('00000000-0000-7000-8000-000000017262', :A, :oct, :jaya, '00000000-0000-7000-8000-000000017244', 31, 10, 580600, 580600, 0, 580600, 0, 0),
  ('00000000-0000-7000-8000-000000017263', :A, :nov, :hari, '00000000-0000-7000-8000-000000017242', 30, 5, 300000, 300000, 2300, 297700, 2300, 9800),
  ('00000000-0000-7000-8000-000000017264', :A, :ocNov, :hari, NULL, 30, 0, 1000, 1000, 0, 1000, 0, 0);
SET session_replication_role = origin;

CREATE FUNCTION pg_temp.exits_as(token text, run uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  SELECT coalesce(string_agg(e.employee_code || ' ' || x.exit_date || ' ' || coalesce(x.separation_type, '-') || ' ' || x.exit_row, '; '
           ORDER BY e.employee_code), '') INTO v
    FROM app.payroll_run_esi_exits(run) x JOIN public.employees e ON e.id = x.employee_id;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

SELECT pg_temp.assert_eq(pg_temp.exits_as(:exp, :nov),
  'ATS-017201 2026-10-20 retirement true; ATS-017202 2026-11-05 death false; ATS-017203 2026-11-03 resignation true',
  'November: Esha carried from October, Hari in the run, Iqbal not paid this month');
SELECT pg_temp.assert_eq(pg_temp.exits_as(:exp, :oct),
  'ATS-017201 2026-10-20 retirement false; ATS-017204 2026-10-10 termination false',
  'October: the run''s own leavers, by their exit that was not withdrawn');
SELECT pg_temp.assert_eq(pg_temp.exits_as(:exp, :ocNov), 'ATS-017202 2026-11-05 death false',
  'an off-cycle run adds no one''s exit row');
SELECT pg_temp.assert_eq(pg_temp.exits_as(:runs, :nov), '', 'a run manager who does not export filings sees no one');

-- An exporter of another company gets nothing for this company's run.
\set B '''00000000-0000-7000-8000-00000000000b'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000017217', :B, 'exp-172@tenant-b.example', 'Exporter B', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000017218', :B, 'exp_test', 'Exporter test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:B, '00000000-0000-7000-8000-000000017218', 'payroll.runs.manage', 'use'),
  (:B, '00000000-0000-7000-8000-000000017218', 'payroll.filings.export', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000017219', :B, '00000000-0000-7000-8000-000000017217', '00000000-0000-7000-8000-000000017218', true,
   '00000000-0000-7000-8000-000000017217');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:B, '00000000-0000-7000-8000-000000017217', sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SELECT pg_temp.assert_eq(pg_temp.exits_as(repeat('c', 64), :nov), '', 'another company''s exporter sees no one');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM pg_proc WHERE proname = 'payroll_run_esi_exits' AND prosecdef), '1', 'a definer function');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payroll_run_esi_exits(uuid)', 'EXECUTE')::text, 'true', 'acube_app may run it');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.payroll_run_esi_exits(uuid)', 'EXECUTE')::text, 'false', 'acube_platform may not');
