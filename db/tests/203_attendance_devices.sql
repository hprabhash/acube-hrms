-- Migration 00184 (Z-33b; owner decision D-22): a vendor-neutral biometric device base, switched off
-- by default per company: a registry of devices with a secret each (only its hash kept) and a branch,
-- device user IDs mapped to employees, pushes recorded as device punches through definer functions on
-- the unbound auth pool, and offline after 15 minutes without a push. Red first. Behaviour is tested
-- in TestDevices with the simulator. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'attendance_settings' AND column_name = 'devices_enabled'), 'false', 'off by default');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_class WHERE relname IN ('attendance_devices', 'attendance_device_users') AND relrowsecurity), 2, 'tenant tables under policy');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'attendance_devices' AND column_name = 'key_hash' AND data_type = 'bytea'), 1, 'only the secret''s hash');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'attendance_devices', 'last_push_at', 'UPDATE'), false, 'only a push marks a device seen');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%device%' FROM pg_constraint WHERE conname = 'attendance_punches_source_check'), true, 'device punches');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.device_push(bytea, text, jsonb)', 'EXECUTE'), true, 'the auth pool records pushes');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.device_push(bytea, text, jsonb)', 'EXECUTE'), false, 'a session cannot push');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action IN ('attendance.device_registered', 'attendance.device_retired', 'attendance.device_user_mapped', 'attendance.device_user_unmapped')), 4, 'audited');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.database_audit_actions WHERE action = 'attendance.device_punches_received'), 1, 'a push is audited by the database');
