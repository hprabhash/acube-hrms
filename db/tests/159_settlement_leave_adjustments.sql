-- Migration 00137 (Z-23f, KL-101 part; owner decisions D-16 (1), (3)): a leaver's late unpaid leave is
-- settled in the full and final settlement, so a settlement run may hold late unpaid leave
-- adjustments, for months before its own, as a monthly run may (00134). Off-cycle runs still hold
-- none. Red first: before 00137 only monthly runs do. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-000000159e11'''
\set uChk '''00000000-0000-7000-8000-000000159e12'''
\set st '''00000000-0000-7000-8000-000000159e20'''
\set sal '''00000000-0000-7000-8000-000000159e21'''
\set sep '''00000000-0000-7000-8000-000000159e31'''
\set oct '''00000000-0000-7000-8000-000000159e32'''
\set nov '''00000000-0000-7000-8000-000000159e33'''
\set oc '''00000000-0000-7000-8000-000000159e34'''
\set fnf '''00000000-0000-7000-8000-000000159e35'''
\set case '''00000000-0000-7000-8000-000000159e36'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'lop159-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'lop159-chk@tenant-a.example', 'Checker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000159e13', :A, 'lopset_mgr_test', 'Late leave manager test', false, false),
  ('00000000-0000-7000-8000-000000159e14', :A, 'lopset_chk_test', 'Late leave checker test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000159e13', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000159e14', 'payroll.runs.approve', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000159e15', :A, :uMgr, '00000000-0000-7000-8000-000000159e13', true, :uMgr),
  ('00000000-0000-7000-8000-000000159e16', :A, :uChk, '00000000-0000-7000-8000-000000159e14', true, :uChk);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO salary_structures (id, tenant_id, name) VALUES (:st, :A, 'Standard');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, created_at) VALUES
  (:sal, :A, :asha, '2026-04-01', 1200000, :st, 'Annual revision', '2026-03-20 10:00+05:30');

-- September and October were approved; Asha is leaving, with a settlement run open (fixtures written
-- with triggers off).
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  (:sep, :A, '2026-09-01', '2026-09-30', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-09-01'),
  (:oct, :A, '2026-10-01', '2026-10-30', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-10-01');
INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
                        final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
  (:case, :A, :asha, 'resignation', 'Relocation', '2026-10-01', '2026-11-20', 60, '2026-11-30', '2026-11-20', 10, 0, true, 'clearing', :uMgr, :uMgr, now(), :uMgr);
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label, exit_case_id, reference) VALUES
  (:fnf, :A, '2026-11-01', '2026-11-25', 'settlement', 'Settlement ATS-000001', :case, 'PR-2026-11-01');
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

\set row '$q$INSERT INTO payroll_run_leave_adjustments (tenant_id, run_id, employee_id, for_period, tenths, amount, taxable, wages, excluded, prior) VALUES (%L, %L, %L, %L, %s, %s, %s, %s, %s, %s) RETURNING amount::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :fnf, :asha, '2026-09-01', 10, -1000, -1000, -500, -500, 0)),
  '-1000.00', 'a settlement charges late unpaid leave of an earlier month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :fnf, :asha, '2026-11-01', 10, -1000, -1000, 0, 0, 0)),
  'error 23514', 'not for its own month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label)
  VALUES (%L, %L, '2026-11-01', '2026-11-20', 'off_cycle', 'Bonus') RETURNING 'ok'$q$, :oc, :A)), 'ok', 'an off-cycle run opens');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :oc, :asha, '2026-09-01', 10, -1000, -1000, 0, 0, 0)),
  'error 23514', 'and holds none');

-- The settlement statement shows them as lines below zero: earnings only, those two codes only
-- (rows written as the owner, with triggers and so the statement's foreign key off; checks still apply).
CREATE FUNCTION pg_temp.try(q text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE q;
  RETURN 'ok';
EXCEPTION WHEN others THEN
  RETURN 'error ' || SQLSTATE;
END
$$;
SET session_replication_role = replica;
\set sline '$q$INSERT INTO settlement_lines (tenant_id, run_id, position, code, label, kind, value, wage, basis) VALUES (%L, %L, %s, %L, ''Line'', %L, %s, true, '''')$q$'
SELECT pg_temp.assert_eq(pg_temp.try(format(:sline, :A, :fnf, 1, 'LOP_ADJ', 'earning', -1000)), 'ok', 'late unpaid leave is a line below zero');
SELECT pg_temp.assert_eq(pg_temp.try(format(:sline, :A, :fnf, 2, 'SAL_REC', 'earning', -500)), 'ok', 'and so is a recovered decrease');
SELECT pg_temp.assert_eq(pg_temp.try(format(:sline, :A, :fnf, 3, 'LOP_ADJ', 'deduction', -1000)), 'error 23514', 'as an earning only');
SELECT pg_temp.assert_eq(pg_temp.try(format(:sline, :A, :fnf, 4, 'BASIC', 'earning', -1000)), 'error 23514', 'no other line is below zero');
SET session_replication_role = origin;
