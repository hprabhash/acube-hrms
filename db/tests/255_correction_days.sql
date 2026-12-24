-- Migration 00241 (KL-119; owner decision D-22b (3); IMP-388): how far back an attendance correction
-- may go is a company setting, 60 days by default (the owner's rule), between 1 and 60, editable by
-- the app and versioned with the attendance settings like every other value there. Red first.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'attendance_settings' AND column_name = 'correction_days'),
  '60', 'the owner''s 60 days by default');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM information_schema.column_privileges WHERE table_name = 'attendance_settings' AND grantee = 'acube_app'
  AND privilege_type = 'UPDATE' AND column_name = 'correction_days'), 1, 'editable by the app');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'attendance_settings'::regclass
  AND pg_get_constraintdef(oid) LIKE '%correction_days >= 1%' AND pg_get_constraintdef(oid) LIKE '%correction_days <= 60%'), 1, 'between 1 and 60');
-- A change is a new version of the attendance area, which holds the value.
\set A '''00000000-0000-7000-8000-00000000000a'''
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM attendance_settings WHERE tenant_id = :A), 1, 'the company has its settings row');
CREATE TEMP TABLE before_v AS SELECT coalesce(max(version), 0) v FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance';
UPDATE attendance_settings SET correction_days = 30 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq((SELECT (value ->> 'correction_days')::int FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance'
  ORDER BY version DESC LIMIT 1), 30, 'the new version holds 30 days');
SELECT pg_temp.assert_eq((SELECT max(version) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance') > (SELECT v FROM before_v), true, 'a new version');
SELECT pg_temp.assert_fails($q$UPDATE attendance_settings SET correction_days = 61 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$q$, '23514', 'no more than the owner''s 60');
SELECT pg_temp.assert_fails($q$UPDATE attendance_settings SET correction_days = 0 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$q$, '23514', 'at least a day');
