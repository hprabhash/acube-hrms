-- Migration 00062 (IMP-129; E10, KL-25): first platform authenticator enrolment (r5 Part C), the
-- platform session's activity, a company read, the overview aggregates and the security posture,
-- and the platform failure audits.
--   E10: app.platform_start_totp_enrolment returns a typed outcome (ok, invalid_code, locked,
--   confirmed, no_session) and the lock's end. Check order: session, ciphertext (22023),
--   confirmed, lock, code. A wrong, empty or malformed code is counted (D22: 3, then a 15-minute
--   lock) and audited (platform.totp_enrolment_failed, reason and attempts_remaining only); a
--   locked attempt is audited and not counted. A correct code binds the enrolment to the session
--   that started it; confirmation needs that session and no lock, and clears the binding.
--   Overview: per company, counts and a day only (PLAT-004, PLAT-006): never a name or an email.
-- Red first: before 00062 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set ct1 'decode(repeat(''7a'', 20), ''hex'')'
\set ct2 'decode(repeat(''7b'', 20), ''hex'')'

SET ROLE acube_owner;
SELECT app.create_platform_admin('nila@platform.example', 'Nila Platform', :hash1) AS enrol \gset
SELECT app.create_platform_admin('ravi@platform.example', 'Ravi Platform', :hash1) AS enrol2 \gset
RESET ROLE;
SELECT id AS p1 FROM platform_users WHERE email = 'nila@platform.example' \gset
SELECT id AS p2 FROM platform_users WHERE email = 'ravi@platform.example' \gset

SET ROLE acube_platform;
SELECT session_token AS s1 FROM app.platform_sign_in(pg_temp.asrt(:'p1', 'password', '-', 'platform_sign_in', '-'), NULL, NULL) \gset
SELECT session_token AS s1b FROM app.platform_sign_in(pg_temp.asrt(:'p1', 'password', '-', 'platform_sign_in', '-'), NULL, NULL) \gset
SELECT session_id AS s1id FROM app.platform_session(:'s1') \gset

-- Check order: no session first; then the ciphertext (a server invariant, 22023, nothing written).
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(repeat('0', 64), :'enrol', :ct1)), 'no_session', 'no session');
SELECT pg_temp.assert_fails($$SELECT * FROM app.platform_start_totp_enrolment('$$ || :'s1' || $$', '$$ || :'enrol' || $$', '\x00')$$, '22023', 'short ciphertext');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_failed_attempts FROM platform_users WHERE id = :'p1'), 0, 'nothing counted before a code is checked');
SET ROLE acube_platform;

-- Wrong, empty and malformed codes are one outcome, counted and audited; the third locks.
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'s1', repeat('0', 64), :ct1)), 'invalid_code', 'wrong code');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'s1', '', :ct1)), 'invalid_code', 'empty code');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_failed_attempts || ' ' || (otp_locked_until IS NULL) FROM platform_users WHERE id = :'p1'), '2 true', 'two failures counted, no lock yet');
SELECT pg_temp.assert_eq((SELECT string_agg(details::text, ';' ORDER BY occurred_at, id) FROM platform_audit_events WHERE platform_user_id = :'p1' AND action = 'platform.totp_enrolment_failed'),
  '{"reason": "invalid_code", "attempts_remaining": 2};{"reason": "invalid_code", "attempts_remaining": 1}', 'failures audited with the reason and the attempts left only');
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'s1', upper(:'enrol'), :ct1)), 'invalid_code', 'malformed code (upper case)');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_failed_attempts || ' ' || (otp_locked_until > now()) FROM platform_users WHERE id = :'p1'), '3 true', 'the third failure locks');
SET ROLE acube_platform;
-- Locked: the code is not checked, even the right one; audited, not counted; the lock's end returned.
SELECT pg_temp.assert_eq((SELECT outcome || ' ' || (locked_until > now()) FROM app.platform_start_totp_enrolment(:'s1', :'enrol', :ct1)), 'locked true', 'locked: the right code is refused');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_failed_attempts FROM platform_users WHERE id = :'p1'), 3, 'a locked attempt is not counted');
SELECT pg_temp.assert_eq((SELECT details::text FROM platform_audit_events WHERE platform_user_id = :'p1' AND action = 'platform.totp_enrolment_failed' ORDER BY occurred_at DESC, id DESC LIMIT 1),
  '{"reason": "locked", "attempts_remaining": null}', 'a locked attempt is audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM platform_audit_events WHERE action = 'platform.totp_enrolment_failed' AND (details::text ~* 'enrol|[0-9a-f]{32}' OR target_tenant_id IS NOT NULL)), 0::bigint, 'no code in the audit, no company');
-- The lock passes: the right code starts the enrolment, resets the counter and binds the session.
UPDATE platform_users SET otp_locked_until = now() - interval '1 second' WHERE id = :'p1';
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'s1', :'enrol', :ct1)), 'ok', 'right code after the lock');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_failed_attempts || ' ' || (otp_locked_until IS NULL) || ' ' || (totp_enrolment_session_id = :'s1id') FROM platform_users WHERE id = :'p1'), '0 true true', 'counter reset, bound to the session');
SET ROLE acube_platform;
-- The pending secret is offered to the bound session only.
SELECT pg_temp.assert_eq((SELECT admin_id FROM app.platform_pending_totp(:'s1')), :'p1'::uuid, 'pending secret for the bound session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_pending_totp(:'s1b')), 0::bigint, 'no pending secret for another session');
-- Confirmation from another session is refused and writes nothing.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_confirm_totp_enrolment(:'s1b',
  pg_temp.asrt(:'p1', 'totp', '-', 'platform_totp_enrol', encode(sha256(:ct1::bytea), 'hex') || ':3000'))), 0::bigint, 'confirmation from another session');
