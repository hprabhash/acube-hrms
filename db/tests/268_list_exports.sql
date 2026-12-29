-- Migration 00258 (owner decisions D-75, D-08): seven list exports, each with its own permission held
-- by no role by default (an organisation administrator may assign it), its export kind, its audit
-- name and its check in app.record_export; the payroll kinds need an all-branch grant. Red first:
-- before 00258 none of it exists. The exports themselves are tested in the API. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(code || ':' || sensitive || ':' || delegation_policy, ',' ORDER BY code) FROM app.permission_codes
  WHERE code IN ('employees.export', 'attendance.own_export', 'projects.own_export', 'payroll.declarations.export', 'payroll.reimbursements.export', 'payroll.loans.export', 'assets.requests.export')),
  'assets.requests.export:false:admin_assignable,attendance.own_export:false:admin_assignable,employees.export:false:admin_assignable,payroll.declarations.export:true:admin_assignable,payroll.loans.export:true:admin_assignable,payroll.reimbursements.export:true:admin_assignable,projects.own_export:false:admin_assignable',
  'seven permissions, the payroll ones sensitive');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT role_key || ':' || grant_kind, ',') FROM app.default_role_permissions
  WHERE permission_code IN ('employees.export', 'attendance.own_export', 'projects.own_export', 'payroll.declarations.export', 'payroll.reimbursements.export', 'payroll.loans.export', 'assets.requests.export')),
  'org_admin:may_assign', 'no role uses them by default; the organisation administrator may assign them');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM public.role_permissions rp JOIN public.roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id
  WHERE rp.permission_code IN ('employees.export', 'attendance.own_export', 'projects.own_export', 'payroll.declarations.export', 'payroll.reimbursements.export', 'payroll.loans.export', 'assets.requests.export')
    AND (rp.grant_kind <> 'may_assign' OR r.key <> 'org_admin')), 0, 'and no existing role was given one to use');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action IN ('employees.directory_exported', 'attendance.own_exported',
  'projects.own_hours_exported', 'payroll.declarations_exported', 'payroll.reimbursements_exported', 'payroll.loans_exported', 'assets.requests_exported')), 7, 'audited');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) ~ 'employee_directory.*own_attendance.*own_project_hours.*tax_declarations.*payroll_reimbursements.*loan_schedule.*asset_requests'
  FROM pg_constraint WHERE conname = 'export_jobs_kind_check'), true, 'seven export kinds');
SELECT pg_temp.assert_eq((SELECT prosrc ~ $re$'employee_directory' THEN app\.current_user_has_permission\('employees\.export'\)$re$
    AND prosrc ~ $re$'own_attendance' THEN app\.current_user_has_permission\('attendance\.own_export'\)$re$
    AND prosrc ~ $re$'own_project_hours' THEN app\.current_user_has_permission\('projects\.own_export'\)$re$
    AND prosrc ~ $re$'tax_declarations' THEN app\.bound_user_all_scope\('payroll\.declarations\.export'\)$re$
    AND prosrc ~ $re$'payroll_reimbursements' THEN app\.bound_user_all_scope\('payroll\.reimbursements\.export'\)$re$
    AND prosrc ~ $re$'loan_schedule' THEN app\.bound_user_all_scope\('payroll\.loans\.export'\)$re$
    AND prosrc ~ $re$'asset_requests' THEN app\.current_user_has_permission\('assets\.requests\.export'\)$re$
  FROM pg_proc WHERE proname = 'record_export'), true, 'each kind checks its own permission; the payroll kinds for the whole company');
