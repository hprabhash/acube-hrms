-- Prompt 06 migration 00009, unit D8b: company suspension requests (design v16 section 11.17
-- "Company suspension requests", owner decision 2026-12-07; r5 D.3 #37-#40, the platform log
-- #3-#4 and pairs, D.8, E.2 #11; decision IMP-027).
-- * Filing: an active admin-equivalent requester with a verified session, in the target's
--   restricted set, when no eligible containment approver exists and no request is open; two
--   reason codes only. Audited; every active admin except the target is notified.
-- * The target never sees a request (no table access, its audit rows hidden, no notification)
--   and cannot cancel one. The requester or another restricted-set member may cancel.
-- * The platform sees company, name, reason code, time and status only. Actioning re-checks
--   eligibility under the lock and either suspends the company (the D8a behaviour) or dismisses
--   the request as no_longer_eligible; dismissing records the platform admin. Losing or repeated
--   decisions change nothing (already_decided).
-- * Request rows are immutable apart from the one allowed transition.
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

-- ---------------------------------------------------------------------------
-- Filing
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, %L)', :'x1', 'because'), '22023', 'an unknown reason code');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, NULL)', :'x1'), '22023', 'no reason code');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, %L)', :'p1', 'other'), 'ACB04', 'the requester is not in the target''s restricted set (no approver is eligible either)');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, %L)', '00000000-0000-7000-8000-00000000ffff', 'other'), 'ACB04', 'an unknown target');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b5', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, %L)', :'x1', 'other'), 'ACB04', 'an unverified session');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b6', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, %L)', :'x1', 'other'), 'ACB04', 'a restricted requester who is not admin-equivalent');
COMMIT;
-- While g3 is active, g3 could approve containment: no request may be filed.
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :'g3';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, %L)', :'x1', 'other'), 'ACB04', 'an eligible containment approver exists');
COMMIT;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :'g3';
SELECT pg_temp.assert_eq(pg_temp.st() || ' ' || (SELECT count(*) FROM audit_events WHERE tenant_id = :'tx' AND action LIKE 'company\_suspension.%')
                         || ' ' || (SELECT count(*) FROM notifications WHERE tenant_id = :'tx'), '- 0 0', 'refusals write nothing');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', :H)) AS f1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'f1'::text || ' ' || (SELECT requested_by || ' ' || target_user_id || ' ' || reason_code || ' ' || status || ' ' || (decided_at IS NULL)
                                               FROM company_suspension_requests),
  'pending/- ' || :'g1' || ' ' || :'x1' || ' hostile_or_compromised_account open true', 'a request is filed');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id || ' ' || entity_type || ' ' || entity_id || ' ' || (details ->> 'request_id') || ' ' || (details ->> 'reason_code')
                            FROM audit_events WHERE tenant_id = :'tx' AND action = 'company_suspension.requested'),
  'user ' || :'g1' || ' user ' || :'x1' || ' ' || pg_temp.req(1) || ' hostile_or_compromised_account', 'company_suspension.requested: requester, target, reason code');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || n.notification_type, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.tenant_id = :'tx'),
  'G one:security.suspension_requested,G two:security.suspension_requested', 'every active admin except the target is notified');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_company_suspension(%L, %L)', :'x1', 'other'), 'ACB04', 'one open request per company');
COMMIT;
SELECT pg_temp.assert_fails(format('INSERT INTO company_suspension_requests (tenant_id, requested_by, target_user_id, reason_code) VALUES (%L, %L, %L, %L)', :'tx', :'g2', :'x1', 'other'),
  '23505', 'the partial unique index allows one open request');

-- ---------------------------------------------------------------------------
-- The target sees nothing
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b3', 32)) \gset
SELECT pg_temp.assert_fails('SELECT count(*) FROM company_suspension_requests', '42501', 'no tenant listing of requests');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action LIKE 'company\_suspension.%'), 0::bigint, 'the target reads no request audit row');
SELECT pg_temp.assert_fails(format('SELECT app.admin_cancel_company_suspension_request(%L)', pg_temp.req(1)), 'ACB04', 'the target cannot cancel');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action LIKE 'company\_suspension.%'), 1::bigint, 'another admin reads it');
COMMIT;

