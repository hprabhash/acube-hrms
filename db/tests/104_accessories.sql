-- Migration 00080 (IMP-168; owner decision 2026-12-16 item 16; BR-AST-001; AST-007, AST-005):
-- accessories as countable stock. asset_settings and accessory_categories (area assets: the low-stock
-- mark and the editable categories, seeded Mouse, Headset, Charger) are versioned and lockable; IT
-- (all-branch assets.manage) keeps accessory_items and issues them to people; issuing takes stock and
-- never below zero; a return closes the assignment once, puts usable ones back, and loss or damage
-- needs a note and touches nothing else (no deduction). Employees read what they hold; companies see
-- only their own. Red first: before 00080 none of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uIT '''00000000-0000-7000-8000-0000000018a1'''
\set uView '''00000000-0000-7000-8000-0000000018a2'''
\set uAdm '''00000000-0000-7000-8000-0000000018a3'''
\set eIT '''00000000-0000-7000-8000-0000000018e1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uIT, :A, 'acc-it@tenant-a.example', 'Ivan IT', 'active'),
  (:uView, :A, 'acc-view@tenant-a.example', 'Hema Viewer', 'active'),
  (:uAdm, :A, 'acc-admin@tenant-a.example', 'Arun Admin', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:eIT, :A, :uIT, 'ATS-000951', 'Ivan', 'IT', 'acc-it@tenant-a.example', '2025-06-02', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000018d1', :A, 'acc_it_test', 'Accessories IT test', false, false),
  ('00000000-0000-7000-8000-0000000018d2', :A, 'acc_view_test', 'Accessories viewer test', false, false),
  ('00000000-0000-7000-8000-0000000018d3', :A, 'acc_admin_test', 'Accessories admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000018d1', 'assets.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000018d1', 'assets.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000018d2', 'assets.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000018d3', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000018f1', :A, :uIT, '00000000-0000-7000-8000-0000000018d1', true, :uAdm),
  ('00000000-0000-7000-8000-0000000018f2', :A, :uView, '00000000-0000-7000-8000-0000000018d2', true, :uAdm),
  ('00000000-0000-7000-8000-0000000018f3', :A, :uAdm, '00000000-0000-7000-8000-0000000018d3', true, :uAdm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uIT, sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set it '''cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'''
\set view '''dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd'''
\set adm '''eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.latest() RETURNS text LANGUAGE sql AS $$
  SELECT max(version)::text FROM policy_setting_versions WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND area = 'assets'
$$;
CREATE FUNCTION pg_temp.cat(p_name text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM accessory_categories WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND name = p_name
$$;
CREATE FUNCTION pg_temp.stock() RETURNS text LANGUAGE sql AS $$
  SELECT in_stock::text FROM accessory_items WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND name = 'Logitech M185'
$$;
-- An issue by a session (item, employee, quantity): the assignment's quantity, or the error.
CREATE FUNCTION pg_temp.item() RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM accessory_items WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND name = 'Logitech M185'
$$;
\set issue '$q$INSERT INTO accessory_assignments (tenant_id, item_id, employee_id, quantity, issued_on) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %s, ''2026-12-10'') RETURNING quantity::text$q$'
-- A return by a session of Asha's open assignment of a quantity: how it closed, or the error.
\set ret '$q$UPDATE accessory_assignments SET returned_on = ''2026-12-12'', outcome = %L, note = %L WHERE employee_id = ''00000000-0000-7000-8000-0000000000a5'' AND quantity = %s AND returned_on IS NULL RETURNING outcome$q$'

-- 1. The owner's answer (item 16), per company: the categories, the low-stock mark, the assets area
--    with a baseline version from the start.
SELECT pg_temp.assert_eq((SELECT string_agg(name, ',' ORDER BY id) FROM accessory_categories WHERE tenant_id = :A), 'Mouse,Headset,Charger',
  'the owner''s examples, in their order');
SELECT pg_temp.assert_eq((SELECT string_agg(name, ',' ORDER BY id) FROM accessory_categories WHERE tenant_id = :B), 'Mouse,Headset,Charger', 'Tenant B has its own');
SELECT pg_temp.assert_eq((SELECT low_stock_level FROM asset_settings WHERE tenant_id = :A), 2::smallint, 'low stock at 2 or fewer');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, array_to_string(lock_tables, ','), screen_path) FROM app.policy_setting_areas WHERE key = 'assets'),
  'assets.manage none false asset_settings,accessory_categories /assets/accessories/settings', 'the assets area: IT owns it, from today, the lock covers the categories');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'assets' AND version = 1 AND effective_from IS NULL
                            AND jsonb_array_length(value->'accessory_categories') = 3 AND value->>'low_stock_level' = '2' AND source LIKE '%item 16%'),
  1::bigint, 'a baseline version with the categories and its source');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'accessory.%'),
  'accessory.created,accessory.issued,accessory.returned,accessory.settings_updated,accessory.updated', 'each change is audited by the API');

