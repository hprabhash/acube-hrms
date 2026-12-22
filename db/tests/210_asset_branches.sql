-- Migration 00192 (Z-37a; owner decision D-27 (1), (2), (4), (5); KL-95): assets by branch.
--   1. An asset may belong to a branch. assets.view and assets.manage work in the branches a grant
--      covers; an asset without a branch is for all-branch holders only. Custody follows its
--      asset's branch; requests to IT follow the requester's branch.
--   2. A manager reads the devices their direct reports hold now, and their custody (D-01).
--   3. A handover may carry a date the device is due back; app.asset_returns_due_run tells the
--      holder once when that day comes (notice asset.return_due). A transfer tells the previous
--      holder (asset.transferred).
-- Red first: before 00192 assets have no branch. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set cbe '''00000000-0000-7000-8000-0000000021b2'''
\set uAll '''00000000-0000-7000-8000-0000000021a1'''
\set uHq '''00000000-0000-7000-8000-0000000021a2'''
\set uCbe '''00000000-0000-7000-8000-0000000021a3'''
\set uMgr '''00000000-0000-7000-8000-0000000021a4'''
\set mgr '''00000000-0000-7000-8000-0000000021e4'''
\set lapHq '''00000000-0000-7000-8000-0000000021c1'''
\set lapCbe '''00000000-0000-7000-8000-0000000021c2'''
\set lapAll '''00000000-0000-7000-8000-0000000021c3'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'ab-all@tenant-a.example', 'All IT', 'active'),
  (:uHq, :A, 'ab-hq@tenant-a.example', 'HQ IT', 'active'),
  (:uCbe, :A, 'ab-cbe@tenant-a.example', 'CBE IT', 'active'),
  (:uMgr, :A, 'ab-mgr@tenant-a.example', 'Meera Manager', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:mgr, :A, :uMgr, 'ATS-002104', 'Meera', 'M', 'ab-mgr@tenant-a.example', '2025-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :asha, '2026-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :mgr),
  (:A, :mgr, '2025-01-01', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000021d1', :A, 'ab_it_test', 'IT test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000021d1', 'assets.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000021f1', :A, :uAll, '00000000-0000-7000-8000-0000000021d1', true, :uAll),
  ('00000000-0000-7000-8000-0000000021f2', :A, :uHq, '00000000-0000-7000-8000-0000000021d1', false, :uAll),
  ('00000000-0000-7000-8000-0000000021f3', :A, :uCbe, '00000000-0000-7000-8000-0000000021d1', false, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-0000000021f2', :hq), (:A, '00000000-0000-7000-8000-0000000021f3', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHq, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uCbe, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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

-- 1. Inventory by branch.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$INSERT INTO assets (id, tenant_id, tag, category, name, branch_id) VALUES (%L, %L, 'AB-HQ-1', 'laptop', 'HQ laptop', %L), (%L, %L, 'AB-CBE-1', 'laptop', 'CBE laptop', %L), (%L, %L, 'AB-ALL-1', 'laptop', 'Spare', NULL) RETURNING 'ok'$q$,
  :lapHq, :A, :hq, :lapCbe, :A, :cbe, :lapAll, :A)), 'ok', 'all-branch IT adds assets in any branch or none');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', $q$SELECT string_agg(tag, ',' ORDER BY tag) FROM assets WHERE tag LIKE 'AB-%'$q$), 'AB-HQ-1', 'HQ IT reads its branch''s assets only');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', $q$SELECT string_agg(tag, ',' ORDER BY tag) FROM assets WHERE tag LIKE 'AB-%'$q$), 'AB-CBE-1', 'and Coimbatore IT its own');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($q$INSERT INTO assets (tenant_id, tag, category, name, branch_id) VALUES (%L, 'AB-HQ-2', 'monitor', 'Monitor', %L) RETURNING 'ok'$q$, :A, :hq)), 'ok', 'HQ IT adds to its branch');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($q$INSERT INTO assets (tenant_id, tag, category, name, branch_id) VALUES (%L, 'AB-CBE-2', 'monitor', 'Monitor', %L) RETURNING 'ok'$q$, :A, :cbe)), 'error 42501', 'not to another branch');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($q$INSERT INTO assets (tenant_id, tag, category, name) VALUES (%L, 'AB-NONE-2', 'monitor', 'Monitor') RETURNING 'ok'$q$, :A)), 'error 42501', 'nor without a branch');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($q$WITH u AS (UPDATE assets SET branch_id = %L WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cbe, :lapHq)), 'error 42501', 'nor moves one out of its reach');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($q$WITH u AS (UPDATE assets SET name = 'Mine now' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :lapCbe)), '0', 'nor edits another branch''s');

-- Custody follows the asset's branch.
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($q$INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out) VALUES (%L, %L, %L, '2026-12-01', 'good') RETURNING 'ok'$q$, :A, :lapHq, :asha)), 'error 23514', 'Coimbatore IT hands over no HQ device');
-- (The custody guard runs before the policy and, under Coimbatore IT's row security, finds no such
-- device in stock: 23514. Either way it is refused; the API answers 404 before it gets here.)
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($q$INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out, due_on) VALUES (%L, %L, %L, '2026-12-01', 'good', '2026-11-30') RETURNING 'ok'$q$, :A, :lapHq, :asha)), 'error 23514', 'a device is due back after it is handed over');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($q$INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out, due_on) VALUES (%L, %L, %L, '2026-12-01', 'good', '2026-12-15') RETURNING 'ok'$q$, :A, :lapHq, :asha)), 'ok', 'HQ IT hands the HQ laptop to Asha, due back on 15 December');
UPDATE assets SET status = 'assigned' WHERE id = :lapHq;
SELECT pg_temp.assert_eq(pg_temp.as_app('3', 'SELECT count(*)::text FROM asset_custody'), '0', 'Coimbatore IT reads no HQ custody');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', 'SELECT count(*)::text FROM asset_custody'), '1', 'HQ IT reads it');

-- Requests follow the requester's branch.
INSERT INTO asset_requests (tenant_id, employee_id, kind, details) VALUES (:A, :asha, 'new_item', 'A mouse');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', 'SELECT count(*)::text FROM asset_requests'), '1', 'HQ IT reads Asha''s request');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', 'SELECT count(*)::text FROM asset_requests'), '0', 'Coimbatore IT does not');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', $q$WITH u AS (UPDATE asset_requests SET status = 'approved', resolution_note = 'x' RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor moves it');

-- 2. Asha's manager reads the device she holds now, and its custody; nothing else.
SELECT pg_temp.assert_eq(pg_temp.as_app('4', $q$SELECT string_agg(tag, ',') FROM assets WHERE tag LIKE 'AB-%'$q$), 'AB-HQ-1', 'Meera reads her report''s device');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', 'SELECT count(*)::text FROM asset_custody'), '1', 'and its handover');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', $q$WITH u AS (UPDATE asset_custody SET returned_on = '2026-12-10', condition_in = 'good' RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'but records no return');

-- 3. Due back: the run tells Asha once, on the day.
SELECT pg_temp.assert_eq(app.asset_returns_due_run('2026-12-14')::text, '0', 'not before the day');
SELECT pg_temp.assert_eq(app.asset_returns_due_run('2026-12-15')::text, '1', 'on the day');
SELECT pg_temp.assert_eq(app.asset_returns_due_run('2026-12-16')::text, '0', 'once');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM notifications n JOIN employees e ON e.user_id = n.recipient_user_id WHERE e.id = :asha AND n.notification_type = 'asset.return_due'), '1', 'Asha is told');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.notification_types WHERE notification_type IN ('asset.return_due', 'asset.transferred')), '2', 'the notices exist');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.asset_returns_due_run(date)', 'EXECUTE')::text, 'false', 'the run is the worker''s only');

SELECT 'PASS 210_asset_branches' AS result;