-- ---------------------------------------------------------------------------
-- Cancelling
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b4', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_cancel_company_suspension_request(%L)', pg_temp.req(1)), 'ACB04', 'someone outside the restricted set cannot cancel');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_cancel_company_suspension_request(%L)', '00000000-0000-7000-8000-00000000ffff'), 'ACB04', 'an unknown request');
SELECT pg_temp.res(app.admin_cancel_company_suspension_request(pg_temp.req(1))) AS c1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c1'::text || ' ' || pg_temp.st() || ' ' || (SELECT (decided_at IS NOT NULL) || ' ' || (decided_by_platform_user IS NULL) FROM company_suspension_requests)
                         || ' ' || (SELECT actor_user_id || ' ' || (details ->> 'request_id') FROM audit_events WHERE action = 'company_suspension.cancelled'),
  'done/- cancelled true true ' || :'g2' || ' ' || pg_temp.req(1), 'another restricted-set member cancels; audited');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_cancel_company_suspension_request(pg_temp.req(1))) AS c2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c2'::text || ' ' || (SELECT count(*) FROM audit_events WHERE action = 'company_suspension.cancelled'), 'conflict/already_decided 1',
  'a repeated decision changes nothing');

-- ---------------------------------------------------------------------------
-- The platform: listing and dismissing
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', 'other')) AS f2 \gset
COMMIT;
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_suspension_requests(repeat('a2', 32), NULL, 50)), 0::bigint, 'an unverified platform session lists nothing');
SELECT pg_temp.assert_eq((SELECT string_agg(r::text, ';' ORDER BY r.request_id) FROM app.platform_list_suspension_requests(repeat('a1', 32), NULL, 50) r),
  '(' || pg_temp.req(1) || ',' || :'tx' || ',Phi,hostile_or_compromised_account,"' || pg_temp.req_at(1) || '",cancelled);('
      || pg_temp.req(2) || ',' || :'tx' || ',Phi,other,"' || pg_temp.req_at(2) || '",open)',
  'the platform sees company, name, reason code, time and status only');
SELECT pg_temp.assert_fails(format('SELECT app.platform_dismiss_suspension_request(repeat(%L, 32), %L)', 'a2', pg_temp.req(2)), 'ACB04', 'dismiss: an unverified platform session');
SELECT pg_temp.assert_fails(format('SELECT app.platform_dismiss_suspension_request(repeat(%L, 32), %L)', 'a1', '00000000-0000-7000-8000-00000000ffff'), 'ACB04', 'dismiss: an unknown request');
SELECT pg_temp.res(app.platform_dismiss_suspension_request(repeat('a1', 32), pg_temp.req(2))) AS d1 \gset
SELECT pg_temp.res(app.platform_dismiss_suspension_request(repeat('a1', 32), pg_temp.req(2))) AS d2 \gset
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(2))) AS d3 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'d1'::text || ' ' || :'d2' || ' ' || :'d3' || ' ' || pg_temp.st() || ' ' || (SELECT decided_by_platform_user FROM company_suspension_requests WHERE id = pg_temp.req(2)),
  'done/- conflict/already_decided conflict/already_decided cancelled,dismissed ' || :'ops', 'the platform dismisses; later decisions change nothing');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || coalesce(actor_user_id::text, '-') || ' ' || entity_id || ' ' || (details ->> 'outcome') || ' ' || (details ->> 'platform_admin_id')
                            FROM audit_events WHERE action = 'company_suspension.dismissed'),
  'platform - ' || :'x1' || ' dismissed ' || :'ops', 'company_suspension.dismissed names the platform admin in details');
SELECT pg_temp.assert_eq((SELECT platform_user_id || ' ' || target_tenant_id || ' ' || details::text FROM platform_audit_events WHERE action = 'platform.suspension_request_dismissed'),
  :'ops' || ' ' || :'tx' || ' {"outcome": "dismissed", "request_id": "' || pg_temp.req(2) || '", "reason_code": "other"}', 'the platform row: request, reason code, outcome; no user');
SELECT pg_temp.assert_eq((SELECT status FROM tenants WHERE id = :'tx'), 'active', 'dismissal suspends nothing');

