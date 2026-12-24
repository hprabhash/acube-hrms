-- D-52 part 2 (IMP-394; migration 00245): the platform team turns a company's IP allow-list off, as
-- the recovery for a company whose org admins are all outside it. A reason is required; the company
-- and the platform log both record it; a lock does not stop it; a list already off is a conflict.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
\set ops '00000000-0000-7000-8000-000000001001'
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'ops', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'ops', sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'ops', sha256(convert_to(repeat('a2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL);
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('a1', 32), 'Phi', NULL, 'phi', 'PHI', 'Asia/Kolkata', 'g1@phi.example', 'G one') AS tx \gset
RESET ROLE;
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_platform;
-- The company's ID under the platform role (which cannot read tenants).
CREATE FUNCTION pg_temp.tx() RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.tenants WHERE slug = 'phi' $$;
GRANT EXECUTE ON FUNCTION pg_temp.tx() TO acube_platform;

SELECT pg_temp.assert_eq((SELECT string_agg(grantee, ',' ORDER BY grantee) FROM information_schema.routine_privileges
   WHERE routine_schema = 'app' AND routine_name = 'platform_disable_ip_allowlist'), 'acube_owner,acube_platform', 'only the platform role may call it');

SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_disable_ip_allowlist(repeat('a1', 32), :'tx', 'Admins locked out after an office move')) AS o1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'o1'::text, 'conflict/not_enabled', 'already off');

UPDATE ip_allowlists SET enabled = true, ranges = '{203.0.113.0/24}' WHERE tenant_id = :'tx';
INSERT INTO policy_setting_locks (tenant_id, area, reason, locked_by)
SELECT :'tx', 'ip_allowlist', 'Under review', id FROM users WHERE tenant_id = :'tx' LIMIT 1;

SET ROLE acube_platform;
SELECT pg_temp.assert_fails($q$SELECT app.platform_disable_ip_allowlist(repeat('a2', 32), pg_temp.tx(), 'A reason here')$q$, 'ACB04', 'a session without two-step is refused');
SELECT pg_temp.assert_fails($q$SELECT app.platform_disable_ip_allowlist(repeat('a1', 32), '00000000-0000-7000-8000-00000000dead', 'A reason here')$q$, 'ACB04', 'an unknown company');
SELECT pg_temp.assert_fails($q$SELECT app.platform_disable_ip_allowlist(repeat('a1', 32), pg_temp.tx(), 'no')$q$, '22023', 'a reason of 3 to 500 characters');
SELECT pg_temp.res(app.platform_disable_ip_allowlist(repeat('a1', 32), :'tx', 'Admins locked out after an office move')) AS o2 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'o2'::text, 'done/-', 'turned off, even under a lock');
SELECT pg_temp.assert_eq((SELECT enabled || '|' || array_to_string(ranges, ',') FROM ip_allowlists WHERE tenant_id = :'tx'), 'false|203.0.113.0/24', 'off; the ranges are kept');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :'tx' AND action = 'organization.ip_allowlist_disabled_by_platform' AND details->>'reason' = 'Admins locked out after an office move')::int, 1, 'the company''s log says so, with the reason');
SELECT pg_temp.assert_eq((SELECT count(*) FROM platform_audit_events WHERE action = 'platform.ip_allowlist_disabled' AND target_tenant_id = :'tx')::int, 1, 'the platform log too');
SELECT pg_temp.assert_eq((SELECT (value->>'enabled') FROM policy_setting_versions WHERE tenant_id = :'tx' AND area = 'ip_allowlist' ORDER BY version DESC LIMIT 1), 'false', 'a version of the change');
