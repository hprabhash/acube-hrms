-- IMP-216 (KL-75; design 04-04 "Signed in now"): app.list_live_sessions, the read behind Users &
-- roles > Signed in now. Sessions are own-rows only for acube_app (00008), so this narrow definer
-- lists the bound company's live sessions to a holder of users.view (ACB04 otherwise), within its
-- scope (current_user_covers_user), without revoked or expired sessions, newest activity first,
-- with the caller's own session marked and the full count. It writes nothing.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set bala '''00000000-0000-7000-8000-0000000000b1'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set brx '''00000000-0000-7000-8000-000000000209'''
\set rview '''00000000-0000-7000-8000-000000000201'''
\set chitra '''00000000-0000-7000-8000-000000000211'''
\set dev '''00000000-0000-7000-8000-000000000212'''
\set brv '''00000000-0000-7000-8000-000000000213'''
\set none '''00000000-0000-7000-8000-000000000214'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:brx, :A, 'BRX', 'Branch X');
INSERT INTO roles (id, tenant_id, key, name) VALUES (:rview, :A, 'user_viewer', 'User viewer');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rview, 'users.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:chitra, :A, 'chitra@tenant-a.example', 'Chitra C', 'active'), (:dev, :A, 'dev@tenant-a.example', 'Dev D', 'active'),
  (:brv, :A, 'brv@tenant-a.example', 'Branch viewer', 'active'), (:none, :A, 'none@tenant-a.example', 'No rights', 'active');
-- Chitra works at Branch X; the branch viewer may view users of Branch X only.
WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date)
           VALUES (:A, :chitra, 'ATS-000301', 'Chitra', 'C', '2026-01-01') RETURNING id)
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, x.id, '2026-01-01', :brx, d.id, g.id FROM x, departments d, designations g WHERE d.tenant_id = :A AND g.tenant_id = :A LIMIT 1;
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000221', :A, :asha, :rview, true, :asha),
  ('00000000-0000-7000-8000-000000000222', :A, :brv, :rview, false, :asha);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000222', :brx);

-- Asha's fixture session (token a) and Bala's in Tenant B (token b, never listed) are reused.
UPDATE sessions SET last_seen_at = now() - interval '5 minutes' WHERE id = '00000000-0000-7000-8000-0000000000a6';
INSERT INTO sessions (id, tenant_id, user_id, token_hash, last_seen_at, idle_expires_at, absolute_expires_at, ip, user_agent) VALUES
  ('00000000-0000-7000-8000-000000000232', :A, :chitra, sha256(convert_to(repeat('2', 64), 'UTF8')), now() - interval '1 minute', now() + interval '1 hour', now() + interval '2 hours', '203.0.113.24', 'Chrome'),
  -- Not live: revoked, idle-expired (and, below, absolute-expired).
  ('00000000-0000-7000-8000-000000000233', :A, :dev, sha256(convert_to(repeat('c', 64), 'UTF8')), now(), now() + interval '1 hour', now() + interval '2 hours', NULL, NULL),
  ('00000000-0000-7000-8000-000000000234', :A, :dev, sha256(convert_to(repeat('d', 64), 'UTF8')), now() - interval '2 hours', now() - interval '1 hour', now() + interval '2 hours', NULL, NULL),
  ('00000000-0000-7000-8000-000000000236', :A, :brv, sha256(convert_to(repeat('f', 64), 'UTF8')), now() - interval '10 minutes', now() + interval '1 hour', now() + interval '2 hours', NULL, NULL),
  ('00000000-0000-7000-8000-000000000237', :A, :none, sha256(convert_to(repeat('0', 64), 'UTF8')), now() - interval '20 minutes', now() + interval '1 hour', now() + interval '2 hours', NULL, NULL);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000235', :A, :dev, sha256(convert_to(repeat('e', 64), 'UTF8')), now() - interval '4 hours', now() - interval '3 hours', now() + interval '1 hour', now() - interval '1 minute');
UPDATE sessions SET revoked_at = now() WHERE id = '00000000-0000-7000-8000-000000000233';

CREATE FUNCTION pg_temp.live(p_token text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE out text;
BEGIN
  PERFORM app.bind_session(p_token);
  SELECT string_agg(l.display_name || ':' || coalesce(l.ip, '-') || ':' || coalesce(l.user_agent, '-') || ':' || l.is_current || ':' || l.total, ',' ORDER BY n)
    INTO out FROM (SELECT x.*, row_number() OVER () n FROM app.list_live_sessions() x) l;
  RETURN coalesce(out, '');
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.live(text) TO acube_app;

-- Catalogue.
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || provolatile::text FROM pg_proc WHERE oid = 'app.list_live_sessions()'::regprocedure), 'true s', 'security definer, stable');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.list_live_sessions()', 'EXECUTE'), false, 'not for the platform role');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.list_live_sessions()', 'EXECUTE'), true, 'for the app role');

-- All-branch viewer: live sessions of this company only, newest activity first, own session marked.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.live(repeat('a', 64)) AS l_all \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_all'::text,
  'Chitra C:203.0.113.24:Chrome:false:4,Asha A:-:-:true:4,Branch viewer:-:-:false:4,No rights:-:-:false:4',
  'live only (not revoked, idle- or absolute-expired), this company, newest first, own marked, total');

-- Branch-limited viewer: only people of Branch X (not themselves: they are no employee there).
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.live(repeat('f', 64)) AS l_brx \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_brx'::text, 'Chitra C:203.0.113.24:Chrome:false:1', 'branch scope as the user list');

-- Without users.view: refused.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('0', 64)) \gset
SELECT pg_temp.assert_fails('SELECT * FROM app.list_live_sessions()', 'ACB04', 'needs users.view');
COMMIT;

-- Unbound: refused.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails('SELECT * FROM app.list_live_sessions()', 'ACB04', 'needs a bound session');
COMMIT;

