-- D-52 (ADM-004; IMP-393; migration 00244): the company's IP allow-list for sign-in. Off by default.
-- An org admin edits the ranges; turning it on files a request that a second org admin approves.
-- A change that would leave the caller's own address outside the list is refused unless they accept
-- it. While it is on, a new web session from an address outside every range is refused (ACB15); a
-- report delivery session and the platform are not affected. The area is versioned and lockable.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
\set ops '00000000-0000-7000-8000-000000001001'
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'ops', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'ops', sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('a1', 32), 'Phi', NULL, 'phi', 'PHI', 'Asia/Kolkata', 'g1@phi.example', 'G one') AS tx \gset
RESET ROLE;
\set g1 '00000000-0000-7000-8000-000000001011'
\set g2 '00000000-0000-7000-8000-000000001012'
\set p1 '00000000-0000-7000-8000-000000001022'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'g1', :'tx', 'g1x@phi.example', 'G one', 'active'),
  (:'g2', :'tx', 'g2@phi.example', 'G two', 'active'),
  (:'p1', :'tx', 'p1@phi.example', 'P one', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'g1' FROM (VALUES (:'g1'), (:'g2')) v (u)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = 'org_admin';
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.k, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'g1', 'b1'), (:'g2', 'b2'), (:'p1', 'b4')) v (u, k);

CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;
CREATE FUNCTION pg_temp.ip(p_addr inet) RETURNS text LANGUAGE sql AS $$
  SELECT enabled || '|' || array_to_string(ranges, ',') || '|' || caller_allowed || '|' || coalesce(request_status, '-') || '|' || coalesce(array_to_string(request_ranges, ','), '-')
         || '|' || coalesce(requested_by_me::text, '-') || '|' || second_admin_available
    FROM app.admin_ip_allowlist(p_addr)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.ip(inet) TO acube_app;
CREATE FUNCTION pg_temp.rev() RETURNS integer LANGUAGE sql AS $$
  SELECT revision FROM app.admin_ip_allowlist(NULL)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.rev() TO acube_app;
CREATE FUNCTION pg_temp.req() RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM public.ip_allowlist_requests ORDER BY id DESC LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION pg_temp.req() TO acube_app;
-- A new web session for p1 from an address (as sign-in writes one).
CREATE FUNCTION pg_temp.web(p_addr inet, p_purpose text DEFAULT 'web') RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO public.sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, ip, purpose)
  SELECT u.tenant_id, u.id, sha256(gen_random_uuid()::text::bytea), now() + interval '1 hour', now() + interval '2 hours', p_addr, p_purpose
    FROM public.users u WHERE u.id = '00000000-0000-7000-8000-000000001022'
$$;

SELECT pg_temp.assert_eq((SELECT string_agg(grantee, ',' ORDER BY grantee) FROM information_schema.routine_privileges
   WHERE routine_schema = 'app' AND routine_name = 'admin_set_ip_allowlist'), 'acube_app,acube_owner', 'only the API role may change it');
SELECT pg_temp.assert_eq((SELECT has_table_privilege('acube_app', 'public.ip_allowlists', 'UPDATE')), false, 'no direct writes');