-- Restarting from the other session replaces the secret and the binding.
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'s1b', :'enrol', :ct2)), 'ok', 'restart from another session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_pending_totp(:'s1')), 0::bigint, 'the first session lost the binding');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_confirm_totp_enrolment(:'s1',
  pg_temp.asrt(:'p1', 'totp', '-', 'platform_totp_enrol', encode(sha256(:ct2::bytea), 'hex') || ':3000'))), 0::bigint, 'the first session cannot confirm');
-- A wrong confirmation code is counted by the recorder (U-5) and audited; while locked, confirmation is refused.
SELECT app.platform_record_two_step_failure(:'s1b') FROM generate_series(1, 3);
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_locked_until > now() FROM platform_users WHERE id = :'p1'), true, 'confirmation failures lock');
SELECT pg_temp.assert_eq((SELECT count(*) FROM platform_audit_events WHERE platform_user_id = :'p1' AND action = 'platform.two_step_failed' AND details->>'phase' = 'enrolment'), 3::bigint, 'confirmation failures audited');
-- A failure that reaches the recorder while the lock holds (a concurrent request that passed the
-- earlier check) is audited, not counted, and does not extend the lock (Codex IMP-129, Medium).
UPDATE platform_users SET otp_locked_until = now() + interval '5 minutes' WHERE id = :'p1';
SELECT otp_locked_until AS lock1 FROM platform_users WHERE id = :'p1' \gset
SET ROLE acube_platform;
SELECT app.platform_record_two_step_failure(:'s1b');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_failed_attempts || ' ' || (otp_locked_until = :'lock1'::timestamptz) FROM platform_users WHERE id = :'p1'), '3 true', 'a failure while locked is not counted and keeps the lock');
SELECT pg_temp.assert_eq((SELECT details->>'locked' FROM platform_audit_events WHERE platform_user_id = :'p1' AND action = 'platform.two_step_failed' ORDER BY occurred_at DESC, id DESC LIMIT 1), 'true', 'a failure while locked is audited as locked');
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_confirm_totp_enrolment(:'s1b',
  pg_temp.asrt(:'p1', 'totp', '-', 'platform_totp_enrol', encode(sha256(:ct2::bytea), 'hex') || ':3000'))), 0::bigint, 'confirmation while locked');
RESET ROLE;
UPDATE platform_users SET otp_locked_until = now() - interval '1 second' WHERE id = :'p1';
SET ROLE acube_platform;
SELECT session_token AS s2 FROM app.platform_confirm_totp_enrolment(:'s1b',
  pg_temp.asrt(:'p1', 'totp', '-', 'platform_totp_enrol', encode(sha256(:ct2::bytea), 'hex') || ':3000')) \gset
SELECT pg_temp.assert_eq((SELECT two_step_verified FROM app.platform_session(:'s2')), true, 'confirmed from the bound session');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT totp_enrolment_session_id IS NULL AND enrolment_token_hash IS NULL AND otp_failed_attempts = 0 FROM platform_users WHERE id = :'p1'), true, 'binding and code cleared');
SET ROLE acube_platform;
-- Confirmed: start answers confirmed before the lock or the code, and counts nothing.
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'s2', repeat('0', 64), :ct1)), 'confirmed', 'already confirmed');
RESET ROLE;
UPDATE platform_users SET otp_locked_until = now() + interval '5 minutes' WHERE id = :'p1';
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'s2', repeat('0', 64), :ct1)), 'confirmed', 'confirmed is answered before the lock');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT otp_failed_attempts FROM platform_users WHERE id = :'p1'), 0, 'nothing counted for a confirmed account');
UPDATE platform_users SET otp_locked_until = NULL WHERE id = :'p1';

