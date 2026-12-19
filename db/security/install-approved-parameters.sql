-- Installs the security parameters the owner has approved (G10; docs/security/TENANT_CONTEXT_DESIGN.md
-- section 10; decision IMP-041). The migrations ship app.security_parameters empty. Run this as
-- acube_owner after migrating, in each environment:
--
--   psql "<owner connection>" -v ON_ERROR_STOP=1 -f db/security/install-approved-parameters.sql
--
-- It inserts only approved values, each with its approval date and reference. It is idempotent.
-- It never overwrites a stored value: if a key holds a different value, it refuses and changes
-- nothing, so a changed approval is applied deliberately, by a reviewed change to this file and an
-- explicit update. Since 2026-12-10 every lifetime a migration requires is approved and installed.

DO $$
DECLARE
  r record;
  stored integer;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- A1: D21 second-admin request fulfilment lifetime (PROMPT06_DECISION_STATUS section 1).
      ('second_admin_request_seconds',     604800, date '2026-12-07', 'Owner approval A1 (D21), 2026-12-07'),
      -- A3: D22 platform admin sign-in and session values.
      ('platform_lockout_threshold',            5, date '2026-12-07', 'Owner approval A3 (D22), 2026-12-07'),
      ('platform_lockout_window_minutes',      15, date '2026-12-07', 'Owner approval A3 (D22), 2026-12-07'),
      ('platform_lockout_minutes',             15, date '2026-12-07', 'Owner approval A3 (D22), 2026-12-07'),
      ('platform_otp_max_attempts',             3, date '2026-12-07', 'Owner approval A3 (D22), 2026-12-07'),
      ('platform_otp_lock_minutes',            15, date '2026-12-07', 'Owner approval A3 (D22), 2026-12-07'),
      ('platform_idle_minutes',                30, date '2026-12-07', 'Owner approval A3 (D22), 2026-12-07'),
      ('platform_absolute_hours',              12, date '2026-12-07', 'Owner approval A3 (D22), 2026-12-07'),
      -- A6, A7: recommended defaults approved by the owner on 2026-12-10 (IMP-041).
      ('assertion_max_seconds',                60, date '2026-12-10', 'Owner approval A6 (D21 P2, assertion lifetime), 2026-12-10'),
      ('second_admin_invitation_seconds',  259200, date '2026-12-10', 'Owner approval A7 (P1, second admin invitation), 2026-12-10'),
      -- A10 to A15: owner answers of 2026-12-10, given one by one with recommendations (IMP-045).
      ('two_step_challenge_seconds',          300, date '2026-12-10', 'Owner approval A10 (D21), 2026-12-10'),
      ('password_reset_seconds',             3600, date '2026-12-10', 'Owner approval A11 (D21), 2026-12-10'),
      ('invitation_max_seconds',           604800, date '2026-12-10', 'Owner approval A12 (D21), 2026-12-10'),
      ('email_verification_seconds',        86400, date '2026-12-10', 'Owner approval A13 (D21), 2026-12-10'),
      ('first_admin_reissue_min_seconds',    3600, date '2026-12-10', 'Owner approval A14 (D21), 2026-12-10'),
      ('job_token_seconds',                  3600, date '2026-12-10', 'Owner approval A15 (P09 job tokens), 2026-12-10'),
      -- D-08: export limits (owner decision of 2026-12-20, BUSINESS_RULE_DECISIONS; Z-09a).
      ('export_max_rows',                  100000, date '2026-12-20', 'Owner approval D-08 (export limits), 2026-12-20'),
      ('export_daily_starts',                  10, date '2026-12-20', 'Owner approval D-08 (export limits), 2026-12-20'),
      ('export_file_seconds',               86400, date '2026-12-20', 'Owner approval D-08 (export limits), 2026-12-20'),
      -- D-08: security alert levels (owner decision of 2026-12-20; Z-09c, migration 00117).
      ('alert_lockouts',                       10, date '2026-12-20', 'Owner approval D-08 (security alerts), 2026-12-20'),
      ('alert_lockout_minutes',                15, date '2026-12-20', 'Owner approval D-08 (security alerts), 2026-12-20'),
      ('alert_denials',                        20, date '2026-12-20', 'Owner approval D-08 (security alerts), 2026-12-20'),
      ('alert_denial_minutes',                 10, date '2026-12-20', 'Owner approval D-08 (security alerts), 2026-12-20'),
      ('alert_unknown_sign_ins',               50, date '2026-12-20', 'Owner approval D-08 (security alerts), 2026-12-20'),
      ('alert_unknown_minutes',                10, date '2026-12-20', 'Owner approval D-08 (security alerts), 2026-12-20'),
      ('alert_daily_exports',                   3, date '2026-12-20', 'Owner approval D-08 (security alerts), 2026-12-20')
    ) AS v(key, value, approved_on, approval)
  LOOP
    SELECT p.value INTO stored FROM app.security_parameters p WHERE p.key = r.key;
    IF NOT FOUND THEN
      INSERT INTO app.security_parameters (key, value, approved_on, approval)
        VALUES (r.key, r.value, r.approved_on, r.approval);
    ELSIF stored <> r.value THEN
      RAISE EXCEPTION 'security parameter % holds a different value from its approval; nothing installed', r.key;
    END IF;
  END LOOP;
END
$$;