-- 2. Reading: every bound user reads the category names; the settings row is for asset viewers.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM accessory_categories$q$), '3', 'an employee reads the category names');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM asset_settings$q$), '0', 'but not the settings');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM asset_settings$q$), '1', 'an asset viewer reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format($q$SELECT count(*)::text FROM accessory_categories WHERE tenant_id = %L$q$, :A)), '0', 'another company reads none of them');

-- 3. The settings: IT changes them (a version each); nobody else does.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$WITH u AS (UPDATE asset_settings SET low_stock_level = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'an employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$WITH u AS (UPDATE asset_settings SET low_stock_level = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor a viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$WITH u AS (UPDATE asset_settings SET low_stock_level = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor an org admin (they lock)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$WITH u AS (UPDATE asset_settings SET low_stock_level = 1001 RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'at most 1000');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$WITH u AS (UPDATE asset_settings SET low_stock_level = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'IT changes the mark');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', version, (effective_from = app.company_today(:A))::text, value->>'low_stock_level', (changed_by::text = :uIT)::text)
                            FROM policy_setting_versions WHERE tenant_id = :A AND area = 'assets' ORDER BY version DESC LIMIT 1), '2 true 5 true', 'version 2, from today, by IT');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_categories (tenant_id, name) VALUES (%L, 'Keyboard') RETURNING name$q$, :A)), 'Keyboard', 'IT adds a category');
SELECT pg_temp.assert_eq((SELECT pg_temp.latest()), '3', 'a version of its own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_categories (tenant_id, name) VALUES (%L, 'mouse') RETURNING name$q$, :A)), 'error 23505', 'names are unique, whatever the case');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_categories (tenant_id, name) VALUES (%L, ' Pad') RETURNING name$q$, :A)), 'error 23514', 'a trimmed name');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$INSERT INTO accessory_categories (tenant_id, name) VALUES (%L, 'Webcam') RETURNING name$q$, :A)), 'error 42501', 'a viewer adds none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$DELETE FROM accessory_categories WHERE name = 'Keyboard' RETURNING name$q$), 'error 42501', 'a category is never deleted, only hidden');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$UPDATE accessory_categories SET active = false WHERE name = 'Keyboard' RETURNING name$q$), 'Keyboard', 'IT hides it');

-- 4. Items: IT keeps them, in a shown category, with a count never below zero.
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_items (tenant_id, category_id, name, in_stock) VALUES (%L, %L, 'Logitech M185', 3) RETURNING in_stock::text$q$, :A, pg_temp.cat('Mouse'))),
  '3', 'IT adds three mice');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_items (tenant_id, category_id, name, in_stock) VALUES (%L, %L, 'Logitech K120', 2) RETURNING name$q$, :A, pg_temp.cat('Keyboard'))),
  'error 23514', 'never into a hidden category');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_items (tenant_id, category_id, name, in_stock) VALUES (%L, %L, 'Boat Rockerz 450', -1) RETURNING name$q$, :A, pg_temp.cat('Headset'))),
  'error 23514', 'never a negative count');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$INSERT INTO accessory_items (tenant_id, category_id, name, in_stock) VALUES (%L, %L, 'Boat Rockerz 450', 4) RETURNING name$q$, :A, pg_temp.cat('Headset'))),
  'error 42501', 'a viewer adds none');
SELECT pg_temp.assert_eq((pg_temp.as_app(:it, format($q$INSERT INTO accessory_items (tenant_id, category_id, name, in_stock) VALUES (%L, %L, 'Boat Rockerz 450', 4) RETURNING name$q$, :B,
                           (SELECT id FROM accessory_categories WHERE tenant_id = :B AND name = 'Headset'))) LIKE 'error %')::text, 'true', 'nor IT into another company');
SELECT pg_temp.assert_eq((SELECT count(*) FROM accessory_items WHERE tenant_id = :B), 0::bigint, 'which has none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM accessory_items$q$), '1', 'a viewer reads the items');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM accessory_items$q$), '0', 'an employee reads none she does not hold');

-- 5. Issuing takes stock, never below zero, never to oneself; the database records who issued.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:issue, pg_temp.item(), :asha, 1)), 'error 42501', 'an employee issues nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:issue, pg_temp.item(), :asha, 1)), 'error 42501', 'nor a viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:issue, pg_temp.item(), :eIT, 1)), 'error 42501', 'IT never issues to themselves');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:issue, pg_temp.item(), :asha, 2)), '2', 'IT issues two to Asha');
SELECT pg_temp.assert_eq((SELECT pg_temp.stock()), '1', 'one left in stock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:issue, pg_temp.item(), :asha, 2)), 'error 23514', 'two more than are in stock: refused');
SELECT pg_temp.assert_eq((SELECT pg_temp.stock()), '1', 'the stock is untouched');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$UPDATE accessory_items SET in_stock = in_stock - 2 WHERE name = 'Logitech M185' RETURNING in_stock::text$q$), 'error 23514', 'and never below zero by a count either');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:issue, pg_temp.item(), :asha, 1)), '1', 'the last one, to Asha again');
SELECT pg_temp.assert_eq((SELECT pg_temp.stock()), '0', 'none left');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', quantity, (issued_by::text = :uIT)::text), ',' ORDER BY quantity) FROM accessory_assignments WHERE employee_id = :asha),
  '1 true,2 true', 'the database records who issued them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', (SELECT count(*) FROM accessory_assignments), (SELECT string_agg(name, ',') FROM accessory_items))$q$), '2 Logitech M185',
  'Asha reads what she holds');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT concat_ws(' ', (SELECT count(*) FROM accessory_assignments), (SELECT count(*) FROM accessory_items))$q$), '0 0', 'another company reads none of it');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.accessory_assignments', 'issued_by', 'INSERT')::text, 'false', 'who issued is the database''s to set');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.accessory_assignments', 'returned_by', 'UPDATE')::text, 'false', 'and who recorded a return');

