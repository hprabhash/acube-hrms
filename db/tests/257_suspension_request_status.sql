-- KL-116 part 2 (IMP-391; migration 00243): app.admin_company_suspension_status, what a person's
-- page shows about company suspension requests concerning them (design 04-07): to the person's
-- restricted set or the filer only, whether one may be filed now, whether another is open, and the
-- latest one; the same empty row for anyone else, the person included. The setup is
-- 35_suspension_requests.sql's: in Phi, x1 was recovered by g1, g2 and q1 (q1 not an admin), p1 by
-- g2 and x1; g3 (an admin) is disabled, so no containment approver is eligible for x1.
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
\set g1 '00000000-0000-7000-8000-000000001011'
\set g2 '00000000-0000-7000-8000-000000001012'
\set g3 '00000000-0000-7000-8000-000000001013'
\set x1 '00000000-0000-7000-8000-000000001021'
\set p1 '00000000-0000-7000-8000-000000001022'
\set q1 '00000000-0000-7000-8000-000000001023'
-- The invited first admin is replaced by fixed accounts: g1, g2, the target x1 (all admins),
-- g3 (an admin, disabled for now), p1 and q1 (no role).
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  (:'g1', :'tx', 'g1x@phi.example', 'G one', 'active', NULL),
  (:'g2', :'tx', 'g2@phi.example', 'G two', 'active', NULL),
  (:'g3', :'tx', 'g3@phi.example', 'G three', 'disabled', now()),
  (:'x1', :'tx', 'x1@phi.example', 'X one', 'active', NULL),
  (:'p1', :'tx', 'p1@phi.example', 'P one', 'active', NULL),
  (:'q1', :'tx', 'q1@phi.example', 'Q one', 'active', NULL);
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'g1' FROM (VALUES (:'g1'), (:'g2'), (:'g3'), (:'x1')) v (u)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = 'org_admin';
-- x1 was recovered by g1, g2 and q1 (q1 is not an admin): all are in x1's restricted set.
-- p1 was recovered by g2 and x1, not by g1: for g1 no approver is eligible for p1 either.
INSERT INTO recovery_restrictions (id, tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT v.id::uuid, :'tx', v.t::uuid, v.a::uuid, 'reactivate', 0
  FROM (VALUES ('00000000-0000-7000-8000-000000001031', :'x1', :'g1'), ('00000000-0000-7000-8000-000000001032', :'x1', :'g2'),
               ('00000000-0000-7000-8000-000000001033', :'x1', :'q1'), ('00000000-0000-7000-8000-000000001034', :'p1', :'g2'),
               ('00000000-0000-7000-8000-000000001035', :'p1', :'x1')) v (id, t, a);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.k, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', CASE WHEN v.k = 'b5' THEN NULL ELSE now() END
  FROM (VALUES (:'g1', 'b1'), (:'g2', 'b2'), (:'x1', 'b3'), (:'p1', 'b4'), (:'g1', 'b5'), (:'q1', 'b6')) v (u, k);

CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app, acube_platform;
-- Test-only lookups, usable under the application roles (which cannot read the table).
CREATE FUNCTION pg_temp.req(p_n integer) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM public.company_suspension_requests ORDER BY id OFFSET p_n - 1 LIMIT 1
$$;
CREATE FUNCTION pg_temp.req_at(p_n integer) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT created_at::text FROM public.company_suspension_requests ORDER BY id OFFSET p_n - 1 LIMIT 1
$$;
CREATE FUNCTION pg_temp.st() RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(status, ',' ORDER BY id), '-') FROM company_suspension_requests
$$;
\set H '''hostile_or_compromised_account'''
DELETE FROM notifications WHERE tenant_id = :'tx';

CREATE FUNCTION pg_temp.ss(p uuid) RETURNS text LANGUAGE sql AS $$
  SELECT available || '|' || other_open || '|' || coalesce(status, '-') || '|' || coalesce(reason_code, '-') FROM app.admin_company_suspension_status(p)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.ss(uuid) TO acube_app;
SELECT pg_temp.assert_eq((SELECT string_agg(grantee, ',' ORDER BY grantee) FROM information_schema.routine_privileges
   WHERE routine_schema = 'app' AND routine_name = 'admin_company_suspension_status'), 'acube_app,acube_owner', 'only the API role may call it');

-- Nothing filed. g1 may file about x1; the person, a non-admin and an admin outside x1's set see nothing.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'true|false|-|-', 'g1, in x1''s set with no eligible approver, may file');
SELECT pg_temp.assert_eq(pg_temp.ss(:'p1'), 'false|false|-|-', 'g1 is not in p1''s set: nothing');
SELECT pg_temp.assert_eq(pg_temp.ss(:'g1'), 'false|false|-|-', 'about oneself: nothing');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b6', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'false|false|-|-', 'q1 is in x1''s set but not an admin: nothing');
COMMIT;

-- g1 files about x1.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', :H)) AS f1 \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'false|false|open|hostile_or_compromised_account', 'the filer sees it open');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b3', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'false|false|-|-', 'the person never sees a request about them');
SELECT pg_temp.assert_eq(pg_temp.ss(:'p1'), 'false|true|-|-', 'x1, in p1''s set: another request is open, none about p1');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'false|false|open|hostile_or_compromised_account', 'another member of x1''s set sees it');
COMMIT;

-- Cancelled by the filer: may file again.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_cancel_company_suspension_request(pg_temp.req(1))) AS c1 \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'true|false|cancelled|hostile_or_compromised_account', 'cancelled: may file again');
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', 'other')) AS f2 \gset
COMMIT;

-- The platform dismisses it.
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_dismiss_suspension_request(repeat('a1', 32), pg_temp.req(2))) AS d1 \gset
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'true|false|dismissed|other', 'dismissed by the platform team');
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', :H)) AS f3 \gset
COMMIT;

-- Conditions change before the platform acts: dismissed as no longer eligible.
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :'g3';
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(3))) AS a1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'a1'::text, 'conflict/no_longer_eligible', 'the platform action finds an approver now');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.ss(:'x1'), 'false|false|no_longer_eligible|hostile_or_compromised_account', 'no longer eligible; an approver exists, so not available');
COMMIT;
