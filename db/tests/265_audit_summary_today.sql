-- Migration 00254 (UX-B-039): app.audit_summary_today(), the bound company's date with its audit
-- events and failed sign-ins of that day, for an all-branch audit.view holder; no row for a
-- branch-limited holder, a user without the permission or an unbound caller. Another company's events
-- and another day's are not counted. Red first: before 00254 there is no such function. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set aud '''00000000-0000-7000-8000-000000026501'''
\set audBr '''00000000-0000-7000-8000-000000026502'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:aud, :A, 'auditor-265@tenant-a.example', 'Auditor', 'active'),
  (:audBr, :A, 'auditor-branch-265@tenant-a.example', 'Branch auditor', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000026510', :A, 'audit_summary_test', 'Audit summary test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000026510', 'audit.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000026511', :A, :aud, '00000000-0000-7000-8000-000000026510', true, :aud),
  ('00000000-0000-7000-8000-000000026512', :A, :audBr, '00000000-0000-7000-8000-000000026510', false, :aud);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000026512', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :aud, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :audBr, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- The answer as "date events failed", or "none" without a row.
CREATE FUNCTION pg_temp.summary(tok text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    IF tok <> 'unbound' THEN
      PERFORM app.bind_session(tok);
    END IF;
    SELECT coalesce(string_agg(s.today::text || ' ' || s.events || ' ' || s.failed_sign_ins, '; '), 'none') INTO v FROM app.audit_summary_today() s;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
-- What the owner counts for the company's day, read past the row policies: the same three values.
CREATE FUNCTION pg_temp.counted(p_tenant uuid) RETURNS text LANGUAGE sql AS $$
  SELECT d.today::text || ' ' || count(a.id) || ' ' || count(a.id) FILTER (WHERE a.action IN ('auth.sign_in_failed', 'auth.oidc_sign_in_failed'))
    FROM (SELECT t.id, (now() AT TIME ZONE t.timezone)::date AS today, t.timezone FROM tenants t WHERE t.id = p_tenant) d
    LEFT JOIN audit_events a ON a.tenant_id = d.id AND a.occurred_at >= (d.today::timestamp AT TIME ZONE d.timezone)
         AND a.occurred_at < ((d.today + 1)::timestamp AT TIME ZONE d.timezone)
   GROUP BY d.today
$$;

SELECT pg_temp.assert_eq(pg_temp.summary(repeat('4', 64)), pg_temp.counted(:A), 'an all-branch auditor: the company''s day as the owner counts it');
SELECT split_part(pg_temp.counted(:A), ' ', 2)::int AS events0, split_part(pg_temp.counted(:A), ' ', 3)::int AS failed0 \gset

-- Three events today, two of them failed sign-ins; one two days old; one of another company.
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id) VALUES
  (:A, 'user', :asha, 'employee.updated', 'employee', '00000000-0000-7000-8000-0000000000a5');
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type) VALUES
  (:A, 'unauthenticated', 'auth.sign_in_failed', 'user'), (:A, 'unauthenticated', 'auth.oidc_sign_in_failed', 'user');
SET session_replication_role = replica;
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, occurred_at) VALUES (:A, 'unauthenticated', 'auth.sign_in_failed', 'user', now() - interval '2 days');
SET session_replication_role = origin;
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type) VALUES (:B, 'unauthenticated', 'auth.sign_in_failed', 'user');

SELECT pg_temp.assert_eq(split_part(pg_temp.summary(repeat('4', 64)), ' ', 2)::int - :events0, 3, 'today''s three events are counted; the old one and the other company''s are not');
SELECT pg_temp.assert_eq(split_part(pg_temp.summary(repeat('4', 64)), ' ', 3)::int - :failed0, 2, 'two of them are failed sign-ins');
SELECT pg_temp.assert_eq(pg_temp.summary(repeat('4', 64)), pg_temp.counted(:A), 'and still what the owner counts');

SELECT pg_temp.assert_eq(pg_temp.summary(repeat('5', 64)), 'none', 'a branch-limited auditor: no row');
SELECT pg_temp.assert_eq(pg_temp.summary(repeat('a', 64)), 'none', 'a user without audit.view: no row');
SELECT pg_temp.assert_eq(pg_temp.summary('unbound'), 'none', 'an unbound caller: no row');

-- Grants: acube_app only; a definer with a fixed search path.
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.audit_summary_today()', 'EXECUTE')::text, 'true', 'for the app');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.audit_summary_today()', 'EXECUTE')::text, 'false', 'not for the platform');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.audit_summary_today()', 'EXECUTE')::text, 'false', 'not for auth');
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || array_to_string(proconfig, ';') FROM pg_proc WHERE oid = 'app.audit_summary_today()'::regprocedure),
  'true search_path=pg_catalog, pg_temp', 'a definer with a fixed search path');
