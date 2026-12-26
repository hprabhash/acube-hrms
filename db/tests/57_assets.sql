-- S13 migration 00027 (IMP-069): asset access. Only assets.manage holders (all branches) keep
-- the inventory, hand devices over and record returns; a device in stock goes to one holder at
-- a time; only the holder acknowledges, once, at the database's time; assets.view holders read
-- everything; an employee reads the devices they hold, asks for something and cancels it while
-- submitted; request stages move forward only. Red first: before 00027 none of these tables
-- or rules exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uIt '''00000000-0000-7000-8000-000000000f01'''
\set uView '''00000000-0000-7000-8000-000000000f02'''
\set uOther '''00000000-0000-7000-8000-000000000f03'''
\set role '''00000000-0000-7000-8000-000000000f10'''
\set roleV '''00000000-0000-7000-8000-000000000f11'''
\set lap '''00000000-0000-7000-8000-000000000f20'''
\set mon '''00000000-0000-7000-8000-000000000f21'''
\set cus '''00000000-0000-7000-8000-000000000f30'''
\set req '''00000000-0000-7000-8000-000000000f40'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uIt, :A, 'as-it@tenant-a.example', 'IT', 'active'),
  (:uView, :A, 'as-view@tenant-a.example', 'Viewer', 'active'),
  (:uOther, :A, 'as-other@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:role, :A, 'asset_test', 'Asset test', false, false), (:roleV, :A, 'asset_view_test', 'Asset view test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :role, 'assets.manage', 'use'), (:A, :roleV, 'assets.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000f12', :A, :uIt, :role, true, :uIt),
  ('00000000-0000-7000-8000-000000000f13', :A, :uView, :roleV, true, :uIt);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uIt, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.do_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE || ' ' || SQLERRM;
END
$$;

-- Inventory: only IT adds and edits; viewers and others do not.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$INSERT INTO assets (id, tenant_id, tag, category, name, serial_number, purchase_date, purchase_value, warranty_end) VALUES (%L, %L, 'LAP-0001', 'laptop', 'ThinkPad T14', 'PF3XK2', '2025-04-01', 98000, '2028-03-31') RETURNING status$q$, :lap, :A)), 'in_stock', 'IT adds a laptop, in stock');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$INSERT INTO assets (id, tenant_id, tag, category, name) VALUES (%L, %L, 'MON-0001', 'monitor', 'Dell 24') RETURNING 'ok'$q$, :mon, :A)), 'ok', 'and a monitor');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($q$INSERT INTO assets (tenant_id, tag, category, name) VALUES (%L, 'LAP-0002', 'laptop', 'X') RETURNING 'ok'$q$, :A)), 'error 42501', 'a viewer adds nothing');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$INSERT INTO assets (tenant_id, tag, category, name) VALUES (%L, 'lap 2', 'laptop', 'X') RETURNING 'ok'$q$, :A)), 'error 23514', 'a tag is capitals, digits and hyphens');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$INSERT INTO assets (tenant_id, tag, category, name) VALUES (%L, 'LAP-0001', 'laptop', 'X') RETURNING 'ok'$q$, :A)), 'error 23505', 'a tag is unique');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), 'SELECT count(*)::text FROM assets'), '2', 'a viewer reads the inventory');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM assets'), '0', 'others read none of it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM assets'), '0', 'nor does Asha, holding nothing');

-- Custody: IT hands the laptop to Asha; one holder at a time; only from stock.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($q$INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out) VALUES (%L, %L, %L, '2026-12-01', 'new') RETURNING 'ok'$q$, :A, :lap, :asha)), 'error 42501', 'a viewer hands nothing over');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$INSERT INTO asset_custody (id, tenant_id, asset_id, employee_id, assigned_on, condition_out) VALUES (%L, %L, %L, %L, '2026-12-01', 'new') RETURNING 'ok'$q$, :cus, :A, :lap, :asha)), 'ok', 'IT hands the laptop to Asha');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$WITH u AS (UPDATE assets SET status = 'assigned' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :lap)), '1', 'and marks it assigned');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out) VALUES (%L, %L, %L, '2026-12-02', 'good') RETURNING 'ok'$q$, :A, :lap, :asha)), 'error 23514', 'a device not in stock is not handed over');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT string_agg(tag, '','') FROM assets'), 'LAP-0001', 'Asha reads the device she holds');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM asset_custody'), '0', 'others read no custody');

-- Acknowledgement: only the holder, once, at the database's time; the holder changes nothing else.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_custody SET acknowledged_at = now() WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cus)), 'error 42501', 'IT cannot acknowledge for her');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$WITH u AS (UPDATE asset_custody SET returned_on = '2026-12-05', condition_in = 'good' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cus)), 'error 42501', 'Asha cannot record a return');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$UPDATE asset_custody SET acknowledged_at = '2020-01-01' WHERE id = %L RETURNING (acknowledged_at > '2026-01-01')::text$q$, :cus)), 'true', 'Asha acknowledges; the time is the database''s');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$WITH u AS (UPDATE asset_custody SET acknowledged_at = now() + interval '1 day' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cus)), 'error 23514', 'an acknowledgement never moves');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_custody SET employee_id = '00000000-0000-7000-8000-0000000000a5', assigned_on = '2026-11-01' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cus)), 'error 42501', 'the handover never changes');

-- Requests: Asha asks; IT moves stages forward; she cancels only while submitted.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO asset_requests (tenant_id, employee_id, kind, details) VALUES (%L, %L, 'repair', 'Keyboard') RETURNING 'ok'$q$, :A, :asha)), 'error 23514', 'a repair names the device');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO asset_requests (tenant_id, employee_id, kind, asset_id, details) VALUES (%L, %L, 'repair', %L, 'Not mine') RETURNING 'ok'$q$, :A, :asha, :mon)), 'error 42501', 'only for a device she holds (CL-S13-1 #2)');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO asset_requests (id, tenant_id, employee_id, kind, asset_id, details, urgency) VALUES (%L, %L, %L, 'repair', %L, 'Keys stick', 'high') RETURNING status$q$, :req, :A, :asha, :lap)), 'submitted', 'Asha asks for a repair');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO asset_requests (tenant_id, employee_id, kind, details) VALUES (%L, %L, 'new_item', 'Mouse') RETURNING 'ok'$q$, :A, :asha)), 'error 42501', 'nobody asks for someone else');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'approved' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), 'error 42501', 'Asha does not approve her own');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'approved' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), '0', 'a viewer moves nothing');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'rejected' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), 'error 23514', 'a rejection gives a reason');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'ready' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), 'error 23514', 'stages are not skipped');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'approved', resolution_note = 'Booked with vendor' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), '1', 'IT approves it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'cancelled' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), 'error 23514', 'Asha cannot cancel it once approved');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_requests SET details = 'changed' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), 'error 42501', 'what was asked never changes');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'with_vendor', resolution_note = 'With Lenovo' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), '1', 'it goes to the vendor');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'ready', resolution_note = 'Collect at IT desk' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), '1', 'it is ready');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_requests SET status = 'closed', resolution_note = 'Collected' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :req)), '1', 'and closed');
SELECT pg_temp.assert_fails(format('UPDATE asset_requests SET status = ''approved'' WHERE id = %L', :req), '23514', 'a closed request stays closed');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO asset_requests (tenant_id, employee_id, kind, details) VALUES (%L, %L, 'new_item', 'A mouse') RETURNING status$q$, :A, :asha)), 'submitted', 'Asha asks for a mouse');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), $q$UPDATE asset_requests SET status = 'cancelled' WHERE kind = 'new_item' RETURNING status$q$), 'cancelled', 'Asha cancels a submitted request');

-- Return: IT records it once; then the laptop can go to someone else.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_custody SET returned_on = '2026-12-10', condition_in = 'good' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cus)), '1', 'IT records the return');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_custody SET condition_in = 'damaged' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cus)), 'error 23514', 'a return is recorded once');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$WITH u AS (UPDATE asset_custody SET returned_on = '2026-11-01', condition_in = 'good' WHERE id <> %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cus)), '0', 'nothing else to return');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM assets'), '1', 'Asha still reads the device she held');

-- Permissions.
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code, grant_kind) FROM app.default_role_permissions WHERE permission_code LIKE 'assets.%'),
  -- 00258 (D-75, D-08): the organisation administrator may assign the list export codes; no role uses them by default.
  'hr:assets.view:use,it_admin:assets.manage:use,it_admin:assets.view:use,org_admin:assets.manage:may_assign,org_admin:assets.requests.export:may_assign,org_admin:assets.view:may_assign', 'the matrix''s asset roles');

-- An unbound owner connection (no user) records history, such as a past acknowledgement.
INSERT INTO asset_custody (id, tenant_id, asset_id, employee_id, assigned_on, condition_out) VALUES ('00000000-0000-7000-8000-000000000f31', :A, :mon, :asha, '2026-11-02', 'good');
UPDATE asset_custody SET acknowledged_at = '2026-11-02 10:00+05:30' WHERE id = '00000000-0000-7000-8000-000000000f31';
SELECT pg_temp.assert_eq((SELECT acknowledged_at = '2026-11-02 10:00+05:30' FROM asset_custody WHERE id = '00000000-0000-7000-8000-000000000f31')::text, 'true', 'the owner records a past acknowledgement');
SELECT pg_temp.assert_fails('UPDATE asset_custody SET acknowledged_at = now() WHERE id = ''00000000-0000-7000-8000-000000000f31''', '23514', 'and it still never moves');

SELECT 'PASS 57_assets' AS result;
