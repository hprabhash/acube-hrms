-- Migration 00283 (UX-E-110; owner decision D-78 (5)): HR's recovery for an asset a leaver has not
-- returned, entered by hand with a note. Red first: before 00283 there is no such recovery. Only for an
-- asset the leaver still holds, one in force per asset, withdrawn and never changed or deleted, refused
-- once the settlement is approved; payroll's run readers read them; the settlement's inputs change with
-- them. Who may act through the API is tested in Go (TestExitAssetRecoveries). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(to_regclass('public.exit_asset_recoveries') IS NOT NULL, true, 'the table');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'exit_asset_recoveries', 'amount', 'INSERT'), true, 'HR enters the amount');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'exit_asset_recoveries', 'note', 'INSERT'), true, 'and the note');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'exit_asset_recoveries', 'amount', 'UPDATE'), false, 'never changed');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'exit_asset_recoveries', 'added_by', 'INSERT'), false, 'who added it is the database''s');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'exit_asset_recoveries', 'DELETE'), false, 'never removed');
SELECT pg_temp.assert_eq((SELECT string_agg(policyname || ' ' || permissive, ', ' ORDER BY policyname) FROM pg_policies
  WHERE tablename = 'exit_asset_recoveries' AND policyname <> 'tenant_isolation'),
  'exit_asset_recoveries_insert RESTRICTIVE, exit_asset_recoveries_select RESTRICTIVE, exit_asset_recoveries_update RESTRICTIVE', 'policies');
SELECT pg_temp.assert_eq((SELECT with_check ~ 'exits.manage' AND with_check !~ 'payroll' FROM pg_policies WHERE policyname = 'exit_asset_recoveries_insert'), true, 'HR managing the exit adds');
SELECT pg_temp.assert_eq((SELECT qual ~ 'payroll.runs.manage' FROM pg_policies WHERE policyname = 'exit_asset_recoveries_select'), true, 'payroll reads to compute');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'exit.asset_recovery%'),
  'exit.asset_recovery_added,exit.asset_recovery_withdrawn', 'audited');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.exit_assets_held(uuid)', 'EXECUTE'), true, 'those handling the exit list the assets held');
SELECT pg_temp.assert_eq(position('exit_asset_recoveries' IN pg_get_functiondef('app.payroll_input_marks(uuid)'::regprocedure)) > 0, true, 'a settlement''s inputs read them');

-- The shape, as the owner, on a synthetic exit and custody.
\set A '''00000000-0000-7000-8000-00000000000a'''
\set ex '''00000000-0000-7000-8000-000000029201'''
\set as1 '''00000000-0000-7000-8000-000000029202'''
\set cu1 '''00000000-0000-7000-8000-000000029203'''
\set cu2 '''00000000-0000-7000-8000-000000029204'''
CREATE TEMP TABLE w AS SELECT e.id AS emp, (SELECT u.id FROM users u WHERE u.tenant_id = e.tenant_id ORDER BY u.id LIMIT 1) AS usr
  FROM employees e WHERE e.tenant_id = :A ORDER BY e.id LIMIT 1;
INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd, final_lwd,
    shortfall_days, status, prior_status, created_by, updated_by, accepted_by, accepted_at, confirmed_by, confirmed_at)
  SELECT :ex, :A, w.emp, 'resignation', 'Moving city', '2026-12-01', '2027-01-31', 61, '2027-01-31', '2027-01-31',
    0, 'clearing', 'active', w.usr, w.usr, w.usr, now(), w.usr, now() FROM w;
INSERT INTO assets (id, tenant_id, tag, category, name, status) VALUES (:as1, :A, 'LAP-2920', 'laptop', 'Synthetic laptop', 'in_stock');
INSERT INTO asset_custody (id, tenant_id, asset_id, employee_id, assigned_on, condition_out) SELECT :cu2, :A, :as1, w.emp, '2025-01-05', 'good' FROM w;
UPDATE asset_custody SET returned_on = '2025-12-31', condition_in = 'good' WHERE id = :cu2;
UPDATE assets SET status = 'in_stock' WHERE id = :as1 AND status <> 'in_stock';
INSERT INTO asset_custody (id, tenant_id, asset_id, employee_id, assigned_on, condition_out) SELECT :cu1, :A, :as1, w.emp, '2026-01-05', 'good' FROM w;

INSERT INTO exit_asset_recoveries (tenant_id, exit_case_id, employee_id, custody_id, amount, note, added_by)
  SELECT :A, :ex, w.emp, :cu1, 30000, 'Laptop not returned', w.usr FROM w;
SELECT pg_temp.assert_fails($$INSERT INTO exit_asset_recoveries (tenant_id, exit_case_id, employee_id, custody_id, amount, note, added_by)
  SELECT '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000029201', w.emp, '00000000-0000-7000-8000-000000029203', 1000, 'Again', w.usr FROM w$$,
  '23505', 'one in force per asset');
SELECT pg_temp.assert_fails($$INSERT INTO exit_asset_recoveries (tenant_id, exit_case_id, employee_id, custody_id, amount, note, added_by)
  SELECT '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000029201', w.emp, '00000000-0000-7000-8000-000000029204', 1000, 'Returned one', w.usr FROM w$$,
  '23514', 'only an asset still held');
SELECT pg_temp.assert_fails($$INSERT INTO exit_asset_recoveries (tenant_id, exit_case_id, employee_id, custody_id, amount, note, added_by)
  SELECT '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000029201', w.emp, '00000000-0000-7000-8000-000000029203', 1000, 'x', w.usr FROM w$$,
  '23514', 'a note of 3 characters at least');
SELECT pg_temp.assert_fails($$UPDATE exit_asset_recoveries SET amount = 1$$, '55000', 'never changed');
UPDATE exit_asset_recoveries SET status = 'withdrawn', withdrawn_by = (SELECT usr FROM w);
SELECT pg_temp.assert_eq((SELECT asset_label FROM exit_asset_recoveries), 'Synthetic laptop (LAP-2920)', 'the asset named when added');
SELECT pg_temp.assert_eq((SELECT status || ' ' || (withdrawn_at IS NOT NULL) FROM exit_asset_recoveries), 'withdrawn true', 'withdrawn');
SELECT pg_temp.assert_fails($$UPDATE exit_asset_recoveries SET status = 'active'$$, '55000', 'once');
SELECT pg_temp.assert_fails($$DELETE FROM exit_asset_recoveries$$, 'P0001', 'never removed');