-- Off by default, and sessions start from anywhere.
SELECT pg_temp.web('203.0.113.9');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ip('198.51.100.7'), 'false||true|-|-|-|true', 'off by default; g2 can approve');
-- Ranges may be edited while off; they apply at once.
SELECT pg_temp.res(app.admin_set_ip_allowlist('{198.51.100.0/24}', false, 1, '198.51.100.7', false)) AS s1 \gset
SELECT pg_temp.assert_eq(:'s1'::text, 'done/-', 'ranges saved while off');
SELECT pg_temp.assert_fails($q$SELECT app.admin_set_ip_allowlist('{198.51.100.0/24}', false, 1, '198.51.100.7', false)$q$, 'ACB06', 'a stale revision is refused');
SELECT pg_temp.assert_fails($q$SELECT app.admin_set_ip_allowlist('{}', true, 2, '198.51.100.7', false)$q$, '22023', 'on needs at least one range');
-- Turning it on from outside the ranges warns first.
SELECT pg_temp.res(app.admin_set_ip_allowlist('{198.51.100.0/24}', true, 2, '192.0.2.1', false)) AS s2 \gset
SELECT pg_temp.assert_eq(:'s2'::text, 'conflict/would_lock_you_out', 'the caller''s address is outside');
-- From inside: a request for a second admin.
SELECT pg_temp.res(app.admin_set_ip_allowlist('{198.51.100.0/24,2001:db8::/32}', true, 2, '198.51.100.7', false)) AS s3 \gset
SELECT pg_temp.assert_eq(:'s3'::text, 'pending/-', 'turning it on waits for a second admin');
SELECT pg_temp.assert_eq(pg_temp.ip('198.51.100.7'), 'false|198.51.100.0/24|true|open|198.51.100.0/24,2001:db8::/32|true|true', 'still off, the request open');
SELECT pg_temp.res(app.admin_set_ip_allowlist('{198.51.100.0/24}', true, 2, '198.51.100.7', false)) AS s4 \gset
SELECT pg_temp.assert_eq(:'s4'::text, 'conflict/request_open', 'one open request at a time');
-- The requester cannot approve their own request.
SELECT pg_temp.res(app.admin_decide_ip_allowlist_request(pg_temp.req(), true, '198.51.100.7', false)) AS d0 \gset
SELECT pg_temp.assert_eq(:'d0'::text, 'conflict/own_request', 'not one''s own');
COMMIT;

-- p1 (no role) can neither read nor change it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b4', 32)) \gset
SELECT pg_temp.assert_fails($q$SELECT * FROM app.admin_ip_allowlist(NULL)$q$, 'ACB04', 'no read without the permission');
SELECT pg_temp.assert_fails($q$SELECT app.admin_set_ip_allowlist('{10.0.0.0/8}', false, 2, NULL, false)$q$, 'ACB04', 'no change without being an org admin');
COMMIT;

-- g2 approves from outside the ranges: warned, then accepts.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ip('192.0.2.50'), 'false|198.51.100.0/24|false|open|198.51.100.0/24,2001:db8::/32|false|true', 'g2 sees g1''s request');
SELECT pg_temp.res(app.admin_decide_ip_allowlist_request(pg_temp.req(), true, '192.0.2.50', false)) AS d1 \gset
SELECT pg_temp.assert_eq(:'d1'::text, 'conflict/would_lock_you_out', 'the approver is warned too');
SELECT pg_temp.res(app.admin_decide_ip_allowlist_request(pg_temp.req(), true, '192.0.2.50', true)) AS d2 \gset
SELECT pg_temp.assert_eq(:'d2'::text, 'done/-', 'approved');
SELECT pg_temp.assert_eq(pg_temp.ip('2001:db8::5'), 'true|198.51.100.0/24,2001:db8::/32|true|approved|198.51.100.0/24,2001:db8::/32|false|true', 'on, with the requested ranges');
SELECT pg_temp.res(app.admin_decide_ip_allowlist_request(pg_temp.req(), false, NULL, false)) AS d3 \gset
SELECT pg_temp.assert_eq(:'d3'::text, 'conflict/already_decided', 'decided once');
COMMIT;

-- Enforcement: new web sessions only from a listed address; delivery sessions and old ones untouched.
SELECT pg_temp.web('198.51.100.20');
SELECT pg_temp.web('2001:db8:1::9');
SELECT pg_temp.assert_fails($q$SELECT pg_temp.web('203.0.113.9')$q$, 'ACB15', 'outside every range: refused');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq(app.auth_ip_allowed(:'p1', '203.0.113.9') || '|' || app.auth_ip_allowed(:'p1', '198.51.100.4') || '|' || app.auth_ip_allowed(:'p1', NULL),
  'false|true|false', 'the sign-in check agrees with the guard');
RESET ROLE;
SELECT pg_temp.assert_fails($q$SELECT pg_temp.web(NULL)$q$, 'ACB15', 'an unknown address is refused');
SELECT pg_temp.web('203.0.113.9', 'report_delivery');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :'p1' AND ip = '203.0.113.9' AND purpose = 'web')::int, 1, 'the session from before stays');

