-- BR-AUTH-004: emails and employee IDs are unique across the platform, so a
-- sign-in identifier finds at most one account before any tenant is known.
-- Prompt 06: pre-authentication lookups belong to acube_auth only, and sessions are
-- found only by their raw token, through app.bind_session.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.

-- 00106 (D-36b): Google needs the company's own domain on its list, and the hosted-domain claim.
UPDATE organization_settings SET google_sign_in_domains = '{tenant-b.example}' WHERE tenant_id = '00000000-0000-7000-8000-00000000000b';

-- Uniqueness across tenants (checked as superuser, so row-level security is not a factor).
SELECT pg_temp.assert_fails(
  $$INSERT INTO users (tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-00000000000b', 'asha@TENANT-A.example', 'Dup', 'active')$$,
  '23505', 'same email, different case, in another tenant');
SELECT pg_temp.assert_fails(
  $$INSERT INTO tenants (name, slug, employee_id_prefix, status, timezone) VALUES ('C', 'tenant-c', 'ATS', 'active', 'Asia/Kolkata')$$,
  '23505', 'employee ID prefix reused by another tenant');
SELECT pg_temp.assert_fails(
  $$INSERT INTO tenants (name, slug, employee_id_prefix, status, timezone) VALUES ('C', 'tenant-c', 'ats', 'active', 'Asia/Kolkata')$$,
  '23514', 'lower-case prefix');
SELECT pg_temp.assert_fails(
  $$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
    VALUES ('00000000-0000-7000-8000-00000000000a', 'ATS-000001', 'X', 'Y', '2026-03-01', 'active')$$,
  '23505', 'employee code reused');
-- G1-1: a code with another tenant's prefix is refused before uniqueness is even checked,
-- so codes cannot collide across tenants (prefixes are unique, BR-AUTH-004).
SELECT pg_temp.assert_fails(
  $$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
    VALUES ('00000000-0000-7000-8000-00000000000b', 'ATS-000001', 'X', 'Y', '2026-03-01', 'active')$$,
  'ACB05', 'employee code with another tenant''s prefix');
SELECT pg_temp.assert_fails(
  $$INSERT INTO external_identities (tenant_id, user_id, issuer, subject)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'https://accounts.google.com', 'google-subject-b')$$,
  '23505', 'one Google identity linked to two accounts');

-- Sign-in lookup works before a tenant is known, by email (any case) or employee ID,
-- for acube_auth only.
SET ROLE acube_auth;
SELECT pg_temp.assert_eq(
  (SELECT tenant_id FROM app.find_sign_in_account('ASHA@tenant-a.example')),
  '00000000-0000-7000-8000-00000000000a'::uuid, 'email lookup');
SELECT pg_temp.assert_eq(
  (SELECT user_id FROM app.find_sign_in_account('tbx-000001')),
  '00000000-0000-7000-8000-0000000000b1'::uuid, 'employee ID lookup, any case');
SELECT pg_temp.assert_eq(
  (SELECT count(*) FROM app.find_sign_in_account('nobody@example.com')), 0::bigint, 'unknown identifier');
SELECT pg_temp.assert_eq(
  (SELECT user_id FROM app.find_google_account('https://accounts.google.com', 'google-subject-b', 'bala@tenant-b.example', 'tenant-b.example')),
  '00000000-0000-7000-8000-0000000000b1'::uuid, 'Google identity lookup');
SELECT pg_temp.assert_true(
  (SELECT set_epoch FROM app.find_sign_in_account('bala@tenant-b.example')) > 0, 'lookups return the credential version');
-- Lookups do not open the tables themselves.
SELECT pg_temp.assert_fails('SELECT count(*) FROM users', '42501', 'acube_auth reads users');
RESET ROLE;
SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT * FROM app.find_sign_in_account('asha@tenant-a.example')$$, '42501', 'acube_app calls the sign-in lookup');
RESET ROLE;

-- A suspended tenant's accounts and sessions are not returned.
SELECT pg_temp.assert_fails(
  $$UPDATE tenants SET status = 'suspended' WHERE id = '00000000-0000-7000-8000-00000000000b'$$,
  '23514', 'suspension without a suspension time');
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = '00000000-0000-7000-8000-00000000000b';
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_sign_in_account('bala@tenant-b.example')), 0::bigint, 'suspended tenant sign-in');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(repeat('b', 64))), 0::bigint, 'suspended tenant session binds');
ROLLBACK;

-- A revoked session does not bind.
UPDATE sessions SET revoked_at = now() WHERE id = '00000000-0000-7000-8000-0000000000a6';
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(repeat('a', 64))), 0::bigint, 'revoked session binds');
ROLLBACK;
