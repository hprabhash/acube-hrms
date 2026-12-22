-- Migration 00194 (Z-37c; owner decision D-27 (7), (8); KL-95): a maintenance log and refresh dates.
--   1. A device's maintenance log: what was done on a day (a repair, service, upgrade, inspection or
--      other), by which vendor and at what cost, both optional. Entries are added, never changed or
--      removed. The log follows its device's branch: asset viewers read and IT adds in the branches
--      their grant covers.
--   2. A device may carry a refresh date (when it is due to be replaced), on or after its purchase;
--      with the warranty end, it feeds the due report the API answers.
-- Red first: before 00194 there is no log. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set cbe '''00000000-0000-7000-8000-0000000023b2'''
\set uAll '''00000000-0000-7000-8000-0000000023a1'''
\set uCbe '''00000000-0000-7000-8000-0000000023a3'''
\set lap '''00000000-0000-7000-8000-0000000023c1'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'am-all@tenant-a.example', 'All IT', 'active'),
  (:uCbe, :A, 'am-cbe@tenant-a.example', 'CBE IT', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000023d1', :A, 'am_it_test', 'IT test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000023d1', 'assets.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000023f1', :A, :uAll, '00000000-0000-7000-8000-0000000023d1', true, :uAll),
  ('00000000-0000-7000-8000-0000000023f3', :A, :uCbe, '00000000-0000-7000-8000-0000000023d1', false, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000023f3', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uCbe, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO assets (id, tenant_id, tag, category, name, purchase_date, warranty_end, branch_id) VALUES
  (:lap, :A, 'LAP-2301', 'laptop', 'Lenovo ThinkPad T14', '2024-01-10', '2027-01-09', :hq);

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

-- 1. The log.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO asset_maintenance (tenant_id, asset_id, performed_on, kind, description, vendor, cost) VALUES (%L, %L, '2026-11-02', 'repair', 'Keyboard replaced', 'Lenovo service centre', 2450.00) RETURNING 'ok'$q$, :A, :lap)), 'ok', 'IT logs a repair');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO asset_maintenance (tenant_id, asset_id, performed_on, kind, description) VALUES (%L, %L, '2026-11-03', 'polish', 'Shined') RETURNING 'ok'$q$, :A, :lap)), 'error 23514', 'only the known kinds');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO asset_maintenance (tenant_id, asset_id, performed_on, kind, description) VALUES (%L, %L, '2026-11-03', 'service', '  ') RETURNING 'ok'$q$, :A, :lap)), 'error 23514', 'with words saying what was done');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO asset_maintenance (tenant_id, asset_id, performed_on, kind, description, cost) VALUES (%L, %L, '2026-11-03', 'service', 'Cleaned', -1) RETURNING 'ok'$q$, :A, :lap)), 'error 23514', 'and no negative cost');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'WITH u AS (UPDATE asset_maintenance SET description = ''Changed'' RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'an entry is never changed');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'WITH u AS (DELETE FROM asset_maintenance RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'nor removed');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', 'SELECT count(*)::text FROM asset_maintenance'), '0', 'Coimbatore IT reads no head-office log');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($q$INSERT INTO asset_maintenance (tenant_id, asset_id, performed_on, kind, description) VALUES (%L, %L, '2026-11-03', 'service', 'Cleaned') RETURNING 'ok'$q$, :A, :lap)), 'error 42501', 'nor adds to it');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'SELECT string_agg(kind || '' '' || cost::text, '','') FROM asset_maintenance'), 'repair 2450.00', 'all-branch IT reads the log');

-- 2. Refresh dates.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE assets SET refresh_on = '2028-01-10' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :lap)), '1', 'IT sets a refresh date');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE assets SET refresh_on = '2023-12-31' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :lap)), 'error 23514', 'not before the purchase');

SELECT 'PASS 212_asset_maintenance' AS result;