-- Narrowing or turning it off applies at once (no second approval), with the same warning.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_set_ip_allowlist('{2001:db8::/32}', true, pg_temp.rev(), '198.51.100.7', false)) AS s5 \gset
SELECT pg_temp.assert_eq(:'s5'::text, 'conflict/would_lock_you_out', 'removing one''s own range warns');
SELECT pg_temp.res(app.admin_set_ip_allowlist('{2001:db8::/32}', true, pg_temp.rev(), '198.51.100.7', true)) AS s6 \gset
SELECT pg_temp.assert_eq(:'s6'::text, 'done/-', 'accepted: applied at once while on');
SELECT pg_temp.res(app.admin_set_ip_allowlist('{2001:db8::/32}', false, pg_temp.rev(), '198.51.100.7', false)) AS s7 \gset
SELECT pg_temp.assert_eq(:'s7'::text, 'done/-', 'turned off at once');
COMMIT;
SELECT pg_temp.web('203.0.113.10');

-- A request may be cancelled, and expires unanswered.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_set_ip_allowlist('{2001:db8::/32}', true, pg_temp.rev(), '2001:db8::1', false)) AS s8 \gset
SELECT pg_temp.res(app.admin_cancel_ip_allowlist_request(pg_temp.req())) AS c1 \gset
SELECT pg_temp.assert_eq(:'c1'::text, 'done/-', 'cancelled by the requester');
SELECT pg_temp.assert_eq(pg_temp.ip('2001:db8::1'), 'false|2001:db8::/32|true|cancelled|2001:db8::/32|true|true', 'cancelled');
SELECT pg_temp.res(app.admin_set_ip_allowlist('{2001:db8::/32}', true, pg_temp.rev(), '2001:db8::1', false)) AS s9 \gset
COMMIT;
UPDATE ip_allowlist_requests SET expires_at = now() - interval '1 second', created_at = now() - interval '4 days' WHERE id = pg_temp.req();
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_eq(split_part(pg_temp.ip(NULL), '|', 4), 'expired', 'unanswered past its expiry');
SELECT pg_temp.res(app.admin_decide_ip_allowlist_request(pg_temp.req(), true, '2001:db8::1', false)) AS d4 \gset
SELECT pg_temp.assert_eq(:'d4'::text, 'conflict/already_decided', 'an expired request cannot be approved');
COMMIT;

-- Versioned (IMP-152): each applied change is a version; a lock stops changes.
-- The narrowing and the turning off were one transaction, so they are one version (the deferred
-- version trigger records a transaction's end state).
SELECT pg_temp.assert_eq((SELECT string_agg(version || ':' || (value->>'enabled') || ':' || jsonb_array_length(value->'ranges'), ',' ORDER BY version)
   FROM policy_setting_versions WHERE tenant_id = :'tx' AND area = 'ip_allowlist'), '1:false:0,2:false:1,3:true:2,4:false:1', 'baseline, ranges, on, then narrowed and off');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT app.lock_policy_setting('ip_allowlist', 'Network review in progress');
SELECT pg_temp.assert_fails($q$SELECT app.admin_set_ip_allowlist('{10.0.0.0/8}', false, pg_temp.rev(), NULL, false)$q$, 'ACB11', 'locked');
COMMIT;

-- Audited.
SELECT pg_temp.assert_eq((SELECT string_agg(action || ':' || n, ',' ORDER BY action) FROM (SELECT action, count(*) n FROM audit_events WHERE tenant_id = :'tx' AND action LIKE 'organization.ip_allowlist%' GROUP BY action) x),
  'organization.ip_allowlist_approved:1,organization.ip_allowlist_cancelled:1,organization.ip_allowlist_requested:3,organization.ip_allowlist_updated:3',
  'every step is audited');

-- A refused sign-in is recorded after the rollback by the unauthenticated recorder.
SET ROLE acube_auth;
SELECT app.auth_record_unauthenticated_event('auth.sign_in_network_refused', :'p1', 'req-1');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :'tx' AND action = 'auth.sign_in_network_refused' AND entity_id = :'p1')::int, 1, 'the refusal is recorded');
