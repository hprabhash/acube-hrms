-- Migration 00187 (Z-34c; owner decisions D-23 (5), D-08): the timesheet hours export's own permission,
-- held by HR and the Project manager role by default, the export kind timesheet_hours and its audit
-- name. Red first. The export itself is tested in the API (TestTimesheetExport). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.permission_codes WHERE code = 'timesheets.export' AND NOT sensitive AND delegation_policy = 'admin_assignable'), 1, 'its own permission');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'timesheets.export'),
  'hr:use,org_admin:may_assign,project_manager:use', 'HR and project managers by default');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'timesheet.hours_exported'), 1, 'audited');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%timesheet_hours%' FROM pg_constraint WHERE conname = 'export_jobs_kind_check'), true, 'an export kind');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%timesheet_hours%timesheets.export%' FROM pg_proc WHERE proname = 'record_export'), true, 'its permission checked');
