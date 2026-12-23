-- Migration 00221 (Z-43e, IMP-356; D-37): year-to-date openings. A payroll runs manager across all
-- branches writes them, never for themselves; one per employee and tax year; the month is the
-- first of a month in the tax year and the regular months paid fit in it; payroll runs viewers
-- read them and nobody else does. Red first: before 00221 the table does not exist.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set pay '''00000000-0000-7000-8000-000000023601'''
\set other '''00000000-0000-7000-8000-000000023602'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:pay, :A, 'ytd-pay@tenant-a.example', 'Payroll', 'active'),
  (:other, :A, 'ytd-other@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000023610', :A, 'ytd_pay', 'Payroll', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000023610', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :pay, '00000000-0000-7000-8000-000000023610', true, :pay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :pay, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :other, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.put(tok text, yr int, through date, months int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text := 'ok';
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    INSERT INTO payroll_ytd_openings (tenant_id, employee_id, tax_year, paid_through, months_paid, gross, taxable, tds, employee_pf,
      professional_tax, hra, basic, half_year_gross, created_by)
    VALUES (app.current_tenant_id(), '00000000-0000-7000-8000-0000000000a5', yr, through, months, 500000, 450000, 20000, 18000, 1000, 100000, 200000, 250000,
      app.current_user_id());
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.seen(tok text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  SELECT count(*) INTO n FROM payroll_ytd_openings;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN n;
END
$$;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('5', 64), 2026, '2026-08-01', 5), 'error 42501', 'without payroll runs manage, nothing is written');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('4', 64), 2026, '2026-08-15', 5), 'error 23514', 'the month is the first of a month');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('4', 64), 2026, '2027-04-01', 5), 'error 23514', 'within the tax year');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('4', 64), 2026, '2026-08-01', 6), 'error 23514', 'April to August is five months at most');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('4', 64), 2026, '2027-03-01', 12), 'ok', 'a whole year fits March');
COMMIT;
DELETE FROM payroll_ytd_openings;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('4', 64), 2026, '2026-08-01', 5), 'ok', 'a payroll runs manager writes one');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('4', 64), 2026, '2026-09-01', 6), 'error 23505', 'one per employee and tax year');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.seen(repeat('4', 64)), 1::bigint, 'a payroll runs manager reads them');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.seen(repeat('5', 64)), 0::bigint, 'others read none');
COMMIT;
UPDATE employees SET user_id = :pay WHERE id = :asha;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.put(repeat('4', 64), 2027, '2027-05-01', 2), 'error 42501', 'never for oneself');
COMMIT;
