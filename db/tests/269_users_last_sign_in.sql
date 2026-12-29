-- Migration 00259 (owner decision D-77, UX-B-034): app.users_last_sign_in, the latest sign-in of each
-- of the given users, for "People with this role" in Roles & access. Sessions are own-rows only for
-- acube_app (00008), so this narrow definer answers a holder of users.view (ACB04 otherwise), within
-- its scope (current_user_covers_user), for this company's users only, from web sign-ins (a revoked or
-- expired session still counts: it is when the person last signed in). It writes nothing. Red first:
-- before 00259 the function does not exist. Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set bala '''00000000-0000-7000-8000-0000000000b1'''
\set brx '''00000000-0000-7000-8000-000000000309'''
\set rview '''00000000-0000-7000-8000-000000000301'''
\set chitra '''00000000-0000-7000-8000-000000000311'''
\set dev '''00000000-0000-7000-8000-000000000312'''
\set brv '''00000000-0000-7000-8000-000000000313'''
\set none '''00000000-0000-7000-8000-000000000314'''
\set never '''00000000-0000-7000-8000-000000000315'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:brx, :A, 'BRY', 'Branch Y');
INSERT INTO roles (id, tenant_id, key, name) VALUES (:rview, :A, 'user_viewer_ls', 'User viewer');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rview, 'users.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:chitra, :A, 'chitra-ls@tenant-a.example', 'Chitra C', 'active'), (:dev, :A, 'dev-ls@tenant-a.example', 'Dev D', 'active'),
  (:brv, :A, 'brv-ls@tenant-a.example', 'Branch viewer', 'active'), (:none, :A, 'none-ls@tenant-a.example', 'No rights', 'active'),
  (:never, :A, 'never-ls@tenant-a.example', 'Never signed in', 'invited');
-- Chitra works at Branch Y; the branch viewer may view users of Branch Y only.
WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date)
           VALUES (:A, :chitra, 'ATS-000391', 'Chitra', 'C', '2026-01-01') RETURNING id)
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, x.id, '2026-01-01', :brx, d.id, g.id FROM x, departments d, designations g WHERE d.tenant_id = :A AND g.tenant_id = :A LIMIT 1;
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000321', :A, :asha, :rview, true, :asha),
  ('00000000-0000-7000-8000-000000000322', :A, :brv, :rview, false, :asha);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000322', :brx);

-- Chitra signed in twice (the later one revoked since: it still counts); Dev once, long ago and expired.
INSERT INTO sessions (id, tenant_id, user_id, token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000331', :A, :chitra, sha256(convert_to(repeat('3', 64), 'UTF8')), '2026-12-01 09:00+05:30', now(), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000332', :A, :chitra, sha256(convert_to(repeat('4', 64), 'UTF8')), '2026-12-20 10:30+05:30', now(), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000333', :A, :dev, sha256(convert_to(repeat('5', 64), 'UTF8')), '2026-06-01 08:00+05:30', '2026-06-01 09:00+05:30', '2026-06-01 10:00+05:30', '2026-06-02 08:00+05:30'),
  ('00000000-0000-7000-8000-000000000336', :A, :brv, sha256(convert_to(repeat('6', 64), 'UTF8')), '2026-12-25 08:00+05:30', now(), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000337', :A, :none, sha256(convert_to(repeat('7', 64), 'UTF8')), '2026-12-25 08:00+05:30', now(), now() + interval '1 hour', now() + interval '2 hours');
UPDATE sessions SET revoked_at = now() WHERE id = '00000000-0000-7000-8000-000000000332';

CREATE FUNCTION pg_temp.last(p_token text, p_users uuid[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE out text;
BEGIN
  PERFORM app.bind_session(p_token);
  SELECT string_agg(u.display_name || '@' || to_char(l.signed_in_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI'), ',' ORDER BY u.display_name)
    INTO out FROM app.users_last_sign_in(p_users) l JOIN public.users u ON u.id = l.user_id;
  RETURN coalesce(out, '');
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.last(text, uuid[]) TO acube_app;

-- Catalogue.
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || provolatile::text FROM pg_proc WHERE oid = 'app.users_last_sign_in(uuid[])'::regprocedure), 'true s', 'security definer, stable');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.users_last_sign_in(uuid[])', 'EXECUTE'), false, 'not for the platform role');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.users_last_sign_in(uuid[])', 'EXECUTE'), true, 'for the app role');
SELECT pg_temp.assert_eq((SELECT prosrc ~ $re$purpose = 'web'$re$ FROM pg_proc WHERE oid = 'app.users_last_sign_in(uuid[])'::regprocedure), true, 'web sign-ins only, not report delivery sessions');

-- All-branch viewer: the latest sign-in each, revoked or expired ones included; no row for someone who never
-- signed in, nor for a user of another company.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.last(repeat('a', 64), ARRAY[:chitra, :dev, :never, :bala]::uuid[]) AS l_all \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_all'::text, 'Chitra C@2026-12-20 10:30,Dev D@2026-06-01 08:00', 'latest each; never signed in and another company absent');

-- Branch-limited viewer: only people of Branch Y.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.last(repeat('6', 64), ARRAY[:chitra, :dev]::uuid[]) AS l_brx \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_brx'::text, 'Chitra C@2026-12-20 10:30', 'branch scope as the user list');

-- Without users.view: refused. Unbound: refused.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('7', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT * FROM app.users_last_sign_in(ARRAY[%L]::uuid[])', :chitra), 'ACB04', 'needs users.view');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails(format('SELECT * FROM app.users_last_sign_in(ARRAY[%L]::uuid[])', :chitra), 'ACB04', 'needs a bound session');
COMMIT;
