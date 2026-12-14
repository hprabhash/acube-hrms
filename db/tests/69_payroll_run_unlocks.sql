-- Migration 00041 (IMP-098): unlocking an approved payroll run. A payroll.runs.manage holder
-- requests it with a reason; a payroll.runs.approve holder who did not request it approves or
-- declines. Only an approved run, before its bank advice or any release, while no later run is
-- approved or paid; approving returns the run to draft and keeps the approval undone. Nothing
-- else unlocks a run. Red first: before 00041 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-0000000011a1'''
\set uChk '''00000000-0000-7000-8000-0000000011a2'''
\set uFin '''00000000-0000-7000-8000-0000000011a3'''
\set uBoth '''00000000-0000-7000-8000-0000000011a4'''
\set nov '''00000000-0000-7000-8000-0000000011b1'''
\set oct '''00000000-0000-7000-8000-0000000011b2'''
\set sep '''00000000-0000-7000-8000-0000000011b3'''
\set aug '''00000000-0000-7000-8000-0000000011b4'''
\set paid '''00000000-0000-7000-8000-0000000011b5'''
\set sal '''00000000-0000-7000-8000-0000000011c1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'unlock-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'unlock-chk@tenant-a.example', 'Checker', 'active'),
  (:uFin, :A, 'unlock-fin@tenant-a.example', 'Finance', 'active'),
  (:uBoth, :A, 'unlock-both@tenant-a.example', 'Both', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000011d1', :A, 'unlock_mgr_test', 'Unlock manager test', false, false),
  ('00000000-0000-7000-8000-0000000011d2', :A, 'unlock_chk_test', 'Unlock checker test', false, false),
  ('00000000-0000-7000-8000-0000000011d3', :A, 'unlock_fin_test', 'Unlock finance test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000011d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000011d2', 'payroll.runs.approve', 'use'),
  (:A, '00000000-0000-7000-8000-0000000011d3', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000011e1', :A, :uMgr, '00000000-0000-7000-8000-0000000011d1', true, :uMgr),
  ('00000000-0000-7000-8000-0000000011e2', :A, :uChk, '00000000-0000-7000-8000-0000000011d2', true, :uMgr),
  ('00000000-0000-7000-8000-0000000011e3', :A, :uFin, '00000000-0000-7000-8000-0000000011d3', true, :uMgr),
  ('00000000-0000-7000-8000-0000000011e4', :A, :uBoth, '00000000-0000-7000-8000-0000000011d1', true, :uMgr),
  ('00000000-0000-7000-8000-0000000011e5', :A, :uBoth, '00000000-0000-7000-8000-0000000011d2', true, :uMgr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uFin, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBoth, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- Approved runs: November (latest); October, with November approved after it; September,
-- with an exported bank advice; August, with a released held salary. And a paid run (July).
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  (:nov, :A, '2026-11-01', '2026-11-30', 'approved', now(), :uMgr, now(), :uChk),
  (:oct, :A, '2026-10-01', '2026-10-31', 'approved', now(), :uMgr, now(), :uChk),
  (:sep, :A, '2026-09-01', '2026-09-30', 'approved', now(), :uMgr, now(), :uChk),
  (:aug, :A, '2026-08-01', '2026-08-31', 'approved', now(), :uMgr, now(), :uChk);
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, disbursed_at, disbursed_by) VALUES
  (:paid, :A, '2026-07-01', '2026-07-31', 'disbursed', now(), :uMgr, now(), :uChk, now(), :uMgr);
SET session_replication_role = replica;
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net) VALUES
  (:A, :nov, :asha, :sal, 30, 30, 100000, 100000, 3200, 96800);
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, held) VALUES
  (:A, :aug, :asha, :sal, 31, 31, 100000, 100000, 3200, 96800, true);
INSERT INTO payroll_hold_releases (tenant_id, run_id, employee_id, reason, released_by) VALUES (:A, :aug, :asha, 'Bank details received', :uChk);
INSERT INTO payroll_bank_advices (tenant_id, id, run_id, reference, created_by) VALUES
  (:A, '00000000-0000-7000-8000-0000000011f1', :sep, 'SAL-202609-0000ABCD', :uMgr);
