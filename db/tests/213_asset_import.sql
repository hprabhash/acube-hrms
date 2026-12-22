-- Migration 00195 (Z-37d; owner decision D-27 (9), D-37; KL-95): the asset import's tag check.
--   app.asset_tags_taken(tags) names which of the tags a device of the caller's company already
--   has, in any branch, so the dry run can name a clash row by row even for branch IT, who reads only
--   its branches' devices. It says nothing of another company's tags.
-- Red first: before 00195 there is no such function. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set cbe '''00000000-0000-7000-8000-0000000024b2'''
\set uCbe '''00000000-0000-7000-8000-0000000024a3'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uCbe, :A, 'ai-cbe@tenant-a.example', 'CBE IT', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000024d1', :A, 'ai_it_test', 'IT test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000024d1', 'assets.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000024f3', :A, :uCbe, '00000000-0000-7000-8000-0000000024d1', false, :uCbe);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000024f3', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uCbe, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO assets (tenant_id, tag, category, name, branch_id) VALUES
  (:A, 'LAP-2401', 'laptop', 'Head-office laptop', :hq),
  (:B, 'LAP-2402', 'laptop', 'Another company''s laptop', NULL);

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat(tok, 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

SELECT pg_temp.assert_eq(pg_temp.as_app('3', 'SELECT count(*)::text FROM assets'), '0', 'Coimbatore IT reads no head-office device');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', $q$SELECT array_to_string(app.asset_tags_taken(ARRAY['LAP-2401', 'LAP-2402', 'LAP-2403']), ',')$q$), 'LAP-2401', 'yet learns the company''s tag is taken, and nothing of another company''s');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.asset_tags_taken(text[])', 'EXECUTE')::text, 'false', 'the platform role does not call it');

SELECT 'PASS 213_asset_import' AS result;
