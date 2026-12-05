-- HR-002 and BR-HR-001: prefix, hyphen, six digits from 000001, per tenant, never reused.
\i db/tests/_fixtures.sql
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';

-- The fixtures created ATS-000001 and TBX-000001 directly, so both sequences start at 2.
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id = '00000000-0000-7000-8000-00000000000b';
SET ROLE acube_app;
SET app.tenant_id = '00000000-0000-7000-8000-00000000000b';
SELECT pg_temp.assert_eq(app.next_employee_code(), 'TBX-000002', 'tenant B next code');
SET app.tenant_id = '00000000-0000-7000-8000-00000000000a';
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-000002', 'tenant A next code');
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-000003', 'tenant A code after that');

-- No tenant: refused.
RESET app.tenant_id;
SELECT pg_temp.assert_fails('SELECT app.next_employee_code()', 'P0002', 'code without a tenant');

-- After ATS-999999 the sequence refuses (behaviour beyond that is an open decision).
RESET ROLE;
UPDATE employee_id_sequences SET next_value = 999999 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
SET ROLE acube_app;
SET app.tenant_id = '00000000-0000-7000-8000-00000000000a';
SELECT pg_temp.assert_eq(app.next_employee_code(), 'ATS-999999', 'last code');
SELECT pg_temp.assert_fails('SELECT app.next_employee_code()', '23514', 'code beyond 999999');
RESET ROLE;

-- A fresh tenant starts at 000001.
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-00000000000c', 'C', 'tenant-c', 'NEW', 'active', 'Asia/Kolkata');
INSERT INTO employee_id_sequences (tenant_id) VALUES ('00000000-0000-7000-8000-00000000000c');
SET ROLE acube_app;
SET app.tenant_id = '00000000-0000-7000-8000-00000000000c';
SELECT pg_temp.assert_eq(app.next_employee_code(), 'NEW-000001', 'first code of a new tenant');
RESET ROLE;
