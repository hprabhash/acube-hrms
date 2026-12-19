-- The owner-run install of approved security parameters (G10; IMP-041). The migrations
-- ship app.security_parameters empty; db/security/install-approved-parameters.sql inserts
-- exactly the values the owner has approved, each with its date and approval reference. The
-- export limits of owner decision D-08 (2026-12-20) are added by 00112 (Z-09a), its alert levels
-- by 00117 (Z-09c). An alert level is optional: without it, that alert is off.

SELECT pg_temp.assert_eq((SELECT count(*) FROM app.security_parameters), 0::bigint, 'the migrations ship no parameter');
\i db/security/install-approved-parameters.sql
SELECT pg_temp.assert_eq(
  (SELECT string_agg(key || '=' || value || '@' || approved_on, ',' ORDER BY key) FROM app.security_parameters),
  'alert_daily_exports=3@2026-12-20,alert_denial_minutes=10@2026-12-20,alert_denials=20@2026-12-20,'
  'alert_lockout_minutes=15@2026-12-20,alert_lockouts=10@2026-12-20,alert_unknown_minutes=10@2026-12-20,'
  'alert_unknown_sign_ins=50@2026-12-20,'
  'assertion_max_seconds=60@2026-12-10,email_verification_seconds=86400@2026-12-10,'
  'export_daily_starts=10@2026-12-20,export_file_seconds=86400@2026-12-20,export_max_rows=100000@2026-12-20,'
  'first_admin_reissue_min_seconds=3600@2026-12-10,invitation_max_seconds=604800@2026-12-10,'
  'job_token_seconds=3600@2026-12-10,password_reset_seconds=3600@2026-12-10,'
  'platform_absolute_hours=12@2026-12-07,platform_idle_minutes=30@2026-12-07,'
  'platform_lockout_minutes=15@2026-12-07,platform_lockout_threshold=5@2026-12-07,'
  'platform_lockout_window_minutes=15@2026-12-07,platform_otp_lock_minutes=15@2026-12-07,'
  'platform_otp_max_attempts=3@2026-12-07,'
  'second_admin_invitation_seconds=259200@2026-12-10,second_admin_request_seconds=604800@2026-12-07,'
  'two_step_challenge_seconds=300@2026-12-10',
  'exactly the approved values are installed');
SELECT pg_temp.assert_true((SELECT bool_and(approval ~ '^Owner approval') FROM app.security_parameters), 'every value names its approval');
-- Every key a migration requires is installed (no function is left refusing for want of a value).
SELECT pg_temp.assert_eq((SELECT count(*) FROM unnest(ARRAY['alert_daily_exports','alert_denial_minutes','alert_denials',
  'alert_lockout_minutes','alert_lockouts','alert_unknown_minutes','alert_unknown_sign_ins','assertion_max_seconds','email_verification_seconds',
  'export_daily_starts','export_file_seconds','export_max_rows','job_token_seconds',
  'first_admin_reissue_min_seconds','invitation_max_seconds','platform_absolute_hours','platform_idle_minutes',
  'platform_lockout_minutes','platform_lockout_threshold','platform_lockout_window_minutes','platform_otp_lock_minutes',
  'platform_otp_max_attempts','second_admin_invitation_seconds','second_admin_request_seconds','two_step_challenge_seconds']) k
  WHERE NOT EXISTS (SELECT 1 FROM app.security_parameters p WHERE p.key = k)), 0::bigint, 'every required key is installed');
-- Running it again changes nothing.
\i db/security/install-approved-parameters.sql
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.security_parameters), 26::bigint, 'the install is idempotent');
-- A different stored value is never overwritten: the install refuses.
UPDATE app.security_parameters SET value = 120 WHERE key = 'assertion_max_seconds';
\set ON_ERROR_STOP 0
\i db/security/install-approved-parameters.sql
\set ON_ERROR_STOP 1
SELECT pg_temp.assert_eq(:'LAST_ERROR_SQLSTATE'::text, 'P0001', 'a different stored value makes the install refuse');
SELECT pg_temp.assert_true(:'LAST_ERROR_MESSAGE' LIKE '%assertion_max_seconds%' AND :'LAST_ERROR_MESSAGE' NOT LIKE '%120%', 'the refusal names the key, not the stored value');
SELECT pg_temp.assert_eq((SELECT value FROM app.security_parameters WHERE key = 'assertion_max_seconds'), 120, 'the stored value is untouched');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.security_parameters), 26::bigint, 'a refused install adds nothing');
