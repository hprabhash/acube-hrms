-- Migration 00130 (Z-22a, KL-103; owner decision D-14 and the gratuity defaults of 2026-12-15): the
-- employment type (full-time, fixed-term with its contract end, intern) set only through
-- app.app_set_employee_employment with the record-edit checks; the days actually worked in the 12
-- calendar months before the exit, from attendance (SS Code s.54(B) and its Explanation, BR-GRT-001
-- Q4), null when attendance cannot show them; and the settlement's gratuity inputs (the days payroll
-- enters, a manual s.53(6) forfeiture with its ground and reason). Red first: before 00130 none of
-- this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000152a1'''
\set uView '''00000000-0000-7000-8000-0000000152a2'''
\set uPay '''00000000-0000-7000-8000-0000000152a3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'grat-hr@tenant-a.example', 'HR', 'active'),
  (:uView, :A, 'grat-view@tenant-a.example', 'Viewer', 'active'),
  (:uPay, :A, 'grat-pay@tenant-a.example', 'Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000152d1', :A, 'grat_hr_test', 'Gratuity HR test', false, false),
  ('00000000-0000-7000-8000-0000000152d2', :A, 'grat_view_test', 'Gratuity viewer test', false, false),
  ('00000000-0000-7000-8000-0000000152d3', :A, 'grat_pay_test', 'Gratuity payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000152d1', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000152d2', 'employees.records.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000152d3', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000152e1', :A, :uHr, '00000000-0000-7000-8000-0000000152d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000152e2', :A, :uView, '00000000-0000-7000-8000-0000000152d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000152e3', :A, :uPay, '00000000-0000-7000-8000-0000000152d3', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set hr '''8888888888888888888888888888888888888888888888888888888888888888'''
\set view '''9999999999999999999999999999999999999999999999999999999999999999'''
\set pay '''7777777777777777777777777777777777777777777777777777777777777777'''
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set set '$q$SELECT %L FROM app.app_set_employee_employment(%L, (SELECT updated_at FROM employees WHERE id = %L), %L, %L)$q$'

-- 1. The employment type: full-time unless HR records otherwise; a contract end only on a fixed term.
SELECT pg_temp.assert_eq((SELECT employment_type || ' ' || coalesce(contract_ends::text, '-') FROM employees WHERE id = :asha), 'full_time -', 'full-time by default');
SELECT pg_temp.assert_fails($$UPDATE employees SET employment_type = 'casual' WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, '23514', 'full-time, fixed-term or intern');
SELECT pg_temp.assert_fails($$UPDATE employees SET contract_ends = '2027-01-01' WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, '23514', 'a contract end only on a fixed term');
SELECT pg_temp.assert_fails($$UPDATE employees SET employment_type = 'fixed_term', contract_ends = '2025-12-31' WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, '23514', 'a contract ends after joining');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE employees SET employment_type = 'intern' WHERE id = %L RETURNING 'x'$q$, :asha)), 'error 42501', 'the application never writes it directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:set, 'set', :asha, :asha, 'fixed_term', '2027-01-04')), 'error ACB04', 'viewing records is not editing them');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:set, 'set', :asha, :asha, 'fixed_term', '2027-01-04')), 'error ACB04', 'another company cannot set it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT 'set' FROM app.app_set_employee_employment(%L, now() - interval '1 year', 'intern', NULL)$q$, :asha)), 'error ACB06', 'a stale version is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'set', :asha, :asha, 'full_time', '2027-01-04')), 'error 23514', 'the function checks the values too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'set', :asha, :asha, 'fixed_term', '2027-01-04')), 'set', 'HR sets a fixed term');
SELECT pg_temp.assert_eq((SELECT employment_type || ' ' || contract_ends FROM employees WHERE id = :asha), 'fixed_term 2027-01-04', 'stored');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'employee.updated' AND entity_id = :asha ORDER BY occurred_at DESC, id DESC LIMIT 1),
  '{"fields": ["employment_type", "contract_ends"]}', 'audited by field name');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'set', :asha, :asha, 'fixed_term', '2027-01-04')), 'set', 'the same values again');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE action = 'employee.updated' AND entity_id = :asha), '1', 'change nothing and record nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$SELECT employment_type FROM employees WHERE id = %L$q$, :asha)), 'fixed_term', 'shown with the record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'set', :asha, :asha, 'full_time', NULL)), 'set', 'and made permanent');
SELECT pg_temp.assert_eq((SELECT employment_type || ' ' || coalesce(contract_ends::text, '-') FROM employees WHERE id = :asha), 'full_time -', 'the contract end goes with it');

