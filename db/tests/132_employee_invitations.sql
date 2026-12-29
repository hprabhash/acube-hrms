-- Migration 00110 (Z-07; owner decision D-05; KL-10): branch-scoped first invitations.
-- * app.admin_invite_employee(employee, expires): a holder of employees.invitations.create whose
--   scope covers the employee's branch sends the employee's first invitation, to the record's
--   work email, under the record's name; the account is linked to the record.
-- * The new account starts with the Employee role only, scoped to the employee's branch, while
--   that role is basic (no sensitive use code, no may-assign right).
-- * A joiner whose first position has not started is in that position's branch.
-- * user.invited records the employee; the grant is audited as user.role_granted.
-- * A free-standing account (admin_issue_invitation with no user) stays with all-branch holders.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000d01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000d01', sha256(convert_to(repeat('7a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('7a', 32), 'Rho', NULL, 'rho', 'RHO', 'Asia/Kolkata', 'r1@rho.example', 'R one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS r1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c3', 32), 'UTF8')) WHERE user_id = :'r1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c3', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
\set chn '00000000-0000-7000-8000-000000000d21'
\set blr '00000000-0000-7000-8000-000000000d22'
\set dep '00000000-0000-7000-8000-000000000d23'
\set des '00000000-0000-7000-8000-000000000d24'
INSERT INTO branches (id, tenant_id, code, name) VALUES (:'chn', :'tx', 'CHN', 'Chennai'), (:'blr', :'tx', 'BLR', 'Bengaluru');
INSERT INTO departments (id, tenant_id, name) VALUES (:'dep', :'tx', 'Field Engineering');
INSERT INTO designations (id, tenant_id, name) VALUES (:'des', :'tx', 'Engineer');
-- hc: HR limited to Chennai (employees.invitations.create through a custom role); h0: no invite right.
\set hc '00000000-0000-7000-8000-000000000d11'
\set h0 '00000000-0000-7000-8000-000000000d12'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'hc', :'tx', 'hc@rho.example', 'HR Chennai', 'active'), (:'h0', :'tx', 'h0@rho.example', 'No rights', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-000000000d31', :'tx', 'branch_hr', 'Branch HR', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:'tx', '00000000-0000-7000-8000-000000000d31', 'employees.invitations.create', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000d32', :'tx', :'hc', '00000000-0000-7000-8000-000000000d31', false, :'r1');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:'tx', '00000000-0000-7000-8000-000000000d32', :'chn');
-- Employees: ec (Chennai, started), ej (Chennai, joins next month), eb (Bengaluru), en (Chennai, no work email),
-- et (Chennai, work email already a user's), ea (Chennai, for the all-branch admin).
\set ec '00000000-0000-7000-8000-000000000d41'
\set ej '00000000-0000-7000-8000-000000000d42'
\set eb '00000000-0000-7000-8000-000000000d43'
\set en '00000000-0000-7000-8000-000000000d44'
\set et '00000000-0000-7000-8000-000000000d45'
\set ea '00000000-0000-7000-8000-000000000d46'
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, preferred_name, work_email, joining_date) VALUES
  (:'ec', :'tx', 'RHO-000001', 'Chitra', 'Chandran', NULL, ' chitra@rho.example ', current_date - 30),
  (:'ej', :'tx', 'RHO-000002', 'Jaya', 'Joseph', 'JJ', 'jaya@rho.example', current_date + 30),
  (:'eb', :'tx', 'RHO-000003', 'Bala', 'Bhat', NULL, 'bala@rho.example', current_date - 30),
  (:'en', :'tx', 'RHO-000004', 'Nila', 'Nair', NULL, NULL, current_date - 30),
  (:'et', :'tx', 'RHO-000005', 'Tara', 'Taken', NULL, 'H0@rho.example', current_date - 30),
  (:'ea', :'tx', 'RHO-000006', 'Anu', 'Arul', NULL, 'anu@rho.example', current_date - 30);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:'tx', :'ec', current_date - 30, :'chn', :'dep', :'des'),
  (:'tx', :'ej', current_date + 30, :'chn', :'dep', :'des'),
  (:'tx', :'eb', current_date - 30, :'blr', :'dep', :'des'),
  (:'tx', :'en', current_date - 30, :'chn', :'dep', :'des'),
  (:'tx', :'et', current_date - 30, :'chn', :'dep', :'des'),
  (:'tx', :'ea', current_date - 30, :'chn', :'dep', :'des');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'r1', 'e1'), (:'hc', 'e2'), (:'h0', 'e3')) v (u, t);
SELECT now() + interval '3 days' AS exp \gset

-- ---------------------------------------------------------------------------
-- Grants and the branch rule
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_true(has_function_privilege('acube_app', 'app.admin_invite_employee(uuid,timestamptz)', 'EXECUTE')
                       AND NOT has_function_privilege('acube_app', 'app.employee_invitation_branch(uuid,uuid)', 'EXECUTE'), 'the app invites; the branch rule is internal');
SELECT pg_temp.assert_eq((SELECT app.employee_invitation_branch(:'tx', :'ej')::text), :'chn', 'a future joiner is in their first position''s branch');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT app.current_user_may_invite_employee(:'ec') || '|' || app.current_user_may_invite_employee(:'ej') || '|' || app.current_user_may_invite_employee(:'eb')
       || '|' || app.current_user_may_invite_employee(gen_random_uuid()) AS may \gset
