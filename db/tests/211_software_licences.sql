-- Migration 00193 (Z-37b; owner decision D-27 (6); KL-95): software licences with seats,
-- assignments and an expiry warning.
--   1. A licence has a number of seats, an optional expiry date and an optional branch; it is kept
--      like an asset (assets.view reads, assets.manage writes, in the branches a grant covers).
--   2. A seat goes to one employee at a time; never more open seats than the licence has, and the
--      seats are never cut below those in use. A seat is released once, on or after it was given.
--   3. app.licence_expiry_run tells asset managers covering the branch once, when the expiry is
--      within asset_settings.licence_warning_days (30 by default, a company setting); a new expiry
--      date warns again.
-- Red first: before 00193 there are no licences. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set cbe '''00000000-0000-7000-8000-0000000022b2'''
\set uAll '''00000000-0000-7000-8000-0000000022a1'''
\set uCbe '''00000000-0000-7000-8000-0000000022a3'''
\set ravi '''00000000-0000-7000-8000-0000000022e4'''
\set lic '''00000000-0000-7000-8000-0000000022c1'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'sl-all@tenant-a.example', 'All IT', 'active'),
  (:uCbe, :A, 'sl-cbe@tenant-a.example', 'CBE IT', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:ravi, :A, 'ATS-002204', 'Ravi', 'R', 'sl-ravi@tenant-a.example', '2025-01-01', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000022d1', :A, 'sl_it_test', 'IT test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000022d1', 'assets.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000022f1', :A, :uAll, '00000000-0000-7000-8000-0000000022d1', true, :uAll),
  ('00000000-0000-7000-8000-0000000022f3', :A, :uCbe, '00000000-0000-7000-8000-0000000022d1', false, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000022f3', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uCbe, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat(tok, 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- 1. Licences by branch.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO software_licences (id, tenant_id, name, publisher, seats, expires_on, branch_id) VALUES (%L, %L, 'Figma Professional', 'Figma', 2, '2027-01-20', %L) RETURNING 'ok'$q$, :lic, :A, :hq)), 'ok', 'all-branch IT adds a head-office licence');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO software_licences (tenant_id, name, seats) VALUES (%L, 'figma professional', 1) RETURNING 'ok'$q$, :A)), 'error 23505', 'a name is unique, whatever the case');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO software_licences (tenant_id, name, seats) VALUES (%L, 'Zero', 0) RETURNING 'ok'$q$, :A)), 'error 23514', 'a licence has a seat at least');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', 'SELECT count(*)::text FROM software_licences'), '0', 'Coimbatore IT reads no head-office licence');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($q$INSERT INTO software_licences (tenant_id, name, seats, branch_id) VALUES (%L, 'Office', 5, %L) RETURNING 'ok'$q$, :A, :hq)), 'error 42501', 'nor adds one there');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($q$INSERT INTO software_licences (tenant_id, name, seats, branch_id) VALUES (%L, 'Office', 5, %L) RETURNING 'ok'$q$, :A, :cbe)), 'ok', 'but adds one in Coimbatore');

-- 2. Seats.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO licence_seats (tenant_id, licence_id, employee_id, assigned_on) VALUES (%L, %L, %L, '2026-12-01'), (%L, %L, %L, '2026-12-01') RETURNING 'ok'$q$, :A, :lic, :asha, :A, :lic, :ravi)), 'ok', 'IT gives both seats');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  ('00000000-0000-7000-8000-0000000022e5', :A, 'ATS-002205', 'Uma', 'U', 'sl-uma@tenant-a.example', '2025-01-01', 'active');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO licence_seats (tenant_id, licence_id, employee_id, assigned_on) VALUES (%L, %L, '00000000-0000-7000-8000-0000000022e5', '2026-12-02') RETURNING 'ok'$q$, :A, :lic)), 'error 23514', 'no third seat on a licence of two');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE software_licences SET seats = 1 WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :lic)), 'error 23514', 'nor fewer seats than are in use');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE licence_seats SET released_on = '2026-11-30' WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :ravi)), 'error 23514', 'a seat is released on or after it was given');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE licence_seats SET released_on = '2026-12-05' WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :ravi)), '1', 'Ravi''s seat is released');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE licence_seats SET released_on = '2026-12-06' WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :ravi)), 'error 23514', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO licence_seats (tenant_id, licence_id, employee_id, assigned_on) VALUES (%L, %L, %L, '2026-12-06') RETURNING 'ok'$q$, :A, :lic, :asha)), 'error 23505', 'one open seat a person');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO licence_seats (tenant_id, licence_id, employee_id, assigned_on) VALUES (%L, %L, '00000000-0000-7000-8000-0000000022e5', '2026-12-06') RETURNING 'ok'$q$, :A, :lic)), 'ok', 'the freed seat goes to Uma');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($q$INSERT INTO licence_seats (tenant_id, licence_id, employee_id, assigned_on) VALUES (%L, %L, %L, '2026-12-06') RETURNING 'ok'$q$, :A, :lic, :ravi)), 'error 42501', 'Coimbatore IT gives no head-office seat');
SELECT pg_temp.assert_eq(pg_temp.as_app('a', 'SELECT string_agg(name, '','') FROM software_licences'), 'Figma Professional', 'Asha reads the licence she holds a seat of');
SELECT pg_temp.assert_eq(pg_temp.as_app('a', 'SELECT count(*)::text FROM licence_seats'), '1', 'and her own seat only');

-- 3. Expiry warnings: 30 days ahead by default; once; again for a new expiry date.
SELECT pg_temp.assert_eq((SELECT licence_warning_days::text FROM asset_settings WHERE tenant_id = :A), '30', 'warn 30 days ahead by default');
SELECT pg_temp.assert_eq(app.licence_expiry_run('2026-12-20')::text, '0', 'not 31 days ahead');
SELECT pg_temp.assert_eq(app.licence_expiry_run('2026-12-21')::text, '1', 'but 30 days ahead');
SELECT pg_temp.assert_eq(app.licence_expiry_run('2026-12-22')::text, '0', 'once');
SELECT pg_temp.assert_eq((SELECT string_agg(u.email, ',' ORDER BY u.email) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'licence.expiring'), 'sl-all@tenant-a.example', 'all-branch IT is told, not Coimbatore IT');
UPDATE software_licences SET expires_on = '2027-01-10' WHERE id = :lic;
SELECT pg_temp.assert_eq(app.licence_expiry_run('2026-12-22')::text, '1', 'a new expiry date warns again');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.licence_expiry_run(date)', 'EXECUTE')::text, 'false', 'the run is the worker''s only');

SELECT 'PASS 211_software_licences' AS result;