-- 2. Days actually worked, Asha joined Monday 5 January 2026; the exit is Tuesday 31 March 2026.
-- The window is the 12 calendar months before, from joining: 86 days, 24 of them Saturdays and Sundays.
\set worked '$q$SELECT coalesce(app.gratuity_days_worked(%L, %L)::text, ''unknown'')$q$'
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES
  ('00000000-0000-7000-8000-0000000152b1', :A, 'G152', 'Casual leave 152', true, 12);
INSERT INTO leave_types (id, tenant_id, code, name, paid, kind) VALUES
  ('00000000-0000-7000-8000-0000000152b2', :A, 'U152', 'Unpaid leave 152', false, 'unpaid');
-- Paid leave on Monday 12 and Tuesday 13 January; unpaid leave from Monday 2 to Sunday 15 February,
-- which holds four weekly offs; a pending paid day that does not count.
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) VALUES
  ('00000000-0000-7000-8000-0000000152c1', :A, :asha, '00000000-0000-7000-8000-0000000152b1', '2026-01-12', '2026-01-13', 2, 'approved'),
  ('00000000-0000-7000-8000-0000000152c2', :A, :asha, '00000000-0000-7000-8000-0000000152b2', '2026-02-02', '2026-02-15', 10, 'approved'),
  ('00000000-0000-7000-8000-0000000152c3', :A, :asha, '00000000-0000-7000-8000-0000000152b1', '2026-03-02', '2026-03-02', 1, 'pending');
INSERT INTO holiday_calendars (id, tenant_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-0000000152f1', :A, 2026, 'published', now());
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES (:A, '00000000-0000-7000-8000-0000000152f1', '2026-01-26', 'Republic Day');

SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:worked, :asha, '2026-03-31')), 'unknown', 'no attendance in the window: attendance cannot show the days');
-- Punches on Tuesday 6 to Thursday 8 January, two on the 6th; one on Wednesday 1 April, after the exit.
INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
  (:A, :asha, 'in', timestamptz '2026-01-06 09:00+05:30'), (:A, :asha, 'out', timestamptz '2026-01-06 18:00+05:30'),
  (:A, :asha, 'in', timestamptz '2026-01-07 09:00+05:30'), (:A, :asha, 'in', timestamptz '2026-01-08 09:00+05:30'),
  (:A, :asha, 'in', timestamptz '2026-04-01 09:00+05:30');
-- An approved correction for Friday 9 January, and a rejected one for Monday 19 January.
INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status) VALUES
  (:A, :asha, '2026-01-09', timestamptz '2026-01-09 09:00+05:30', timestamptz '2026-01-09 18:00+05:30', 'Forgot to punch', 'approved'),
  (:A, :asha, '2026-01-19', timestamptz '2026-01-19 09:00+05:30', timestamptz '2026-01-19 18:00+05:30', 'Forgot to punch', 'rejected');
-- 24 weekly offs less the 4 in unpaid leave, the holiday, 3 punched days, 2 paid leave days and the correction.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:worked, :asha, '2026-03-31')), '27', 'the days actually worked, with paid leave, weekly offs and holidays');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:worked, :asha, '2026-01-07')), '2', 'only up to the exit: the 6th and 7th; Monday the 5th is not worked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:worked, :asha, '2027-04-30')), 'unknown', 'a later window without attendance (from 1 May 2026)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:worked, :asha, '2026-03-31')), 'unknown', 'the employee does not read it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:worked, :asha, '2026-03-31')), 'unknown', 'nor does a records viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:worked, :asha, '2026-03-31')), 'unknown', 'nor another company');

-- 3. The settlement's gratuity inputs: the application writes them with the statement.
SELECT pg_temp.assert_eq((SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges
    WHERE table_name = 'settlements' AND grantee = 'acube_app' AND privilege_type = 'INSERT' AND column_name LIKE 'gratuity\_%'),
  'gratuity_days_counted,gratuity_days_entered,gratuity_due,gratuity_forfeit_ground,gratuity_forfeit_reason,gratuity_forfeited,gratuity_interest,gratuity_review,gratuity_review_reason',
  'the gratuity inputs are written with the statement');
SELECT pg_temp.assert_eq((SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint
    WHERE conrelid = 'settlements'::regclass AND contype = 'c' AND conname ~ '^settlements_gratuity_(days|forfeit|interest)_check$'),
  'settlements_gratuity_days_check,settlements_gratuity_forfeit_check,settlements_gratuity_interest_check', 'their checks');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'settlements_gratuity_forfeit_check') ~ 'moral_turpitude', 't',
  'a forfeiture names its s.53(6) ground');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'settlement.gratuity_forfeited'), '1', 'a forfeiture is audited');
