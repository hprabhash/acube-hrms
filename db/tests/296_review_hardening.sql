-- Migration 00288 (independent review of 00276 to 00287, 2026-12-28). Red first: before 00288 a bound
-- caller of company A read company B's attendance lock, and the recovery guard took no lock.
-- The guard's behaviour is tested in 292; here only that it waits for a settlement being approved.
-- Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set u '''00000000-0000-7000-8000-0000002960a1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:u, :A, 'hardening-296@tenant-a.example', 'Hari', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :u, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- 1. A bound caller asks about its own company's attendance lock only.
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('6', 64), format($q$SELECT app.attendance_locked(%L, '2026-09-15')::text$q$, :A)), 'false',
  'its own company: answered');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('6', 64), format($q$SELECT app.attendance_locked(%L, '2026-09-15')::text$q$, :B)), 'error 42501',
  'another company: refused');
SELECT pg_temp.assert_eq(app.attendance_locked(:B, '2026-09-15'), false, 'the database''s own callers (unbound) still ask about any');

-- 2. The recovery guard reads the settlement run FOR SHARE before checking it is not approved.
SELECT pg_temp.assert_eq((SELECT prosrc ~ 'kind = ''settlement'' FOR SHARE' FROM pg_proc WHERE oid = 'app.exit_asset_recovery_guard()'::regprocedure), true,
  'the settlement is locked while a recovery is added or withdrawn');
