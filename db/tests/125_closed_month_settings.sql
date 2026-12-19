-- Migration 00103 (IMP-226, KL-121): a payroll run records the payroll settings version in force at its
-- approval (set by the database only), and app.payroll_settings_for_period gives a closed month the
-- settings recorded on the monthly run that closed it: null while the month is open; for all-branch run
-- makers only; never another company's. Red first: before 00103 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uPay '''00000000-0000-7000-8000-0000001254c1'''
\set uView '''00000000-0000-7000-8000-0000001254c2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'cm-payroll@tenant-a.example', 'Padma Payroll', 'active'),
  (:uView, :A, 'cm-view@tenant-a.example', 'Vikram Viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000001254d1', :A, 'cm_payroll_test', 'Closed month payroll test', false, false),
  ('00000000-0000-7000-8000-0000001254d2', :A, 'cm_view_test', 'Closed month viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000001254d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001254d2', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000001254e1', :A, :uPay, '00000000-0000-7000-8000-0000001254d1', true, :uPay),
  ('00000000-0000-7000-8000-0000001254e2', :A, :uView, '00000000-0000-7000-8000-0000001254d2', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set pay '''1111111111111111111111111111111111111111111111111111111111111111'''
\set view '''2222222222222222222222222222222222222222222222222222222222222222'''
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
\set regimeFor '$q$SELECT coalesce(app.payroll_settings_for_period(%L)->>''default_regime'', ''open'')$q$'

-- The company saves its settings (new regime); November's monthly run is approved under them.
INSERT INTO payroll_settings (tenant_id, pay_day, payable_days_basis, pf_enabled, esi_enabled, pt_code, default_regime)
  VALUES (:A, 30, 'calendar', true, true, 'KA', 'new');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001254a1', :A, '2026-11-01', '2026-11-30', 'approved', now(), :uPay, now(), :uView);
SELECT pg_temp.assert_eq((SELECT r.payroll_settings_version = (SELECT max(v.version) FROM policy_setting_versions v WHERE v.tenant_id = :A AND v.area = 'payroll')
  FROM payroll_runs r WHERE r.id = '00000000-0000-7000-8000-0000001254a1'), true, 'the approval records the version in force');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by) VALUES
  ('00000000-0000-7000-8000-0000001254a3', :A, '2027-01-01', '2027-01-29', 'computed', now(), :uPay);
UPDATE payroll_runs SET payroll_settings_version = 99 WHERE id = '00000000-0000-7000-8000-0000001254a3';
SELECT pg_temp.assert_eq((SELECT coalesce(payroll_settings_version::text, 'none') FROM payroll_runs WHERE id = '00000000-0000-7000-8000-0000001254a3'),
  'none', 'nothing is recorded before approval, and nobody else sets it');
SELECT pg_temp.assert_eq((SELECT has_column_privilege('acube_app', 'payroll_runs', 'payroll_settings_version', 'UPDATE')::text
  || ' ' || has_column_privilege('acube_app', 'payroll_runs', 'payroll_settings_version', 'INSERT')::text), 'false false', 'the app cannot set the recorded version');

-- The regime changes after November closed.
UPDATE payroll_settings SET default_regime = 'old' WHERE tenant_id = :A;
SELECT pg_temp.assert_eq((SELECT value->>'default_regime' FROM policy_setting_versions WHERE tenant_id = :A AND area = 'payroll' ORDER BY version DESC LIMIT 1),
  'old', 'the change is a new version');

SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:regimeFor, '2026-11-01')), 'new', 'closed November keeps the settings it closed under');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:regimeFor, '2026-11-17')), 'new', 'any day of the month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:regimeFor, '2026-10-01')), 'new', 'an earlier month without its own run is closed by November''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:regimeFor, '2026-12-01')), 'open', 'December is open: the current settings apply');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT (app.payroll_settings_for_period('2026-11-01')->'statutory_outputs'->>'eps_age_limit') IS NOT NULL$q$),
  'true', 'with the statutory output settings recorded on the same run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:regimeFor, '2026-11-01')), 'open', 'a run viewer gets nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format(:regimeFor, '2026-11-01')), 'open', 'nor another company');

-- A run approved before 00103 (no recorded version) uses the version saved by its approval.
ALTER TABLE payroll_runs DISABLE TRIGGER payroll_runs_zz_settings_version;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001254a2', :A, '2026-09-01', '2026-09-30', 'approved', now() - interval '3 days', :uPay,
   (SELECT changed_at FROM policy_setting_versions WHERE tenant_id = :A AND area = 'payroll' AND value->>'default_regime' = 'new' ORDER BY version DESC LIMIT 1), :uView);
ALTER TABLE payroll_runs ENABLE TRIGGER payroll_runs_zz_settings_version;
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:regimeFor, '2026-09-01')), 'new', 'an older run uses the version saved by its approval');
