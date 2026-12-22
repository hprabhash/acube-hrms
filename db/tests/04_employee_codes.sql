-- HR-002 and BR-HR-001: prefix, hyphen, six digits from 000001, per tenant, never reused.
-- After Gate 1 correction G1-1, app.next_employee_code is owner-only: it runs inside
-- app.app_create_employee (tested in 11). These tests call it as acube_owner inside a
-- transaction bound by acube_app, which is exactly the context it runs in there.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.

-- The fixtures created ATS-000001 and TBX-000001 directly, so both sequences start at 2.
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id = '00000000-0000-7000-8000-00000000000b';

-- acube_app cannot issue a code itself, bound or not.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('b', 64))), 'bind tenant B');
SELECT pg_temp.assert_fails('SELECT app.next_employee_code()', '42501', 'acube_app issues a code');
ROLLBACK;

BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('b', 64))), 'bind tenant B');
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.next_employee_code(), 'TBX-000002', 'tenant B next code');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('a', 64))), 'bind tenant A');
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-000002', 'tenant A next code');
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-000003', 'tenant A code after that');
COMMIT;

-- No binding: refused.
SET ROLE acube_owner;
SELECT pg_temp.assert_fails('SELECT app.next_employee_code()', 'P0002', 'code without a tenant');
RESET ROLE;

-- Z-41a (owner decision D-32 (3), 2026-12-20) changed this rule: after ATS-999999 the number grows
-- to seven digits (until then the sequence refused); the last is ATS-9999999.
UPDATE employee_id_sequences SET next_value = 999999 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('a', 64))), 'bind tenant A');
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-999999', 'last six-digit code');
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-1000000', 'then seven digits');
ROLLBACK;
UPDATE employee_id_sequences SET next_value = 9999999 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('a', 64))), 'bind tenant A');
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-9999999', 'the last code');
SELECT pg_temp.assert_fails('SELECT app.next_employee_code()', '23514', 'code beyond 9999999');
ROLLBACK;

-- A fresh tenant starts at 000001.
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-00000000000c', 'C', 'tenant-c', 'NEW', 'active', 'Asia/Kolkata');
INSERT INTO employee_id_sequences (tenant_id) VALUES ('00000000-0000-7000-8000-00000000000c');
INSERT INTO users (id, tenant_id, email, display_name, status)
  VALUES ('00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-00000000000c', 'c1@tenant-c.example', 'C One', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
  VALUES ('00000000-0000-7000-8000-00000000000c', '00000000-0000-7000-8000-0000000000c1',
          sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('c', 64))), 'bind tenant C');
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.next_employee_code(), 'NEW-000001', 'first code of a new tenant');
COMMIT;
