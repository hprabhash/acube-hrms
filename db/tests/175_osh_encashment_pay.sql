-- Migration 00155 (Z-27g; KL-122; owner decision 2026-12-16, F2): the days a closed leave year
-- encashed under the OSH Code are paid by a monthly run (or a leaver's settlement) for a month after
-- the closed year, all of a closing line's days to its own employee; app.leave_encashments_due lists
-- the lines no approved or paid run has paid, to all-branch payroll run managers; approval refuses a
-- line another run has paid. Red first: before 00155 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-000000175e11'''
\set uChk '''00000000-0000-7000-8000-000000175e12'''
\set el '''00000000-0000-7000-8000-000000175e20'''
\set c24 '''00000000-0000-7000-8000-000000175e21'''
\set c25 '''00000000-0000-7000-8000-000000175e22'''
\set l24 '''00000000-0000-7000-8000-000000175e23'''
\set l25 '''00000000-0000-7000-8000-000000175e24'''
\set dec '''00000000-0000-7000-8000-000000175e31'''
\set jan '''00000000-0000-7000-8000-000000175e32'''
\set feb '''00000000-0000-7000-8000-000000175e33'''
\set oc '''00000000-0000-7000-8000-000000175e34'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'enc-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'enc-chk@tenant-a.example', 'Checker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000175e13', :A, 'enc_mgr_test', 'Encashment manager test', false, false),
  ('00000000-0000-7000-8000-000000175e14', :A, 'enc_chk_test', 'Encashment checker test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000175e13', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000175e14', 'payroll.runs.approve', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000175e15', :A, :uMgr, '00000000-0000-7000-8000-000000175e13', true, :uMgr),
  ('00000000-0000-7000-8000-000000175e16', :A, :uChk, '00000000-0000-7000-8000-000000175e14', true, :uChk);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:el, :A, 'EL175', 'Earned leave', true, 24);
-- 2024 closed under the OSH Code with 4 days encashed, already paid by an approved January 2025 run;
-- 2025 closed with 6.5 days encashed, not yet paid.
INSERT INTO leave_year_closings (id, tenant_id, year, leave_law, closed_by) VALUES
  (:c24, :A, 2024, 'osh_code', :uMgr), (:c25, :A, 2025, 'osh_code', :uMgr);
INSERT INTO leave_year_closing_lines (id, tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed) VALUES
  (:l24, :A, :c24, :asha, :el, 34, 30, 0, 0, 4),
  (:l25, :A, :c25, :asha, :el, 36.5, 30, 0, 0, 6.5);
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  ('00000000-0000-7000-8000-000000175e30', :A, '2025-01-01', '2025-01-31', 'approved', now(), :uMgr, now(), :uChk, 'PR-2025-01-01'),
  (:dec, :A, '2025-12-01', '2025-12-31', 'draft', NULL, NULL, NULL, NULL, 'PR-2025-12-01');
INSERT INTO payroll_run_leave_encashments (tenant_id, run_id, employee_id, closing_line_id, days, amount) VALUES
  (:A, '00000000-0000-7000-8000-000000175e30', :asha, :l24, 4, 9200);
SET session_replication_role = origin;

CREATE FUNCTION pg_temp.as_app(token text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set mgr '''6666666666666666666666666666666666666666666666666666666666666666'''
\set chk '''7777777777777777777777777777777777777777777777777777777777777777'''

-- What is due.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT string_agg(year || ':' || days || ':' || leave_type, ',') FROM app.leave_encashments_due('2026-01-01')$q$),
  '2025:6.5:Earned leave', 'a manager sees 2025''s unpaid days; 2024''s were paid');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT count(*)::text FROM app.leave_encashments_due('2025-12-01')$q$),
  '0', 'not in the closed year''s own months');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, $q$SELECT count(*)::text FROM app.leave_encashments_due('2026-01-01')$q$),
  '0', 'an approver is shown none');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), $q$SELECT count(*)::text FROM app.leave_encashments_due('2026-01-01')$q$),
  '0', 'another company is shown none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, 'SELECT count(*)::text FROM leave_year_closing_lines'),
  '0', 'a payroll manager still reads no closing line itself');

SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date)
  VALUES (%L, %L, '2026-01-01', '2026-01-31') RETURNING 'ok'$q$, :jan, :A)), 'ok', 'January 2026 opens');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date)
  VALUES (%L, %L, '2026-02-01', '2026-02-27') RETURNING 'ok'$q$, :feb, :A)), 'ok', 'and February');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label)
  VALUES (%L, %L, '2026-01-01', '2026-01-20', 'off_cycle', 'Bonus') RETURNING 'ok'$q$, :oc, :A)), 'ok', 'and an off-cycle run');

-- Writing.
\set row '$q$INSERT INTO payroll_run_leave_encashments (tenant_id, run_id, employee_id, closing_line_id, days, amount) VALUES (%L, %L, %L, %L, %s, %s) RETURNING amount::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :jan, :asha, :l25, 6.5, 14950)), '14950.00', 'January pays 2025''s days');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :feb, :asha, :l25, 6.5, 14950)), '14950.00', 'February, computed too, may list them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :feb, :asha, :l25, 6.5, 100)), 'error 23505', 'once a run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :dec, :asha, :l25, 6.5, 14950)), 'error 23514', 'not in the closed year');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :oc, :asha, :l24, 4, 100)), 'error 23514', 'not in an off-cycle run');
DELETE FROM payroll_run_leave_encashments WHERE run_id = :feb;
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :feb, :asha, :l25, 3, 100)), 'error 23514', 'all the line''s days');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :feb, '00000000-0000-7000-8000-0000000000a6', :l25, 6.5, 100)),
  'error 23514', 'to its own employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :feb, :asha, :l25, 6.5, 0)), 'error 23514', 'an amount above zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :feb, :asha, :l25, 6.5, 14950)), '14950.00', 'February lists them again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_run_leave_encashments SET amount = 1 WHERE run_id = %L RETURNING 'ok'$q$, :jan)),
  'error 42501', 'never edited, only computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:row, :A, :jan, :asha, :l24, 4, 100)), 'error 42501', 'an approver writes none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, 'SELECT count(*)::text FROM payroll_run_leave_encashments'), '3', 'an approver reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_leave_encashments'), '0', 'an employee reads none');

-- Approving: January pays first; February, listing the same line, is refused. Runs are approved
-- month by month, so December 2025 is approved first (a fixture written with triggers off).
SET session_replication_role = replica;
INSERT INTO salary_structures (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-000000175e40', :A, 'Standard 175');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, created_at) VALUES
  ('00000000-0000-7000-8000-000000175e41', :A, :asha, '2025-04-01', 1200000, '00000000-0000-7000-8000-000000175e40', 'Annual revision', '2025-03-20 10:00+05:30');
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, variable_earnings, arrears_earnings)
SELECT :A, r, :asha, '00000000-0000-7000-8000-000000175e41', 31, 31, 114950, 114950, 0, 114950, 14950, 0 FROM unnest(ARRAY[:jan, :feb]::uuid[]) r;
UPDATE payroll_runs SET status = 'approved', computed_at = now(), computed_by = :uMgr, approved_at = now(), approved_by = :uChk WHERE id = :dec;
SET session_replication_role = origin;
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id IN (%L, %L) RETURNING status$q$, :jan, :feb)),
  'computed', 'both are computed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :jan)),
  'approved', 'January is approved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :jan, :asha, :l24, 4, 100)), 'error 55000', 'an approved run is locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :feb)),
  'error 23514', 'February, paying the same days, is not approved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT count(*)::text FROM app.leave_encashments_due('2026-02-01')$q$),
  '0', 'and nothing is due any more');