-- ---------------------------------------------------------------------------
-- Actioning: no longer eligible
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', :H)) AS f3 \gset
COMMIT;
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :'g3';
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(3))) AS e1 \gset
RESET ROLE;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :'g3';
SELECT pg_temp.assert_eq(:'e1'::text || ' ' || pg_temp.st() || ' ' || (SELECT status FROM tenants WHERE id = :'tx')
                         || ' ' || (SELECT coalesce(decided_by_platform_user::text, '-') FROM company_suspension_requests WHERE id = pg_temp.req(3)),
  'conflict/no_longer_eligible cancelled,dismissed,dismissed active -', 'an approver appeared: dismissed as no_longer_eligible; nothing suspended');
SELECT pg_temp.assert_eq((SELECT (details ->> 'outcome') || ' ' || coalesce(details ->> 'platform_admin_id', 'null') FROM audit_events
                            WHERE action = 'company_suspension.dismissed' AND details ->> 'request_id' = pg_temp.req(3)::text),
  'no_longer_eligible null', 'the system outcome names no platform admin');
SELECT pg_temp.assert_eq((SELECT details ->> 'outcome' FROM platform_audit_events WHERE action = 'platform.suspension_request_dismissed' AND details ->> 'request_id' = pg_temp.req(3)::text),
  'no_longer_eligible', 'the platform row records no_longer_eligible');

-- The company was suspended by other means after the request was filed.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', :H)) AS f4 \gset
COMMIT;
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_suspend_tenant(repeat('a1', 32), :'tx', 'Direct.')) AS su1 \gset
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(4))) AS e2 \gset
SELECT pg_temp.res(app.platform_reactivate_tenant(repeat('a1', 32), :'tx', 'Back.')) AS ra1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'su1'::text || ' ' || :'e2' || ' ' || :'ra1' || ' ' || pg_temp.st(),
  'done/- conflict/no_longer_eligible done/- cancelled,dismissed,dismissed,dismissed', 'an already suspended company: no_longer_eligible');
UPDATE sessions SET revoked_at = NULL WHERE tenant_id = :'tx';

-- ---------------------------------------------------------------------------
-- Actioning: the company is suspended
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', 'other')) AS f5 \gset
COMMIT;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_action_suspension_request(repeat(%L, 32), %L)', 'a2', pg_temp.req(5)), 'ACB04', 'action: an unverified platform session');
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(5))) AS e3 \gset
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(5))) AS e4 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'e3'::text || ' ' || :'e4' || ' ' || (SELECT status FROM company_suspension_requests WHERE id = pg_temp.req(5))
                         || ' ' || (SELECT decided_by_platform_user FROM company_suspension_requests WHERE id = pg_temp.req(5))
                         || ' ' || (SELECT status FROM tenants WHERE id = :'tx') || ' ' || (SELECT count(*) FROM sessions WHERE tenant_id = :'tx' AND revoked_at IS NULL),
  'done/- conflict/already_decided actioned ' || :'ops' || ' suspended 0', 'actioning suspends the company with the D8a behaviour');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || entity_id || ' ' || (details ->> 'request_id') || ' ' || (details ->> 'platform_admin_id') FROM audit_events WHERE action = 'company_suspension.actioned'),
  'platform ' || :'x1' || ' ' || pg_temp.req(5) || ' ' || :'ops', 'company_suspension.actioned');
SELECT pg_temp.assert_eq((SELECT details::text FROM platform_audit_events WHERE action = 'platform.suspension_request_actioned'),
  '{"outcome": "actioned", "request_id": "' || pg_temp.req(5) || '", "reason_code": "other"}', 'platform.suspension_request_actioned');
SELECT pg_temp.assert_eq((SELECT (details ->> 'request_id') || ' ' || (details ->> 'outcome') FROM platform_audit_events WHERE action = 'platform.tenant_suspended' AND details ? 'request_id'),
  pg_temp.req(5) || ' suspended', 'platform.tenant_suspended names the request');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'x1'), 0::bigint, 'the target was never notified of anything');
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_reactivate_tenant(repeat('a1', 32), :'tx', 'Back.')) AS ra2 \gset
RESET ROLE;
UPDATE sessions SET revoked_at = NULL WHERE tenant_id = :'tx';