COMMIT;
SELECT pg_temp.assert_eq(:'may'::text, 'true|true|false|false', 'Chennai HR may invite Chennai employees, a future joiner included, and no one else');

-- ---------------------------------------------------------------------------
-- Refusals
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_invite_employee(%L, %L)', :'ec', :'exp'), 'ACB04', 'without the invite permission');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_invite_employee(%L, %L)', :'eb', :'exp'), 'ACB04', 'Chennai HR cannot invite a Bengaluru employee');
SELECT pg_temp.assert_fails(format('SELECT app.admin_invite_employee(%L, %L)', gen_random_uuid(), :'exp'), 'ACB04', 'an unknown employee');
SELECT pg_temp.assert_fails(format('SELECT app.admin_invite_employee(%L, %L)', :'en', :'exp'), '22023', 'no work email');
SELECT pg_temp.assert_fails(format('SELECT app.admin_invite_employee(%L, %L)', :'et', :'exp'), 'ACB04', 'a work email another user holds');
SELECT pg_temp.assert_fails(format('SELECT app.admin_invite_employee(%L, %L)', :'ec', now() + interval '30 days'), '22023', 'an expiry beyond the maximum');
SELECT pg_temp.assert_fails(format('SELECT app.admin_issue_invitation(NULL, %L, %L, %L)', 'free@rho.example', 'Free', :'exp'), 'ACB04',
  'branch HR still cannot create a free-standing account');
COMMIT;

-- ---------------------------------------------------------------------------
-- Branch HR invites a Chennai employee (D-05)
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT app.admin_invite_employee(:'ec', :'exp') AS inv_c \gset
SELECT app.admin_invite_employee(:'ej', :'exp') AS inv_j \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_invite_employee(%L, %L)', :'ec', :'exp'), 'ACB04', 'only a first invitation');
COMMIT;
SELECT user_id AS uc FROM employees WHERE id = :'ec' \gset
SELECT user_id AS uj FROM employees WHERE id = :'ej' \gset
SELECT pg_temp.assert_eq((SELECT email || '|' || display_name || '|' || status FROM users WHERE id = :'uc'), 'chitra@rho.example|Chitra Chandran|invited',
  'the account has the record''s trimmed work email and name, and is linked to it');
SELECT pg_temp.assert_eq((SELECT display_name FROM users WHERE id = :'uj'), 'JJ', 'a preferred name is used');
SELECT pg_temp.assert_eq((SELECT (i.user_id = :'uc') || '|' || (i.invited_by_user_id = :'hc') FROM invitations i WHERE i.id = :'inv_c'), 'true|true', 'the invitation');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE user_id = :'uc' AND kind = 'invitation'), 1::bigint, 'its email is queued');
SELECT pg_temp.assert_eq((SELECT string_agg(r.key || ':' || ur.all_branches || ':' || coalesce((SELECT string_agg(b.branch_id::text, ',') FROM user_role_branches b WHERE b.user_role_id = ur.id), '-'), ';')
                          FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = :'uc'),
  'employee:false:' || :'chn', 'the Employee role only, scoped to the employee''s branch');
SELECT pg_temp.assert_eq((SELECT (details ->> 'employee_id') || '|' || (details ->> 'account_created') || '|' || (actor_user_id = :'hc')
                          FROM audit_events WHERE action = 'user.invited' AND entity_id = :'uc'), :'ec' || '|true|true', 'user.invited names the sender and the employee');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'user.role_granted' AND entity_id = :'uc' AND actor_user_id = :'hc'
                          AND details -> 'branch_ids' = jsonb_build_array(:'chn')), 1::bigint, 'the grant is audited');

-- Branch HR re-sends the future joiner's invitation (the first position's branch).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT app.admin_issue_invitation(:'uj', NULL, NULL, :'exp') AS inv_j2 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT revoked_at IS NOT NULL FROM invitations WHERE id = :'inv_j')::text, 'true', 'a re-send replaces the first invitation');

-- ---------------------------------------------------------------------------
-- An Employee role that is no longer basic is not granted
-- ---------------------------------------------------------------------------
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT :'tx', r.id, 'employees.bank.view', 'use' FROM roles r WHERE r.tenant_id = :'tx' AND r.key = 'employee';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e1', 32)) \gset
SELECT app.admin_invite_employee(:'ea', :'exp') AS inv_a \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles ur JOIN employees e ON e.user_id = ur.user_id WHERE e.id = :'ea'), 0::bigint,
  'a sensitive Employee role is left to the role rules (a second admin)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations i JOIN employees e ON e.user_id = i.user_id WHERE e.id = :'ea'), 1::bigint, 'the invitation is still sent');

-- A re-send needs dominance again once the invitee holds more than the basic Employee role.
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', :'uc', r.id, true, :'r1' FROM roles r WHERE r.tenant_id = :'tx' AND r.key = 'hr';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_issue_invitation(%L, NULL, NULL, %L)', :'uc', :'exp'), 'ACB04',
  'branch HR cannot re-send to an invitee holding the HR role');
COMMIT;
