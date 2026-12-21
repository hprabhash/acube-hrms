-- Migration 00154 (Z-27f; owner decision D-14 (3); KL-111, AUTH-013): former-employee access.
-- Sign-in ends on the last working day; HR (exits.manage covering the person, never their own exit)
-- may then invite the person at their personal email. The account starts again with that email (the
-- password, authenticator and sessions removed), an invitation goes out, and the access stays open
-- until the months after the last working day the exit settings give (12 by default), or until HR
-- ends it. A session that binds after the last working day is marked as a former employee's. Red
-- first: before 00154 none of these functions exist. Synthetic data.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set lata '''00000000-0000-7000-8000-000000017401'''
\set mohan '''00000000-0000-7000-8000-000000017402'''
\set nina '''00000000-0000-7000-8000-000000017403'''
\set uLata '''00000000-0000-7000-8000-000000017411'''
\set uHr '''00000000-0000-7000-8000-000000017412'''
\set uPlain '''00000000-0000-7000-8000-000000017413'''
\set uMohan '''00000000-0000-7000-8000-000000017414'''
\set uOther '''00000000-0000-7000-8000-000000017415'''
\set xLata '''00000000-0000-7000-8000-000000017421'''
\set xMohan '''00000000-0000-7000-8000-000000017422'''
\set xNina '''00000000-0000-7000-8000-000000017423'''

INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value')
ON CONFLICT (key) DO NOTHING;
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uLata, :A, 'lata-174@tenant-a.example', 'Lata', 'active'),
  (:uHr, :A, 'hr-174@tenant-a.example', 'HR 174', 'active'),
  (:uPlain, :A, 'plain-174@tenant-a.example', 'No exits', 'active'),
  (:uMohan, :A, 'mohan-174@tenant-a.example', 'Mohan', 'active'),
  (:uOther, :B, 'hr-174@tenant-b.example', 'HR B 174', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date, user_id) VALUES
  (:lata, :A, 'ATS-017401', 'Lata', 'R', 'lata-174@tenant-a.example', '2025-01-06', 'exited', '2026-10-31', :uLata),
  (:mohan, :A, 'ATS-017402', 'Mohan', 'S', 'mohan-174@tenant-a.example', '2025-01-06', 'on_notice', '2027-06-30', :uMohan),
  (:nina, :A, 'ATS-017403', 'Nina', 'T', 'nina-174@tenant-a.example', '2025-01-06', 'exited', '2026-10-10', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000017431', :A, 'exits_test', 'Exits test', false, false),
  ('00000000-0000-7000-8000-000000017432', :B, 'exits_test', 'Exits test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000017431', 'exits.manage', 'use'),
  (:B, '00000000-0000-7000-8000-000000017432', 'exits.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000017433', :A, :uHr, '00000000-0000-7000-8000-000000017431', true, :uHr),
  ('00000000-0000-7000-8000-000000017434', :B, :uOther, '00000000-0000-7000-8000-000000017432', true, :uOther);
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES
  (:uLata, :A, '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:uLata, :A, '\x00', now());
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPlain, sha256(convert_to(repeat('a2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, :uOther, sha256(convert_to(repeat('a3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMohan, sha256(convert_to(repeat('a4', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1'''
\set plain '''a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2'''
\set other '''a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3'''
\set mo '''a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4'''

SET session_replication_role = replica;
INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
  final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
  (:xLata, :A, :lata, 'resignation', 'Moving', '2026-10-01', '2026-10-31', 30, '2026-10-31', '2026-10-31', 0, 0, false, 'closed', :uHr, :uHr, now(), :uHr),
  (:xMohan, :A, :mohan, 'resignation', 'Later', '2026-12-01', '2027-06-30', 30, '2026-12-31', '2027-06-30', 0, 0, false, 'confirmed', :uHr, :uHr, now(), :uHr),
  (:xNina, :A, :nina, 'resignation', 'Moving', '2026-09-10', '2026-10-10', 30, '2026-10-10', '2026-10-10', 0, 0, false, 'closed', :uHr, :uHr, now(), :uHr);
SET session_replication_role = origin;

CREATE FUNCTION pg_temp.grant_as(token text, x uuid, email text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  v := app.admin_grant_former_access(x, email);
  RESET ROLE;
  RETURN CASE WHEN v IS NULL THEN 'null' ELSE 'granted' END;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.end_as(token text, x uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v boolean;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  v := app.admin_end_former_access(x);
  RESET ROLE;
  RETURN v::text;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.former_as(token text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  SELECT coalesce(string_agg(app.bound_session_former()::text, ','), 'unbound') INTO v FROM app.bind_session(token);
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Before: Lata's access ended on her last working day; HR's session is not a former employee's.
SELECT pg_temp.assert_eq(app.user_access_ended(:A, :uLata)::text, 'true', 'sign-in ends after the last working day');
SELECT pg_temp.assert_eq(pg_temp.former_as(:hr), 'false', 'a working employee''s session is not a former employee''s');

-- Refusals.
SELECT pg_temp.assert_eq(pg_temp.grant_as(:plain, :xLata, 'lata@personal.example'), 'error ACB04', 'without exits.manage: refused');
SELECT pg_temp.assert_eq(pg_temp.grant_as(:other, :xLata, 'lata@personal.example'), 'error ACB04', 'another company''s HR: refused');
SELECT pg_temp.assert_eq(pg_temp.grant_as(:hr, :xLata, 'not an email'), 'error 22023', 'an invalid email: refused');
SELECT pg_temp.assert_eq(pg_temp.grant_as(:hr, :xLata, 'PLAIN-174@tenant-a.example'), 'error ACB04', 'another account''s email: refused');
SELECT pg_temp.assert_eq(pg_temp.grant_as(:hr, :xMohan, 'mohan@personal.example'), 'error 55000', 'before the last working day has ended: refused');
SELECT pg_temp.assert_eq(pg_temp.grant_as(:mo, :xMohan, 'mohan@personal.example'), 'error ACB04', 'never one''s own exit');

-- Lata's access: the account starts again at her personal email.
SELECT pg_temp.assert_eq(pg_temp.grant_as(:hr, :xLata, ' lata@personal.example '), 'granted', 'HR invites Lata');
SELECT pg_temp.assert_eq((SELECT email || '/' || status FROM users WHERE id = :uLata), 'lata@personal.example/invited', 'the personal email, invited');
SELECT pg_temp.assert_eq((SELECT (SELECT count(*) FROM password_credentials WHERE user_id = :uLata) + (SELECT count(*) FROM mfa_totp_factors WHERE user_id = :uLata))::text,
  '0', 'the password and authenticator are removed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE user_id = :uLata AND accepted_at IS NULL AND revoked_at IS NULL)::text, '1', 'one open invitation');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE user_id = :uLata AND kind = 'invitation')::text, '1', 'the invitation email is queued');
SELECT pg_temp.assert_eq((SELECT (expires_at AT TIME ZONE 'Asia/Kolkata')::text FROM former_employee_access WHERE employee_id = :lata),
  '2027-11-01 00:00:00', 'open for 12 months after the last working day');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'exit.former_access_granted' AND entity_id = :xLata)::text, '1', 'audited');
SELECT pg_temp.assert_eq(app.user_access_ended(:A, :uLata)::text, 'false', 'sign-in is open again');

-- Her session, once she has accepted, is marked as a former employee's.
UPDATE users SET status = 'active' WHERE id = :uLata;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uLata, sha256(convert_to(repeat('a5', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set la '''a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5'''
SELECT pg_temp.assert_eq(pg_temp.former_as(:la), 'true', 'Lata''s session is a former employee''s');

-- A second grant replaces the first in the same window.
SELECT pg_temp.assert_eq(pg_temp.grant_as(:hr, :xLata, 'lata.r@personal.example'), 'granted', 'HR sends it again');
SELECT pg_temp.assert_eq((SELECT count(*) FILTER (WHERE ended_at IS NULL) || '/' || count(*) FROM former_employee_access WHERE employee_id = :lata),
  '1/2', 'one open access, the first ended');
SELECT pg_temp.assert_eq(pg_temp.former_as(:la), 'unbound', 'the earlier session ended');

-- HR ends it: sign-in ends again.
SELECT pg_temp.assert_eq(pg_temp.end_as(:plain, :xLata), 'error ACB04', 'ending needs exits.manage');
SELECT pg_temp.assert_eq(pg_temp.end_as(:hr, :xLata), 'true', 'HR ends the access');
SELECT pg_temp.assert_eq(app.user_access_ended(:A, :uLata)::text, 'true', 'sign-in ends again');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE user_id = :uLata AND accepted_at IS NULL AND revoked_at IS NULL)::text, '0', 'the invitation is withdrawn');
SELECT pg_temp.assert_eq(pg_temp.end_as(:hr, :xLata), 'false', 'nothing left to end');

-- The window comes from the exit settings; Nina, who never signed in, gets an account.
INSERT INTO exit_settings (tenant_id, notice_days_probation, notice_days_confirmed, former_access_months, updated_by)
VALUES (:A, 15, 30, 1, :uHr)
ON CONFLICT (tenant_id) DO UPDATE SET former_access_months = 1;
SELECT pg_temp.assert_eq(pg_temp.grant_as(:hr, :xNina, 'nina@personal.example'), 'error 55000', 'a month after 10 October has passed');
UPDATE exit_settings SET former_access_months = 24 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.grant_as(:hr, :xNina, 'nina@personal.example'), 'granted', 'within 24 months');
SELECT pg_temp.assert_eq((SELECT u.email || '/' || u.status FROM employees e JOIN users u ON u.id = e.user_id WHERE e.id = :nina),
  'nina@personal.example/invited', 'a new account, linked to her record');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles ur JOIN employees e ON e.user_id = ur.user_id WHERE e.id = :nina)::text, '0', 'with no role');
SELECT pg_temp.assert_eq((SELECT (expires_at AT TIME ZONE 'Asia/Kolkata')::text FROM former_employee_access WHERE employee_id = :nina),
  '2028-10-11 00:00:00', '24 months after the last working day');

-- The table: only definer functions write it; the API reads it under the company policy.
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'former_employee_access', 'INSERT')::text, 'false', 'no direct insert');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'former_employee_access', 'SELECT')::text, 'true', 'read under the policy');
