-- ADR-008: the tenant comes from app.tenant_id; row-level security hides every
-- other tenant's rows and refuses writes into another tenant.
\i db/tests/_fixtures.sql

SET ROLE acube_app;

-- No tenant set: nothing is visible.
SELECT pg_temp.assert_eq((SELECT count(*) FROM users), 0::bigint, 'users visible without a tenant');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees), 0::bigint, 'employees visible without a tenant');
SELECT pg_temp.assert_eq((SELECT count(*) FROM tenants), 0::bigint, 'tenants visible without a tenant');

-- Tenant A sees only tenant A.
SET app.tenant_id = '00000000-0000-7000-8000-00000000000a';
SELECT pg_temp.assert_eq((SELECT count(*) FROM users), 1::bigint, 'tenant A user count');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees WHERE id = '00000000-0000-7000-8000-0000000000b5'), 0::bigint, 'tenant A reads tenant B employee by id');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions), 1::bigint, 'tenant A session count');
SELECT pg_temp.assert_eq((SELECT array_agg(slug) FROM tenants), ARRAY['tenant-a'], 'tenant A sees only its own tenant row');

-- Writes into tenant B are refused.
SELECT pg_temp.assert_fails(
  $$INSERT INTO departments (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000b', 'Sneaky')$$,
  '42501', 'insert into another tenant');
SELECT pg_temp.assert_fails(
  $$UPDATE departments SET tenant_id = '00000000-0000-7000-8000-00000000000b' WHERE id = '00000000-0000-7000-8000-0000000000a3'$$,
  '42501', 'move a row to another tenant');

-- Updates and deletes of tenant B rows affect nothing.
UPDATE employees SET first_name = 'Changed' WHERE id = '00000000-0000-7000-8000-0000000000b5';
DELETE FROM departments WHERE id = '00000000-0000-7000-8000-0000000000b3';

-- A tenant A row cannot reference a tenant B row (composite foreign key).
SELECT pg_temp.assert_fails(
  $$INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-01-05',
            '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000b3', '00000000-0000-7000-8000-0000000000a4')$$,
  '23503', 'reference another tenant''s department');

RESET ROLE;
RESET app.tenant_id;
SELECT pg_temp.assert_eq((SELECT first_name FROM employees WHERE id = '00000000-0000-7000-8000-0000000000b5'), 'Bala', 'tenant B employee was changed by tenant A');
SELECT pg_temp.assert_eq((SELECT count(*) FROM departments WHERE id = '00000000-0000-7000-8000-0000000000b3'), 1::bigint, 'tenant B department was deleted by tenant A');

-- The platform role also sees nothing of a tenant until it sets the tenant explicitly.
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees), 0::bigint, 'platform role sees employees without a tenant');
SELECT pg_temp.assert_eq((SELECT count(*) FROM tenants), 2::bigint, 'platform role sees all tenants');
RESET ROLE;
