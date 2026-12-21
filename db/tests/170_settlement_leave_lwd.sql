-- Migration 00150 (Z-27b; owner decision D-14 (1)): a settlement encashes the earned-leave balance on
-- the last working day: the allowance accrued to it plus the days carried from the year before, less
-- leave taken. A yearly allowance accrues a twelfth a month (here 24 days: 2 a month, LWD in March).
-- Red first: before 00150 the whole year's 24 days counted. Synthetic data.
\i db/tests/_assertions.sql
\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set eng '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set uPay '''00000000-0000-7000-8000-0000000170a1'''
\set lata '''00000000-0000-7000-8000-0000000170b1'''
\set ravi '''00000000-0000-7000-8000-0000000170b2'''
\set el '''00000000-0000-7000-8000-0000000170c1'''
\set pay '''7070707070707070707070707070707070707070707070707070707070707070'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uPay, :A, 'lwd-pay@tenant-a.example', 'Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000170d1', :A, 'lwd_pay', 'Payroll 170', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000170d1', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES ('00000000-0000-7000-8000-0000000170e1', :A, :uPay, '00000000-0000-7000-8000-0000000170d1', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
VALUES (:A, :uPay, sha256(convert_to(repeat('70', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:lata, :A, 'ATS-000170', 'Lata', 'Rao', '2020-01-06', 'active'),
  (:ravi, :A, 'ATS-000171', 'Ravi', 'Das', '2025-01-10', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :lata, '2020-01-06', :hq, :eng, :desig), (:A, :ravi, '2025-01-10', :hq, :eng, :desig);
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:el, :A, 'EL', 'Earned leave', true, 24);
INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
                        final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
  ('00000000-0000-7000-8000-0000000170f1', :A, :lata, 'resignation', 'Moving', '2025-01-13', '2025-03-14', 60, '2025-03-14',
   '2025-03-14', 0, 0, false, 'clearing', :uPay, :uPay, now(), :uPay),
  ('00000000-0000-7000-8000-0000000170f2', :A, :ravi, 'resignation', 'Studies', '2025-01-13', '2025-03-14', 60, '2025-03-14',
   '2025-03-14', 0, 0, false, 'clearing', :uPay, :uPay, now(), :uPay);
INSERT INTO leave_year_closings (id, tenant_id, year, leave_law, closed_by) VALUES ('00000000-0000-7000-8000-0000000170a9', :A, 2024, 'osh_code', :uPay);
INSERT INTO leave_year_closing_lines (tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed)
VALUES (:A, '00000000-0000-7000-8000-0000000170a9', :lata, :el, 8, 5, 0, 3, 0);

CREATE FUNCTION pg_temp.as_pay(query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat('70', 32));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'NULL');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

SELECT pg_temp.assert_eq(pg_temp.as_pay(format($q$SELECT app.settlement_earned_leave(%L, 'EL', 2025)::text$q$, :lata)), '11.0',
  'January to March accrue 6 days, with the 5 carried from 2024');
SELECT pg_temp.assert_eq(pg_temp.as_pay(format($q$SELECT app.settlement_leave_carried(%L, 'EL', 2025)::text$q$, :lata)), '5.0', 'the days carried');
SELECT pg_temp.assert_eq(pg_temp.as_pay(format($q$SELECT app.settlement_leave_carried(%L, 'EL', 2025)::text$q$, :ravi)), '0', 'a joiner of the year carried none');
SELECT pg_temp.assert_eq(pg_temp.as_pay(format($q$SELECT app.settlement_earned_leave(%L, 'EL', 2025)::text$q$, :ravi)), '6.0', 'January to March for a joiner of 10 January');
SELECT pg_temp.assert_eq((SELECT app.leave_entitlement_of(:A, :lata, :el, 2025, '2025-03-14')::text), '29.0', 'the leave module''s own entitlement is unchanged (the year up front)');
-- The closings are append-only; 2025 was never closed, so a 2026 settlement cannot know the days carried.
SELECT pg_temp.assert_eq(pg_temp.as_pay(format($q$SELECT app.settlement_leave_carried(%L, 'EL', 2026)::text$q$, :lata)), 'NULL', '2025 not closed: unknown');
