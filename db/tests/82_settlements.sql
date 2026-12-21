-- Migration 00058 (IMP-125; HR-011): the full-and-final settlement. A settlement is a payroll run
-- of kind settlement for one exit case: payroll (payroll.runs.manage) opens it once the final last
-- working day (LWD) has passed, for a confirmed or clearing exit, and that moves the case to
-- settling and the employee to exited; someone other than the maker (and never the subject)
-- approves it, which settles the case; marking it paid closes the case. The settlement statement
-- (settlements, settlement_lines) is read by payroll and by HR covering the employee. Payroll reads
-- the confirmed cases and the terms a settlement needs. A monthly run that still pays a person whose
-- settlement pays the final month is not approved. Red first: before 00058 none of this exists.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set eng '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set uPay '''00000000-0000-7000-8000-0000000025a1'''
\set uChk '''00000000-0000-7000-8000-0000000025a2'''
\set uHr '''00000000-0000-7000-8000-0000000025a3'''
\set ravi '''00000000-0000-7000-8000-0000000025b1'''
\set meera '''00000000-0000-7000-8000-0000000025b2'''
\set sam '''00000000-0000-7000-8000-0000000025b3'''
\set case1 '''00000000-0000-7000-8000-0000000025c1'''
\set case2 '''00000000-0000-7000-8000-0000000025c2'''
\set case3 '''00000000-0000-7000-8000-0000000025c3'''

-- The audit names.
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions
                           WHERE action LIKE 'settlement.%' OR action IN ('exit.settling', 'exit.settled', 'exit.closed', 'exit.letter_downloaded')),
  'exit.closed,exit.letter_downloaded,exit.settled,exit.settling,settlement.computed,settlement.gratuity_forfeited,settlement.statement_downloaded,settlement.viewed',
  'settlement moves, reads and downloads are audited');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'payroll_runs_kind_check'),
  'CHECK ((kind = ANY (ARRAY[''regular''::text, ''off_cycle''::text, ''settlement''::text])))', 'a run may be a settlement');

-- Fixtures: payroll (manage, approve, view), a checker (approve), HR (exits.manage); Ravi leaves
-- (clearing, LWD five days ago, consented to set-off, 10 days short); Meera's LWD is still ahead;
-- Sam's resignation is only submitted.
SELECT app.company_today(:A) AS today \gset
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'st-pay@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'st-chk@tenant-a.example', 'Checker', 'active'),
  (:uHr, :A, 'st-hr@tenant-a.example', 'HR', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:ravi, :A, 'ATS-000052', 'Ravi', 'Kumar', '2024-01-08', 'active'),
  (:meera, :A, 'ATS-000053', 'Meera', 'Nair', '2024-03-01', 'active'),
  (:sam, :A, 'ATS-000054', 'Sam', 'Joseph', '2025-06-02', 'probation');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :ravi, '2024-01-08', :hq, :eng, :desig, :asha),
  (:A, :meera, '2024-03-01', :hq, :eng, :desig, NULL),
  (:A, :sam, '2025-06-02', :hq, :eng, :desig, NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000025d1', :A, 'st_pay', 'Settlement payroll', false, false),
  ('00000000-0000-7000-8000-0000000025d2', :A, 'st_chk', 'Settlement checker', false, false),
  ('00000000-0000-7000-8000-0000000025d3', :A, 'st_hr', 'Settlement HR', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000025d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000025d1', 'payroll.runs.approve', 'use'),
  (:A, '00000000-0000-7000-8000-0000000025d1', 'payroll.runs.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000025d2', 'payroll.runs.approve', 'use'),
  (:A, '00000000-0000-7000-8000-0000000025d3', 'exits.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000025e1', :A, :uPay, '00000000-0000-7000-8000-0000000025d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000025e2', :A, :uChk, '00000000-0000-7000-8000-0000000025d2', true, :uPay),
  ('00000000-0000-7000-8000-0000000025e3', :A, :uHr, '00000000-0000-7000-8000-0000000025d3', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- History recorded by the owner (no bound user), as seeds do.
INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
                        final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
  (:case1, :A, :ravi, 'resignation', 'Career growth', :'today'::date - 55, :'today'::date - 5, 60, :'today'::date + 5,
   :'today'::date - 5, 10, 0, true, 'clearing', :uHr, :uHr, now(), :uHr),
  (:case2, :A, :meera, 'resignation', 'Relocation', :'today'::date - 55, :'today'::date + 5, 60, :'today'::date + 5,
   :'today'::date + 5, 0, 0, false, 'confirmed', :uHr, :uHr, now(), :uHr);
INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd, status, created_by, updated_by) VALUES
  (:case3, :A, :sam, 'resignation', 'Studies', :'today', :'today'::date + 30, 30, :'today'::date + 30, 'submitted', :uHr, :uHr);
SELECT pg_temp.assert_eq((SELECT status || ' ' || exit_date FROM employees WHERE id = :ravi), 'on_notice ' || (:'today'::date - 5), 'Ravi is on notice to his LWD');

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
\set pay '''7777777777777777777777777777777777777777777777777777777777777777'''
\set chk '''8888888888888888888888888888888888888888888888888888888888888888'''
\set hr '''9999999999999999999999999999999999999999999999999999999999999999'''
\set mgr '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- Payroll reads the confirmed cases and what a settlement needs; nobody else gains anything.
\set count '$q$SELECT count(*)::text FROM exit_cases WHERE id = %L$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:count, :case1)), '1', 'payroll reads a confirmed exit');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:count, :case3)), '0', 'but not one only submitted');
\set terms '$q$SELECT string_agg(shortfall_days || '' '' || waived_days || '' '' || recovery_consent, '','') FROM app.exit_case_settlement_terms(%L)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:terms, :case1)), '10 0 true', 'payroll reads the settlement terms');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:terms, :case1)), '10 0 true', 'and HR');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:terms, :case1)), 'ok', 'not the manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT count(*)::text FROM app.exit_case_private(%L)$q$, :case1)), '0', 'payroll still reads no reason or note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT weekly_off::text || ' ' || cardinality(holidays) FROM app.settlement_calendar(%L, %L, %L)$q$, :ravi, :'today', :'today'::date + 30)),
  '{6,7} 0', 'the working calendar: the leave settings'' weekly offs (Saturday and Sunday by default) and no holidays');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT count(*)::text FROM app.settlement_calendar(%L, %L, %L)$q$, :ravi, :'today', :'today'::date + 30)), '0', 'only for payroll and HR');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT coalesce(app.settlement_earned_leave(%L, 'EL', 2026)::text, 'none')$q$, :ravi)), 'none', 'no earned-leave type: no balance');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT coalesce(app.settlement_earned_leave(%L, 'EL', 2026)::text, 'none')$q$, :ravi)), 'none', 'and none for others');

-- Opening a settlement.
\set open '$q$INSERT INTO payroll_runs (tenant_id, period, pay_date, kind, label, exit_case_id) VALUES (%L, date_trunc(''month'', %L::date)::date, %L, ''settlement'', ''Settlement ATS-000052'', %L) RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date, kind, label) VALUES (%L, date_trunc('month', %L::date)::date, %L, 'settlement', 'Settlement') RETURNING status$q$, :A, :'today', :'today')),
  'error 23514', 'a settlement names its exit');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:open, :A, :'today'::date + 5, :'today', :case2)), 'error 23514', 'not before the LWD has passed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:open, :A, :'today', :'today', :case3)), 'error 23514', 'not for an exit only submitted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:open, :A, :'today'::date - 70, :'today', :case1)), 'error 23514', 'the run''s month is the LWD''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:open, :A, :'today'::date - 5, :'today', :case1)), 'error 42501', 'HR does not open one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:open, :A, :'today'::date - 5, :'today', :case1)), 'draft', 'payroll opens Ravi''s settlement');
SELECT pg_temp.assert_eq((SELECT c.status || ' ' || e.status FROM exit_cases c JOIN employees e ON e.id = c.employee_id WHERE c.id = :case1),
  'settling exited', 'the exit is settling and Ravi has left');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:open, :A, :'today'::date - 5, :'today', :case1)), 'error 23514', 'one settlement per exit (it is settling now; a unique index backs this)');
SELECT id AS run FROM payroll_runs WHERE exit_case_id = :case1 \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET status = 'settled' WHERE id = %L RETURNING status$q$, :case1)), 'error 23514', 'HR does not move a settling exit');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO payroll_run_holds (tenant_id, run_id, employee_id, reason) VALUES (%L, %L, %L, 'No bank') RETURNING 'held'$q$, :A, :'run', :ravi)),
  'error 23514', 'a settlement takes no holds or one-time pay');

-- The statement: written by payroll, read by payroll and HR covering the employee.
\set stmt '$q$INSERT INTO settlements (tenant_id, run_id, exit_case_id, last_working_day, fixed_gross, gross, deductions, net, receivable, shortfall_days, shortfall_value, notice_pay_days, earned_leave_days, cap_base, cap, settlement_due, gratuity_due, letters_due, gratuity_review) VALUES (%L, %L, %L, %L, 60000, 50000, 5000, 45000, 15000, 10, 20000, 0, 10, 30000, 15000, %L, %L, %L, false) RETURNING employee_id::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:stmt, :A, :'run', :case1, :'today'::date - 5, :'today', :'today', :'today')), 'error 42501', 'HR writes no statement');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:stmt, :A, :'run', :case1, :'today'::date - 5, :'today', :'today', :'today')), :ravi, 'payroll writes it, for the exit''s employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO settlement_lines (tenant_id, run_id, position, code, label, kind, value, wage, basis) VALUES (%L, %L, 1, 'LEAVE_ENCASHMENT', 'Leave encashment', 'earning', 50000, false, 'Fixed gross 60,000 / 26 x 10 days') RETURNING kind$q$, :A, :'run')),
  'earning', 'and its lines');
\set read '$q$SELECT count(*)::text FROM settlements s JOIN settlement_lines l USING (tenant_id, run_id) WHERE s.run_id = %L$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:read, :'run')), '1', 'payroll reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:read, :'run')), '1', 'HR covering Ravi reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:read, :'run')), '0', 'his manager does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:read, :'run')), '0', 'nor another company');

-- Approval by someone other than the maker settles the case; paying it closes the case.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, flags) VALUES (%L, %L, %L, 30, 25, 50000, 50000, 5000, 45000, '{leaver}') RETURNING 'line'$q$, :A, :'run', :ravi)),
  'line', 'the run line, without a salary reference');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :'run')), 'computed', 'computed');
-- Its fingerprints (IMP-101) also cover the exit's terms, the leave and calendar, and the exit
-- settings, so approval sees them change; the categories stay the same.
\set marks '$q$SELECT (app.payroll_input_marks(%L)->>%L)$q$'
SELECT pg_temp.as_app(:chk, format(:marks, :'run', 'people')) AS people0, pg_temp.as_app(:chk, format(:marks, :'run', 'leave')) AS leave0,
       pg_temp.as_app(:chk, format(:marks, :'run', 'settings')) AS settings0 \gset
SELECT pg_temp.assert_eq((SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(app_marks) k),
  'bank,claims,declarations,earlier_pay,leave,loans,people,salaries,settings,tax_ids', 'the same categories')
  FROM (SELECT pg_temp.as_app(:chk, format($q$SELECT app.payroll_input_marks(%L)::text$q$, :'run'))::jsonb AS app_marks) x;
UPDATE exit_cases SET waived_days = 2, waiver_reason = 'Handover finished early' WHERE id = :case1;
SELECT pg_temp.assert_eq((pg_temp.as_app(:chk, format(:marks, :'run', 'people')) <> :'people0')::text, 'true', 'the exit''s terms are in people');
INSERT INTO exit_settings (tenant_id, notice_days_probation, notice_days_confirmed, notice_recovery_types, updated_by) VALUES (:A, 15, 45, '{resignation}', :uHr)
  ON CONFLICT (tenant_id) DO UPDATE SET notice_days_confirmed = 45;
SELECT pg_temp.assert_eq((pg_temp.as_app(:chk, format(:marks, :'run', 'settings')) <> :'settings0')::text, 'true', 'the exit settings are in settings');
INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES (:A, extract(year FROM :'today'::date + 1)::int, 'published', now())
  ON CONFLICT DO NOTHING;
UPDATE holiday_calendars SET status = 'published', published_at = coalesce(published_at, now())
 WHERE tenant_id = :A AND branch_id IS NULL AND year = extract(year FROM :'today'::date + 1)::int;
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name)
SELECT :A, id, :'today'::date + 1, 'A holiday' FROM holiday_calendars WHERE tenant_id = :A AND branch_id IS NULL AND year = extract(year FROM :'today'::date + 1)::int
ON CONFLICT DO NOTHING;
SELECT pg_temp.assert_eq((pg_temp.as_app(:chk, format(:marks, :'run', 'leave')) <> :'leave0')::text, 'true', 'the calendar is in leave');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :'run')), 'error 23514', 'not by its maker');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :'run')), 'approved', 'the checker approves');
SELECT pg_temp.assert_eq((SELECT status FROM exit_cases WHERE id = :case1), 'settled', 'the exit is settled');
-- 00149 (Z-27a; D-14 (2)): the worker warns those who manage payroll runs once when the wages fall
-- due (its due date is today here) and once when the date passes unpaid; nothing once it is paid.
CREATE FUNCTION pg_temp.due_job(d date) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_worker;
  v := app.settlement_due_warnings_run(d)::text;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
SELECT pg_temp.assert_eq(pg_temp.due_job(:'today'::date - 30), '0', 'a month ahead: no warning');
SELECT pg_temp.assert_eq(pg_temp.due_job(:'today'), '1', 'due today: warned');
SELECT pg_temp.assert_eq(pg_temp.due_job(:'today'), '0', 'once');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM notifications WHERE notification_type = 'settlement.wage_due' AND recipient_user_id = :uPay), '1', 'payroll is told');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM notifications WHERE notification_type = 'settlement.wage_due' AND recipient_user_id IN (:uChk, :uHr)), '0', 'not those who do not manage runs');
SELECT pg_temp.assert_eq((SELECT title FROM notifications WHERE notification_type = 'settlement.wage_due' AND recipient_user_id = :uPay), 'A settlement''s wages are due by the next working day', 'no name or amount in the title');
SELECT pg_temp.assert_eq(pg_temp.due_job(:'today'::date + 1), '1', 'overdue the next day');
SELECT pg_temp.assert_eq(pg_temp.due_job(:'today'::date + 2), '0', 'overdue once');
SELECT pg_temp.assert_eq((SELECT string_agg(stage || ':' || recipients, ',' ORDER BY stage) FROM settlement_due_notices WHERE run_id = :'run'), 'due:' || (SELECT count(*) FROM notifications WHERE notification_type = 'settlement.wage_due' AND tenant_id = :A) || ',overdue:' || (SELECT count(*) FROM notifications WHERE notification_type = 'settlement.wage_overdue' AND tenant_id = :A), 'the warnings are recorded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, 'SELECT count(*)::text FROM settlement_due_notices'), 'error 42501', 'the app does not read the warning log');
SELECT pg_temp.assert_eq((SELECT rule::text FROM app.statutory_rule_defaults WHERE family = 'settlement'), '{"dueFrom": "lwd", "lettersDueDays": 10, "gratuityDueDays": 30, "wageDueWorkingDays": 2}', 'the due dates are a statutory rule family');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE payroll_runs SET status = 'disbursed' WHERE id = %L RETURNING status$q$, :'run')), 'disbursed', 'paid');
SELECT pg_temp.assert_eq((SELECT status FROM exit_cases WHERE id = :case1), 'closed', 'the exit is closed');
SELECT pg_temp.assert_eq((SELECT string_agg(version::text, ',') FROM exit_cases WHERE id = :case1), '5', 'each move counts a version (and the waiver above)');

-- A monthly run that still pays Ravi for the month his settlement paid is not approved.
-- (Its own refusal, 23514, fires before the run's other approval checks.)
INSERT INTO payroll_runs (id, tenant_id, period, pay_date)
VALUES ('00000000-0000-7000-8000-0000000025f1', :A, date_trunc('month', :'today'::date - 5)::date, date_trunc('month', :'today'::date - 5)::date + 27);
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, error)
VALUES (:A, '00000000-0000-7000-8000-0000000025f1', :ravi, 30, 0, 0, 0, 0, 0, 'no_salary');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, '00000000-0000-7000-8000-0000000025f1')), 'computed', 'the monthly run is computed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, '00000000-0000-7000-8000-0000000025f1')),
  'error 23514', 'the monthly run leaves out a person whose settlement pays the month');
