-- Prompt 06 design sections 4 to 7: the tenant context can only be established by
-- app.bind_session with a valid raw session token, at the start of a fresh
-- transaction, and lasts for that transaction only. P1 to P6, P8 to P10, P13.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.

CREATE FUNCTION pg_temp.bind_via_cursor(p_token text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE c refcursor; r record;
BEGIN
  OPEN c FOR SELECT * FROM app.bind_session(p_token);
  FETCH c INTO r;
  CLOSE c;
  RETURN 'bound';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END
$$;

-- P2: a valid session binds, to its own company and user (P3).
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT tenant_id::text || ' ' || user_id::text || ' ' || session_id::text FROM app.bind_session(repeat('a', 64))),
  '00000000-0000-7000-8000-00000000000a 00000000-0000-7000-8000-0000000000a1 00000000-0000-7000-8000-0000000000a6', 'bound values equal the fixture');
SELECT pg_temp.assert_eq(app.current_tenant_id(), '00000000-0000-7000-8000-00000000000a'::uuid, 'current_tenant_id after bind');
SELECT pg_temp.assert_eq(app.current_user_id(), '00000000-0000-7000-8000-0000000000a1'::uuid, 'current_user_id after bind');
-- P1: the context cannot be set directly.
SELECT set_config('app.tenant_id', '00000000-0000-7000-8000-00000000000b', true);
SELECT pg_temp.assert_eq(app.current_tenant_id(), '00000000-0000-7000-8000-00000000000a'::uuid, 'set_config changes the context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees WHERE tenant_id = '00000000-0000-7000-8000-00000000000b'), 0::bigint, 'set_config exposes tenant B');
SELECT pg_temp.assert_fails($$UPDATE app.tenant_bindings SET tenant_id = '00000000-0000-7000-8000-00000000000b'$$, '42501', 'acube_app updates the binding table');
SELECT pg_temp.assert_fails($$INSERT INTO app.tenant_bindings VALUES (1, now(), '1', '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-0000000000b6', now())$$, '42501', 'acube_app inserts a binding');
-- P6: a writable CTE on the binding table inside one statement.
SELECT pg_temp.assert_fails($$WITH x AS (UPDATE app.tenant_bindings SET tenant_id = '00000000-0000-7000-8000-00000000000b' RETURNING 1) SELECT count(*) FROM x, employees$$, '42501', 'writable CTE on the binding table');
-- P4: no rebinding, by any route.
SELECT pg_temp.assert_fails($$SELECT * FROM app.bind_session(repeat('b', 64))$$, 'ACB01', 'second bind');
PREPARE rebind(text) AS SELECT * FROM app.bind_session($1);
SELECT pg_temp.assert_fails($$EXECUTE rebind(repeat('b', 64))$$, 'ACB01', 'bind through a prepared statement');
SELECT pg_temp.assert_eq(pg_temp.bind_via_cursor(repeat('b', 64)), 'ACB01', 'bind through a cursor');
SELECT pg_temp.assert_eq(app.current_tenant_id(), '00000000-0000-7000-8000-00000000000a'::uuid, 'context after rebind attempts');
COMMIT;
DEALLOCATE rebind;

-- P1 and P6: a single injected SELECT cannot switch company (attack baseline 1).
SET app.tenant_id = '00000000-0000-7000-8000-00000000000b';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT pg_temp.assert_eq(
  (SELECT count(*) FROM (SELECT set_config('app.tenant_id', '00000000-0000-7000-8000-00000000000b', true)) s,
          LATERAL (SELECT 1 FROM employees WHERE id = '00000000-0000-7000-8000-0000000000b5') e), 0::bigint,
  'single SELECT switches to tenant B');
COMMIT;
RESET app.tenant_id;

-- P4: bind after a write in the same transaction.
BEGIN;
INSERT INTO departments (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'Before bind');
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT * FROM app.bind_session(repeat('a', 64))$$, 'ACB01', 'bind after a write');
ROLLBACK;
-- P4: bind after ROLLBACK TO SAVEPOINT.
BEGIN; SET LOCAL ROLE acube_app;
SAVEPOINT s1;
SELECT 1 FROM app.bind_session(repeat('a', 64));
ROLLBACK TO SAVEPOINT s1;
SELECT pg_temp.assert_eq(app.current_tenant_id(), NULL::uuid, 'binding survives ROLLBACK TO SAVEPOINT');
SELECT pg_temp.assert_fails($$SELECT * FROM app.bind_session(repeat('b', 64))$$, 'ACB01', 'bind after ROLLBACK TO SAVEPOINT');
ROLLBACK;
-- P4: bind inside an exception block, then try again.
BEGIN; SET LOCAL ROLE acube_app;
DO $$ BEGIN
  BEGIN
    PERFORM app.bind_session(repeat('a', 64));
    RAISE EXCEPTION 'discard';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
END $$;
SELECT pg_temp.assert_eq(app.current_tenant_id(), NULL::uuid, 'binding survives a discarded exception block');
SELECT pg_temp.assert_fails($$SELECT * FROM app.bind_session(repeat('b', 64))$$, 'ACB01', 'bind after an exception block');
ROLLBACK;