-- 6. A return closes the assignment once; returned puts it back in stock; loss and damage need a note.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:ret, 'returned', NULL, 1)), 'null', 'Asha records no return');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:ret, 'returned', NULL, 1)), 'null', 'nor does a viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:ret, 'lost', NULL, 1)), 'error 23514', 'a loss needs a note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:ret, 'damaged', ' ', 1)), 'error 23514', 'so does damage, a real one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:ret, 'lost', 'Left in a cab; HR to decide', 1)), 'lost', 'IT records the loss with a note');
SELECT pg_temp.assert_eq((SELECT pg_temp.stock()), '0', 'a lost one does not come back to stock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:ret, 'returned', NULL, 2)), 'returned', 'the other two come back');
SELECT pg_temp.assert_eq((SELECT pg_temp.stock()), '2', 'back in stock');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', outcome, (returned_by::text = :uIT)::text), ',' ORDER BY outcome) FROM accessory_assignments WHERE employee_id = :asha),
  'lost true,returned true', 'the database records who recorded each return');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$UPDATE accessory_assignments SET note = 'Found it' WHERE outcome = 'lost' RETURNING note$q$), 'error 23514', 'a closed assignment never changes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$UPDATE accessory_assignments SET returned_on = NULL, outcome = NULL WHERE outcome = 'returned' RETURNING 1$q$), 'error 23514', 'nor reopens');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:issue, pg_temp.item(), :asha, 1)), '1', 'issued again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$UPDATE accessory_assignments SET quantity = 2 WHERE returned_on IS NULL RETURNING 1$q$), 'error 42501', 'the quantity is not the app''s to change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:ret, 'damaged', 'Scroll wheel broken', 1)), 'damaged', 'damage recorded with a note');
SELECT pg_temp.assert_eq((SELECT pg_temp.stock()), '1', 'a damaged one does not come back to stock');
-- No payroll effect (AST-005): the accessory tables carry only their own triggers, and nothing was
-- recorded against Asha's pay.
SELECT pg_temp.assert_eq((SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.accessory_assignments'::regclass AND NOT tgisinternal),
  'accessory_assignments_guard,accessory_assignments_no_delete,accessory_assignments_updated_at', 'only its own guard, no-delete and updated_at triggers');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_loans WHERE employee_id = :asha), 0::bigint, 'no recovery was created');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                           WHERE n.nspname = 'app' AND p.proname = 'guard_accessory_assignment' AND p.prosrc ~* '(payroll|loan|deduction|claim)'), 0::bigint,
  'the stock guard names no pay table');

-- 7. The lock: an org admin locks the area; IT's settings and category changes are refused, the
--    stock itself is not part of the lock.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('assets', 'Agreed with IT until the audit')$q$), 'locked', 'locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$WITH u AS (UPDATE asset_settings SET low_stock_level = 3 RETURNING 1) SELECT count(*)::text FROM u$q$), 'error ACB11', 'the mark is locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_categories (tenant_id, name) VALUES (%L, 'Webcam') RETURNING name$q$, :A)), 'error ACB11', 'and the categories');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:issue, pg_temp.item(), :asha, 1)), '1', 'issuing goes on');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('assets', 'Audit done')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO accessory_categories (tenant_id, name) VALUES (%L, 'Webcam') RETURNING name$q$, :A)), 'Webcam', 'changed once unlocked');

-- 8. A new company gets its own row and categories, with a baseline version.
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-0000000018c1', 'Accessory Test Co', 'accessory-test-co', 'ACT', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (SELECT low_stock_level FROM asset_settings WHERE tenant_id = '00000000-0000-7000-8000-0000000018c1'),
                                           (SELECT string_agg(name, ',' ORDER BY id) FROM accessory_categories WHERE tenant_id = '00000000-0000-7000-8000-0000000018c1'),
                                           (SELECT count(*) FROM policy_setting_versions WHERE tenant_id = '00000000-0000-7000-8000-0000000018c1' AND area = 'assets' AND effective_from IS NULL))),
  '2 Mouse,Headset,Charger 1', 'a new company starts with the defaults and a baseline');
SELECT pg_temp.assert_fails($q$DELETE FROM asset_settings WHERE tenant_id = '00000000-0000-7000-8000-0000000018c1'$q$, 'P0001', 'never deleted');
SELECT pg_temp.assert_fails($q$DELETE FROM accessory_assignments$q$, 'P0001', 'nor is the history');
