-- Test support for signed assertions (design section 9). Included by test files
-- with \i after the fixtures. Plays the trusted signing service: the helpers are
-- SECURITY DEFINER temporary functions owned by the test superuser, so a test can
-- sign while acting as a runtime role. Synthetic keys and parameters only (G10:
-- tests insert synthetic values; production values come from the owner).

INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('assertion_max_seconds', 120, current_date, 'synthetic test value'),
  ('two_step_challenge_seconds', 300, current_date, 'synthetic test value'),
  ('platform_lockout_threshold', 5, current_date, 'D22 approved value'),
  ('platform_lockout_window_minutes', 15, current_date, 'D22 approved value'),
  ('platform_lockout_minutes', 15, current_date, 'D22 approved value'),
  ('platform_otp_max_attempts', 3, current_date, 'D22 approved value'),
  ('platform_otp_lock_minutes', 15, current_date, 'D22 approved value'),
  ('platform_idle_minutes', 30, current_date, 'D22 approved value'),
  ('platform_absolute_hours', 12, current_date, 'D22 approved value');

SET ROLE acube_owner;
SELECT app.install_assertion_key('test1', decode(repeat('11', 32), 'hex'));
RESET ROLE;

\i db/tests/_assertions_fns.sql
