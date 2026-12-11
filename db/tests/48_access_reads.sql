-- S3 migration 00018 (IMP-060): three narrow reads for the users and roles screens.
--   app.permission_catalogue(): the tenant permission codes and whether each is sensitive,
--     for any bound session (the catalogue is the same for every company; v16 11.3, 11.7).
--   app.users_with_two_step(ids): which of the given users of the caller's company have a
--     confirmed authenticator, for holders of users.view and users their scope covers only
--     (TOTP rows are owner-only).
--   app.current_user_covers_user(code, user): the caller holds use of the code for all
--     branches, or for the branch of the user's current position (v16 D-12, ORG-008).
-- Red first: before 00018 none of the functions exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set v1 '''00000000-0000-7000-8000-000000000a71'''
\set v2 '''00000000-0000-7000-8000-000000000a72'''
\set n1 '''00000000-0000-7000-8000-000000000a73'''
\set t1 '''00000000-0000-7000-8000-000000000a74'''
\set u2 '''00000000-0000-7000-8000-000000000a75'''
\set br '''00000000-0000-7000-8000-000000000a76'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:v1, :A, 'viewer-all@tenant-a.example', 'Viewer all', 'active'),
  (:v2, :A, 'viewer-branch@tenant-a.example', 'Viewer branch', 'active'),
  (:n1, :A, 'nobody@tenant-a.example', 'Nobody', 'active'),
  (:t1, :A, 'two-step@tenant-a.example', 'Two step', 'active'),
  (:u2, :A, 'other-branch@tenant-a.example', 'Other branch', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:br, :A, 'PUN', 'Pune');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date) VALUES
  ('00000000-0000-7000-8000-000000000a77', :A, :t1, 'ATS-000071', 'Two', 'Step', '2026-01-01'),
  ('00000000-0000-7000-8000-000000000a78', :A, :u2, 'ATS-000072', 'Other', 'Branch', '2026-01-01');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000a77', '2026-01-01', '00000000-0000-7000-8000-0000000000a2',
   '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'),
  (:A, '00000000-0000-7000-8000-000000000a78', '2026-01-01', :br,
   '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES
  (:t1, :A, '\x00', now()),
  (:u2, :A, '\x00', now()),
  (:n1, :A, '\x00', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000a79', :A, 'user_viewer', 'User viewer', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000a79', 'users.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000a7a', :A, :v1, '00000000-0000-7000-8000-000000000a79', true, :v1),
  ('00000000-0000-7000-8000-000000000a7b', :A, :v2, '00000000-0000-7000-8000-000000000a79', false, :v1);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000a7b', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :v1, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :v2, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :n1, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Runs a query as acube_app bound to a session; returns its single text value, or the SQLSTATE.
CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;

-- The catalogue: every tenant code, none of the platform's, with the sensitive flag.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), $$SELECT count(*)::text FROM app.permission_catalogue() WHERE code LIKE 'platform.%'$$), '0', 'catalogue has no platform codes');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), $$SELECT (count(*) = (SELECT count(*) FROM app.permission_catalogue()))::text FROM app.permission_catalogue()$$), 'true', 'any bound user reads the catalogue');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), $$SELECT sensitive::text FROM app.permission_catalogue() WHERE code = 'employees.bank.view'$$), 'true', 'bank view is sensitive');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), $$SELECT sensitive::text FROM app.permission_catalogue() WHERE code = 'users.view'$$), 'false', 'users view is not sensitive');
SELECT pg_temp.assert_eq((SELECT pg_temp.value_as('unbound', $$SELECT count(*)::text FROM app.permission_catalogue()$$)) LIKE 'error %', true, 'an unbound caller gets nothing');

-- Two-step status: only for users.view, only users the caller's scope covers, only the
-- caller's company, confirmed factors only.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($$SELECT string_agg(x::text, ',' ORDER BY x) FROM app.users_with_two_step(ARRAY[%L, %L, %L, %L]::uuid[]) x$$,
  '00000000-0000-7000-8000-000000000a74', '00000000-0000-7000-8000-000000000a75', '00000000-0000-7000-8000-000000000a73', '00000000-0000-7000-8000-0000000000b1')),
  '00000000-0000-7000-8000-000000000a74,00000000-0000-7000-8000-000000000a75', 'all-branch viewer sees confirmed factors only, own company only');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($$SELECT string_agg(x::text, ',') FROM app.users_with_two_step(ARRAY[%L, %L]::uuid[]) x$$,
  '00000000-0000-7000-8000-000000000a74', '00000000-0000-7000-8000-000000000a75')),
  '00000000-0000-7000-8000-000000000a74', 'branch viewer learns nothing outside their branches');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($$SELECT count(*)::text FROM app.users_with_two_step(ARRAY[%L]::uuid[])$$,
  '00000000-0000-7000-8000-000000000a74')), 'error ACB04', 'no users.view, no answer');

-- Branch cover: an all-branch grant covers everyone; a branch grant covers its branch only;
-- a user with no current position is covered only by an all-branch grant.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($$SELECT app.current_user_covers_user('users.view', %L)::text$$, '00000000-0000-7000-8000-000000000a75')), 'true', 'all-branch covers another branch');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($$SELECT app.current_user_covers_user('users.view', %L)::text$$, '00000000-0000-7000-8000-000000000a73')), 'true', 'all-branch covers a user without a position');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($$SELECT app.current_user_covers_user('users.view', %L)::text$$, '00000000-0000-7000-8000-000000000a74')), 'true', 'branch grant covers its branch');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($$SELECT app.current_user_covers_user('users.view', %L)::text$$, '00000000-0000-7000-8000-000000000a75')), 'false', 'branch grant does not cover another branch');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($$SELECT app.current_user_covers_user('users.view', %L)::text$$, '00000000-0000-7000-8000-000000000a73')), 'false', 'branch grant does not cover a user without a position');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($$SELECT app.current_user_covers_user('users.view', %L)::text$$, '00000000-0000-7000-8000-000000000a74')), 'false', 'no grant covers nobody');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($$SELECT app.current_user_covers_user('users.view', %L)::text$$, '00000000-0000-7000-8000-0000000000b1')), 'false', 'another company''s user is never covered');
