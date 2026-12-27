-- Migration 00284 (UX-D-027; owner decision D-79): the payslip template. Red first: before 00284 there
-- is no template. Every company has one with the design's defaults, versioned and lockable as the
-- payslip_template area; an employee's session reads it through app.payslip_template() only; payroll
-- settings managers change it. Who may act through the API is tested in Go (TestPayslipTemplate).
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(to_regclass('public.payslip_settings') IS NOT NULL, true, 'the table');
SELECT pg_temp.assert_eq((SELECT count(*) FROM tenants) = (SELECT count(*) FROM payslip_settings), true, 'every company has one');
SELECT pg_temp.assert_eq((SELECT show_pan AND show_bank AND show_uan AND show_days AND show_ytd AND NOT show_leave AND NOT show_projected_tax AND NOT show_signatory
  FROM payslip_settings ORDER BY tenant_id LIMIT 1), true, 'the design''s defaults: what the PDF printed before');
SELECT pg_temp.assert_eq((SELECT owner_permission || ' ' || store_table FROM app.policy_setting_areas WHERE key = 'payslip_template'),
  'payroll.settings.manage payslip_settings', 'a policy settings area');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE area = 'payslip_template') = (SELECT count(*) FROM tenants), true, 'version 1 for each company');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'payslip_settings', 'DELETE'), false, 'never removed');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'payslip_settings', 'show_leave', 'UPDATE'), true, 'the switches change');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'payslip_settings', 'tenant_id', 'UPDATE'), false, 'nothing else');
SELECT pg_temp.assert_eq((SELECT with_check ~ 'payroll.settings.manage' AND with_check !~ 'salary' FROM pg_policies WHERE policyname = 'payslip_settings_update'),
  true, 'payroll settings managers change it');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payslip_template()', 'EXECUTE'), true, 'the payslip reads it');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'payroll_run_lines', 'projected_tax', 'INSERT'), true, 'the run records the projected tax');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'payroll.payslip_template_updated'), 1::bigint, 'audited');

-- A change is versioned; a new company gets its row.
UPDATE payslip_settings SET show_leave = true WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
SELECT pg_temp.assert_eq((SELECT (value->>'show_leave')::boolean FROM policy_setting_versions WHERE area = 'payslip_template'
  AND tenant_id = '00000000-0000-7000-8000-00000000000a' ORDER BY version DESC LIMIT 1), true, 'versioned');
SELECT pg_temp.assert_fails($$DELETE FROM payslip_settings$$, 'P0001', 'never removed');