-- Sign-in failures are audited (platform.sign_in_failed), without the password or the email.
SELECT app.platform_record_sign_in_failure(:'p2');
SELECT pg_temp.assert_eq((SELECT count(*) FROM platform_audit_events WHERE platform_user_id = :'p2' AND action = 'platform.sign_in_failed'), 1::bigint, 'sign-in failure audited');

-- Activity: a touch extends the idle expiry once more than half the window has passed, never past the absolute end.
UPDATE platform_sessions SET idle_expires_at = now() + interval '5 minutes' WHERE id = :'s1id';
SET ROLE acube_platform;
SELECT app.platform_touch_session(:'s1');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT idle_expires_at > now() + interval '29 minutes' FROM platform_sessions WHERE id = :'s1id'), 'touch extends the idle expiry');
UPDATE platform_sessions SET absolute_expires_at = now() + interval '10 minutes', idle_expires_at = now() + interval '1 minute' WHERE id = :'s1id';
SET ROLE acube_platform;
SELECT app.platform_touch_session(:'s1');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT idle_expires_at <= absolute_expires_at FROM platform_sessions WHERE id = :'s1id'), 'never past the absolute end');

-- A company read, the overview and the posture: verified sessions only.
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_get_tenant(:'s1', :A)), 0::bigint, 'company read with an unverified session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_overview(:'s1')), 0::bigint, 'overview with an unverified session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_security_posture(:'s1')), 0::bigint, 'posture with an unverified session');
SELECT pg_temp.assert_eq((SELECT slug FROM app.platform_get_tenant(:'s2', :A)), 'tenant-a', 'company read');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_get_tenant(:'s2', '00000000-0000-7000-8000-0000000000ff')), 0::bigint, 'unknown company');
RESET ROLE;
-- Tenant A: an exited employee is not counted; an invited user is not active; sign-ins give a day.
INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date)
  VALUES (:A, 'ATS-000050', 'Former', 'Person', '2025-01-01', 'exited', '2026-01-31');
INSERT INTO users (tenant_id, email, display_name, status) VALUES (:A, 'invited@tenant-a.example', 'Invited Person', 'invited');
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :B;
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT employees || ' ' || active_users || ' ' || (last_sign_in_on IS NOT NULL) || ' ' || open_requests || ' ' || status
  FROM app.platform_overview(:'s2') WHERE id = :A), '1 1 true 0 active', 'Tenant A: counts and a day');
SELECT pg_temp.assert_eq((SELECT status || ' ' || (suspended_at IS NOT NULL) FROM app.platform_overview(:'s2') WHERE id = :B), 'suspended true', 'Tenant B suspended');
RESET ROLE;
-- No column can carry a person's name or an email.
SELECT pg_temp.assert_eq((SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE proname = 'platform_overview' AND pronamespace = 'app'::regnamespace),
  'p_token,id,name,status,created_at,suspended_at,employees,active_users,last_sign_in_on,open_requests,first_admin_pending,reissue_available_at',
  'overview columns: the company record, counts, a day and the re-issue state only');
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT admins || ' ' || admins_with_two_step || ' ' || failed_sign_ins_24h FROM app.platform_security_posture(:'s2')), '2 1 1', 'posture');
-- The audit list names the admin and the company.
SELECT pg_temp.assert_eq((SELECT admin_display_name || ' ' || action FROM app.platform_list_audit_events(:'s2', NULL, 1)), 'Ravi Platform platform.sign_in_failed', 'audit names the platform admin');
RESET ROLE;
INSERT INTO platform_audit_events (platform_user_id, action, target_tenant_id) VALUES (:'p1', 'platform.tenant_suspended', :B);
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT target_tenant_name FROM app.platform_list_audit_events(:'s2', NULL, 1)), 'Tenant B Pvt Ltd', 'audit names the company');
RESET ROLE;

-- Grants: the new functions are acube_platform's only.
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
  WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('platform_touch_session', 'platform_get_tenant', 'platform_overview', 'platform_security_posture', 'platform_pending_totp')
    AND has_function_privilege('acube_platform', p.oid, 'EXECUTE') AND NOT has_function_privilege('acube_app', p.oid, 'EXECUTE')),
  'platform_get_tenant,platform_overview,platform_pending_totp,platform_security_posture,platform_touch_session', 'new functions granted to acube_platform only');
