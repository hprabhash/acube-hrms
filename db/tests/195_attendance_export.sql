-- Migration 00176 (Z-32d; owner decisions D-08, D-22b (8)): the attendance export's own permission,
-- held by HR by default, the export kind attendance_register and its audit name. Red first: before
-- 00176 none of it exists. The export itself is tested in the API (TestAttendanceExport). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.permission_codes WHERE code = 'attendance.export' AND NOT sensitive AND delegation_policy = 'admin_assignable'), 1, 'its own permission');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'attendance.export'), 'hr:use,org_admin:may_assign', 'HR by default');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'attendance.register_exported'), 1, 'audited');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%attendance_register%' FROM pg_constraint WHERE conname = 'export_jobs_kind_check'), true, 'an export kind');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%attendance_register%attendance.export%' FROM pg_proc WHERE proname = 'record_export'), true, 'its permission checked');