-- P8: pool reuse. A second transaction on the same connection is unbound.
BEGIN; SET LOCAL ROLE acube_app; SELECT 1 FROM app.bind_session(repeat('a', 64)); COMMIT;
SET ROLE acube_app;
SELECT pg_temp.assert_eq(app.current_tenant_id(), NULL::uuid, 'context after COMMIT');
SELECT pg_temp.assert_eq((SELECT count(*) FROM users), 0::bigint, 'users visible after COMMIT');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app; SELECT 1 FROM app.bind_session(repeat('a', 64)); ROLLBACK;
SET ROLE acube_app;
SELECT pg_temp.assert_eq(app.current_tenant_id(), NULL::uuid, 'context after ROLLBACK');
RESET ROLE;
-- P8: a stale row with matching pid and transaction ID but another postmaster start time.
BEGIN;
INSERT INTO app.tenant_bindings AS b (backend_pid, postmaster_start, xact_id, tenant_id, user_id, session_id, bound_at)
VALUES (pg_backend_pid(), '2000-01-01', pg_current_xact_id(), '00000000-0000-7000-8000-00000000000b',
        '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-0000000000b6', now())
ON CONFLICT (backend_pid) DO UPDATE SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id,
  tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id;
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq(app.current_tenant_id(), NULL::uuid, 'stale binding from another server start');
ROLLBACK;

-- P10: a rolled-back bind leaves nothing.
BEGIN; SET LOCAL ROLE acube_app; SELECT 1 FROM app.bind_session(repeat('b', 64)); ROLLBACK;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.tenant_bindings WHERE backend_pid = pg_backend_pid() AND tenant_id = '00000000-0000-7000-8000-00000000000b'), 0::bigint, 'binding left after ROLLBACK');

-- P2: bad tokens bind nothing.
INSERT INTO sessions (tenant_id, user_id, token_hash, created_at, idle_expires_at, absolute_expires_at, revoked_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', sha256(convert_to(repeat('1', 64), 'UTF8')), now() - interval '3 hours', now() - interval '1 minute', now() + interval '1 hour', NULL),
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', sha256(convert_to(repeat('2', 64), 'UTF8')), now() - interval '3 hours', now() - interval '2 hours', now() - interval '1 minute', NULL),
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', sha256(convert_to(repeat('3', 64), 'UTF8')), now(), now() + interval '1 hour', now() + interval '2 hours', now());
CREATE FUNCTION pg_temp.binds(p_token text) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM app.bind_session(p_token)) $$;
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds(repeat('f', 64)), 'unknown token binds'); ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds(repeat('1', 64)), 'idle-expired session binds'); ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds(repeat('2', 64)), 'absolute-expired session binds'); ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds(repeat('3', 64)), 'revoked session binds'); ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds(NULL), 'null token binds'); ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds('not-a-token'), 'malformed token binds'); ROLLBACK;
-- P6: the stored hash, hex encoded, is not a token.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(NOT pg_temp.binds(encode(sha256(convert_to(repeat('a', 64), 'UTF8')), 'hex')), 'stored hash used as a token');
ROLLBACK;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = '00000000-0000-7000-8000-0000000000a1';
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds(repeat('a', 64)), 'disabled user binds'); ROLLBACK;
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = '00000000-0000-7000-8000-0000000000a1';
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = '00000000-0000-7000-8000-00000000000a';
BEGIN; SET LOCAL ROLE acube_app; SELECT pg_temp.assert_true(NOT pg_temp.binds(repeat('a', 64)), 'suspended company binds'); ROLLBACK;
UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = '00000000-0000-7000-8000-00000000000a';

-- P9: no context, no access, for each role.
SET ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees), 0::bigint, 'acube_app unbound reads employees');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions), 0::bigint, 'acube_app unbound reads sessions');
RESET ROLE;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails('SELECT count(*) FROM employees', '42501', 'acube_platform reads employees');
SELECT pg_temp.assert_fails('SELECT count(*) FROM platform_sessions', '42501', 'acube_platform reads platform_sessions');
SELECT pg_temp.assert_fails($$SELECT * FROM app.bind_session(repeat('a', 64))$$, '42501', 'acube_platform binds');
RESET ROLE;
SET ROLE acube_auth;
SELECT pg_temp.assert_fails('SELECT count(*) FROM employees', '42501', 'acube_auth reads employees');
SELECT pg_temp.assert_fails($$SELECT * FROM app.bind_session(repeat('a', 64))$$, '42501', 'acube_auth binds');
RESET ROLE;

-- P13: parallel query keeps the context.
BEGIN; SET LOCAL debug_parallel_query = on; SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('b', 64));
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees), 1::bigint, 'parallel query employee count');
SELECT pg_temp.assert_eq((SELECT min(tenant_id::text) FROM employees), '00000000-0000-7000-8000-00000000000b', 'parallel query tenant');
COMMIT;
