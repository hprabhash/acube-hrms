-- Migration 00183 (Z-33a; owner decision D-22): an optional geofence per branch, off by default,
-- under the attendance policy area's lock and versions; a punch keeps only inside or outside and
-- the distance in metres, never coordinates. Red first. Behaviour through the API is tested in
-- TestGeofence. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_class WHERE relname = 'branch_geofences' AND relrowsecurity), 1, 'a tenant table under policy');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'branch_geofences' AND column_name = 'enabled'), 'false', 'off by default');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'branch_geofences' AND column_name = 'radius_metres'), '200', 'a 200 m radius by default');
SELECT pg_temp.assert_eq((SELECT 'branch_geofences' = ANY (lock_tables) FROM app.policy_setting_areas WHERE key = 'attendance'), true, 'locked and versioned with attendance rules');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'branch_geofences'::regclass
  AND tgname IN ('a_policy_setting_lock', 'zz_policy_setting_version', 'branch_geofences_no_delete', 'branch_geofences_stamp')), 4, 'lock, version, never deleted, stamped');
-- A punch has no coordinate columns: only inside or outside and the distance.
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'attendance_punches'
  AND column_name IN ('location', 'distance_metres')), 2, 'a punch keeps inside or outside and the distance');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'attendance_punches'
  AND (column_name LIKE '%lat%' OR column_name LIKE '%lon%')), 0, 'never coordinates');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'attendance_punches', 'location', 'INSERT'), true, 'the API records the location');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.my_geofence()', 'EXECUTE'), true, 'the caller reads their own branch geofence');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'attendance.geofence_set'), 1, 'audited');
