-- BR-AUTH-004: emails and employee IDs are unique across the platform, so a
-- sign-in identifier finds at most one account before any tenant is known.
\i db/tests/_fixtures.sql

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
    VALUES ('00000000-0000-7000-8000-00000000000b', 'ATS-000001', 'X', 'Y', '2026-03-01', 'active')$$,
  '23505', 'employee code reused in another tenant');
SELECT pg_temp.assert_fails(
  $$INSERT INTO external_identities (tenant_id, user_id, issuer, subject)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'https://accounts.google.com', 'google-subject-b')$$,
  '23505', 'one Google identity linked to two accounts');

SET ROLE acube_app;

-- Sign-in lookup works before a tenant is set, by email (any case) or employee ID.
SELECT pg_temp.assert_eq(
  (SELECT tenant_id FROM app.find_sign_in_account('ASHA@tenant-a.example')),
  '00000000-0000-7000-8000-00000000000a'::uuid, 'email lookup');
SELECT pg_temp.assert_eq(
  (SELECT user_id FROM app.find_sign_in_account('tbx-000001')),
  '00000000-0000-7000-8000-0000000000b1'::uuid, 'employee ID lookup, any case');
SELECT pg_temp.assert_eq(
  (SELECT count(*) FROM app.find_sign_in_account('nobody@example.com')), 0::bigint, 'unknown identifier');

-- Session and Google identity lookups.
SELECT pg_temp.assert_eq(
  (SELECT tenant_id FROM app.find_session('\x0b0b')), '00000000-0000-7000-8000-00000000000b'::uuid, 'session lookup');
SELECT pg_temp.assert_eq(
  (SELECT user_id FROM app.find_external_identity('https://accounts.google.com', 'google-subject-b')),
  '00000000-0000-7000-8000-0000000000b1'::uuid, 'Google identity lookup');

-- Lookups do not open the tables themselves.
SELECT pg_temp.assert_eq((SELECT count(*) FROM users), 0::bigint, 'users visible after lookups');

-- A suspended tenant's accounts and sessions are not returned.
RESET ROLE;
SELECT pg_temp.assert_fails(
  $$UPDATE tenants SET status = 'suspended' WHERE id = '00000000-0000-7000-8000-00000000000b'$$,
  '23514', 'suspension without a suspension time');
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = '00000000-0000-7000-8000-00000000000b';
SET ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_sign_in_account('bala@tenant-b.example')), 0::bigint, 'suspended tenant sign-in');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_session('\x0b0b')), 0::bigint, 'suspended tenant session');

-- A revoked or expired session is not returned.
RESET ROLE;
UPDATE sessions SET revoked_at = now() WHERE token_hash = '\x0a0a';
SET ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_session('\x0a0a')), 0::bigint, 'revoked session');
RESET ROLE;