-- The requester is no longer in the target's restricted set.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', 'other')) AS f6 \gset
COMMIT;
BEGIN; SET LOCAL session_replication_role = replica;
DELETE FROM recovery_restrictions WHERE id = '00000000-0000-7000-8000-000000001031';
COMMIT;
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(6))) AS e6 \gset
RESET ROLE;
INSERT INTO recovery_restrictions (id, tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
VALUES ('00000000-0000-7000-8000-000000001031', :'tx', :'x1', :'g1', 'reactivate', 0);
SELECT pg_temp.assert_eq(:'e6'::text || ' ' || (SELECT status FROM tenants WHERE id = :'tx'), 'conflict/no_longer_eligible active', 'a requester no longer restricted: no_longer_eligible');

-- The requester is no longer active.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_request_company_suspension(:'x1', 'other')) AS f7 \gset
COMMIT;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :'g1';
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_action_suspension_request(repeat('a1', 32), pg_temp.req(7))) AS e5 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'e5'::text || ' ' || (SELECT status FROM tenants WHERE id = :'tx'), 'conflict/no_longer_eligible active', 'an inactive requester: no_longer_eligible');

-- ---------------------------------------------------------------------------
-- Rows are immutable apart from the one transition; roles
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_fails(format('UPDATE company_suspension_requests SET reason_code = %L WHERE id = %L', 'other', pg_temp.req(5)), 'ACB05', 'a decided row cannot change');
SELECT pg_temp.assert_fails(format('UPDATE company_suspension_requests SET status = %L WHERE id = %L', 'open', pg_temp.req(5)), 'ACB05', 'no transition back to open');
SELECT pg_temp.assert_fails(format('DELETE FROM company_suspension_requests WHERE id = %L', pg_temp.req(5)), 'ACB05', 'rows are never deleted');
INSERT INTO company_suspension_requests (id, tenant_id, requested_by, target_user_id, reason_code)
VALUES ('00000000-0000-7000-8000-000000001099', :'tx', :'g2', :'x1', 'other');
SELECT pg_temp.assert_fails('UPDATE company_suspension_requests SET status = ''cancelled'', decided_at = now(), target_user_id = ''' || :'g2' || ''' WHERE id = ''00000000-0000-7000-8000-000000001099''', 'ACB05', 'the target never changes');
SELECT pg_temp.assert_fails('UPDATE company_suspension_requests SET status = ''cancelled'', decided_at = now(), reason_code = ''hostile_or_compromised_account'' WHERE id = ''00000000-0000-7000-8000-000000001099''', 'ACB05', 'the reason code never changes');
SELECT pg_temp.assert_fails('UPDATE company_suspension_requests SET status = ''cancelled'', decided_at = now(), requested_by = ''' || :'g1' || ''' WHERE id = ''00000000-0000-7000-8000-000000001099''', 'ACB05', 'the requester never changes');
SELECT pg_temp.assert_fails('UPDATE company_suspension_requests SET status = ''cancelled'', decided_at = now(), created_at = now() - interval ''1 day'' WHERE id = ''00000000-0000-7000-8000-000000001099''', 'ACB05', 'the request time never changes');
SELECT pg_temp.assert_fails('UPDATE company_suspension_requests SET status = ''cancelled'', decided_at = now() - interval ''1 day'' WHERE id = ''00000000-0000-7000-8000-000000001099''', 'ACB05',
  'the transition is stamped with the transaction time (CX-D8b-1)');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000001002', 'ops2@acube.example', 'Ops two', 'disabled');
SELECT pg_temp.assert_fails('UPDATE company_suspension_requests SET status = ''dismissed'', decided_at = now(), decided_by_platform_user = ''00000000-0000-7000-8000-000000001002'' WHERE id = ''00000000-0000-7000-8000-000000001099''', 'ACB05',
  'a named platform admin must be active (CX-D8b-1)');
SELECT pg_temp.assert_fails('UPDATE company_suspension_requests SET status = ''actioned'', decided_at = now() WHERE id = ''00000000-0000-7000-8000-000000001099''', '23514',
  'actioned always names the platform admin');
SELECT pg_temp.assert_fails('SET ROLE acube_app; SELECT app.platform_dismiss_suspension_request(repeat(''a1'', 32), ''00000000-0000-7000-8000-000000001099'')', '42501', 'acube_app cannot decide');
RESET ROLE;
SELECT pg_temp.assert_fails('SET ROLE acube_platform; SELECT app.admin_request_company_suspension(''' || :'x1' || ''', ''other'')', '42501', 'acube_platform cannot file');
RESET ROLE;