SET session_replication_role = origin;

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- The refusal's message, with ids masked, to tell refusals of one SQLSTATE apart.
CREATE FUNCTION pg_temp.why(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query;
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN regexp_replace(SQLERRM, '[0-9a-f-]{36}', 'X', 'g');
END
$$;
\set mgr '''6666666666666666666666666666666666666666666666666666666666666666'''
\set chk '''7777777777777777777777777777777777777777777777777777777777777777'''
\set fin '''8888888888888888888888888888888888888888888888888888888888888888'''
\set both '''9999999999999999999999999999999999999999999999999999999999999999'''
\set ask '$q$INSERT INTO payroll_run_unlocks (tenant_id, run_id, reason) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L) RETURNING ''asked''$q$'
\set decide '$q$UPDATE payroll_run_unlocks SET status = %L, decision_note = %L WHERE run_id = %L AND status = ''pending'' RETURNING ''decided''$q$'

-- Nothing else unlocks a run.
SELECT pg_temp.assert_fails(format($q$UPDATE payroll_runs SET status = 'draft' WHERE id = %L$q$, :nov), '55000', 'even the owner cannot move an approved run to draft directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'draft' WHERE id = %L RETURNING 'x'$q$, :nov)), 'error 55000', 'nor can an approver');

-- Requesting.
SELECT pg_temp.assert_eq(pg_temp.as_app(:fin, format(:ask, :nov, 'Wrong bonus amount')), 'error 42501', 'a viewer cannot request an unlock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:ask, :nov, 'Wrong bonus amount')), 'error 42501', 'an approver alone cannot request one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:ask, :nov, 'no')), 'error 23514', 'a reason of at least 3 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:ask, :paid, 'Wrong bonus amount')), 'error 55000', 'a paid run is not unlocked');
SELECT pg_temp.assert_eq(pg_temp.why(:mgr, format(:ask, :paid, 'Wrong bonus amount')), 'payroll run X is paid', 'because it is paid');
SELECT pg_temp.assert_eq(pg_temp.why(:mgr, format(:ask, :sep, 'Wrong bonus amount')), 'payroll run X has an exported bank advice', 'nor one whose bank advice was exported');
SELECT pg_temp.assert_eq(pg_temp.why(:mgr, format(:ask, :aug, 'Wrong bonus amount')), 'payroll run X has a released held salary', 'nor one with a released held salary');
SELECT pg_temp.assert_eq(pg_temp.why(:mgr, format(:ask, :oct, 'Wrong bonus amount')), 'a later payroll run than X is approved', 'nor one with a later approved run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:ask, :nov, 'Wrong bonus amount')), 'asked', 'a manager requests it');
SELECT pg_temp.assert_eq((SELECT requested_by::text || ' ' || status FROM payroll_run_unlocks WHERE run_id = :nov), :uMgr || ' pending', 'the requester is the caller, and it waits');
SELECT pg_temp.assert_eq(pg_temp.as_app(:both, format(:ask, :nov, 'Another reason')), 'error 23505', 'one open request a run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_unlocks (tenant_id, run_id, reason, requested_by) VALUES (%L, %L, 'x y z', %L) RETURNING 'x'$q$, :A, :nov, :uChk)), 'error 42501', 'the requester cannot be named by the caller');
SELECT pg_temp.assert_eq(pg_temp.as_app(:fin, format($q$SELECT count(*)::text FROM payroll_run_unlocks WHERE run_id = %L$q$, :nov)), '1', 'viewers read requests');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format($q$SELECT count(*)::text FROM payroll_run_unlocks WHERE run_id = %L$q$, :nov)), '0', 'another company does not');

-- Deciding.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:decide, 'approved', NULL, :nov)), 'ok', 'a manager cannot decide (no row is theirs to change)');
SELECT pg_temp.assert_eq((SELECT status FROM payroll_run_unlocks WHERE run_id = :nov), 'pending', 'still waiting');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_run_unlocks SET reason = 'changed' WHERE run_id = %L RETURNING 'x'$q$, :nov)), 'error 42501', 'the reason is never changed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:decide, 'declined', NULL, :nov)), 'error 23514', 'declining needs a note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:decide, 'declined', 'Fix it in December', :nov)), 'decided', 'an approver declines');
SELECT pg_temp.assert_eq((SELECT decided_by::text || ' ' || status FROM payroll_run_unlocks WHERE run_id = :nov), :uChk || ' declined', 'the decider is the caller');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_run_unlocks SET status = 'approved' WHERE run_id = %L RETURNING 'x'$q$, :nov)), 'error 55000', 'a decision is final');
SELECT pg_temp.assert_eq((SELECT status FROM payroll_runs WHERE id = :nov), 'approved', 'declining leaves the run locked');

-- The requester cannot approve their own request.
SELECT pg_temp.assert_eq(pg_temp.as_app(:both, format(:ask, :nov, 'Wrong bonus amount')), 'asked', 'someone holding both rights asks');
SELECT pg_temp.assert_eq(pg_temp.as_app(:both, format(:decide, 'approved', NULL, :nov)), 'ok', 'and cannot approve their own request');
SELECT pg_temp.assert_eq((SELECT status FROM payroll_run_unlocks WHERE run_id = :nov AND requested_by = :uBoth), 'pending', 'still waiting for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:decide, 'approved', NULL, :nov)), 'decided', 'another approver approves');
SELECT pg_temp.assert_eq((SELECT status || ' ' || (approved_at IS NULL)::text || ' ' || (computed_by = :uMgr)::text FROM payroll_runs WHERE id = :nov), 'draft true true', 'the run is open again, its approval cleared, its computation kept');
SELECT pg_temp.assert_eq((SELECT (approved_by_before = :uChk)::text || ' ' || (approved_at_before IS NOT NULL)::text FROM payroll_run_unlocks WHERE run_id = :nov AND status = 'approved'), 'true true', 'the approval undone is kept');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM payroll_run_lines WHERE run_id = :nov), '1', 'its lines stay until computed again');
SELECT pg_temp.assert_eq(pg_temp.why(:mgr, format(:ask, :nov, 'Again')), 'payroll run X is not approved', 'an open run has nothing to unlock');

-- Rules are checked again on approval: October's request, then a later run approved.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:ask, :oct, 'Wrong bonus amount')), 'asked', 'October is requested');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING 'computed'$q$, :nov)), 'computed', 'November is computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING 'approved'$q$, :nov)), 'approved', 'and approved again');
SELECT pg_temp.assert_eq(pg_temp.why(:chk, format(:decide, 'approved', NULL, :oct)), 'a later payroll run than X is approved', 'November approved since, so October stays locked');
SELECT pg_temp.assert_eq((SELECT status FROM payroll_runs WHERE id = :oct), 'approved', 'locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:decide, 'declined', 'November is approved', :oct)), 'decided', 'it can still be declined');

-- History is kept.
SELECT pg_temp.assert_fails(format($q$DELETE FROM payroll_run_unlocks WHERE run_id = %L$q$, :nov), 'P0001', 'requests are never deleted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$DELETE FROM payroll_run_unlocks WHERE run_id = %L RETURNING 'x'$q$, :nov)), 'error 42501', 'the application has no delete right');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action IN ('payroll_run.unlock_requested', 'payroll_run.unlock_declined', 'payroll_run.unlocked')), '3', 'audit actions registered');
