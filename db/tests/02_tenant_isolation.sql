-- ADR-008 and Prompt 06 (P5, P9): the tenant comes only from a bound session
-- (app.bind_session); row-level security hides every other tenant's rows and refuses
-- writes into another tenant.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.

-- The fixture user a1 manages the structure here, so writes reach the tenant check itself
-- (since 00017 a user without organization.structure.manage cannot write departments: db/tests/47).
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000a65', '00000000-0000-7000-8000-00000000000a', 'structure', 'Structure', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a65', 'organization.structure.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-000000000a65', true, '00000000-0000-7000-8000-0000000000a1');

-- Not bound: nothing is visible.
SET ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM users), 0::bigint, 'users visible without a binding');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees), 0::bigint, 'employees visible without a binding');
SELECT pg_temp.assert_eq((SELECT count(*) FROM tenants), 0::bigint, 'tenants visible without a binding');
RESET ROLE;

-- Bound to tenant A: only tenant A is visible.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT tenant_id FROM app.bind_session(repeat('a', 64))),
  '00000000-0000-7000-8000-00000000000a'::uuid, 'bind tenant A');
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

-- Updates and deletes of tenant B rows affect nothing. (Employees and positions are not
-- directly writable by acube_app at all since G1R-F1: db/tests/14.)
SELECT pg_temp.assert_fails($$UPDATE employees SET first_name = 'Changed' WHERE id = '00000000-0000-7000-8000-0000000000b5'$$, '42501', 'direct employee update');
UPDATE departments SET name = 'Changed' WHERE id = '00000000-0000-7000-8000-0000000000b3';
-- Departments are deactivated, never deleted (00017).
SELECT pg_temp.assert_fails($$DELETE FROM departments WHERE id = '00000000-0000-7000-8000-0000000000b3'$$, '42501', 'direct department delete');

-- Reads and writes in the own company work.
INSERT INTO departments (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'Finance');
UPDATE departments SET name = 'Engineering and design' WHERE id = '00000000-0000-7000-8000-0000000000a3';
SELECT pg_temp.assert_eq((SELECT name FROM departments WHERE id = '00000000-0000-7000-8000-0000000000a3'), 'Engineering and design', 'own-company update');

-- A tenant A row cannot reference a tenant B row. Since 00020 the application is refused by
-- the bank accounts' scope policy (another company's employee is never in scope) before the
-- composite foreign key is reached; the key itself is checked below, as the table owner.
SELECT pg_temp.assert_fails(
  $$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000b5', 'Bala B', '\x00', '1234', 'ABCD0123456')$$,
  '42501', 'reference another tenant''s employee (application)');
COMMIT;
SELECT pg_temp.assert_fails(
  $$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000b5', 'Bala B', '\x00', '1234', 'ABCD0123456')$$,
  '23503', 'reference another tenant''s employee (composite foreign key)');

SELECT pg_temp.assert_eq((SELECT first_name FROM employees WHERE id = '00000000-0000-7000-8000-0000000000b5'), 'Bala', 'tenant B employee was changed by tenant A');
SELECT pg_temp.assert_eq((SELECT name FROM departments WHERE id = '00000000-0000-7000-8000-0000000000b3'), 'Engineering', 'tenant B department was changed by tenant A');
SELECT pg_temp.assert_eq((SELECT count(*) FROM departments WHERE id = '00000000-0000-7000-8000-0000000000b3'), 1::bigint, 'tenant B department was deleted by tenant A');

-- The platform role has no table privileges at all (design section 8).
SET ROLE acube_platform;
SELECT pg_temp.assert_fails('SELECT count(*) FROM employees', '42501', 'platform role reads employees');
SELECT pg_temp.assert_fails('SELECT count(*) FROM tenants', '42501', 'platform role reads tenants directly');
RESET ROLE;
