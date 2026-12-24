-- KL-116 (IMP-389; migration 00242): app.admin_second_admin_status, the company's view of its
-- second-administrator request (design 04-06): whether the caller may file one now, and the latest
-- request's state, for the company's active admin-equivalent users only, never the recipient's
-- email. The setup is 27_second_admin.sql's: Kappa (Kim, its only admin, and an employee) and
-- Lambda (Lee).
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set P1 '00000000-0000-7000-8000-000000000801'
\set P2 '00000000-0000-7000-8000-000000000802'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('invitation_max_seconds', 604800, current_date, 'synthetic test value'),
  ('second_admin_invitation_seconds', 259200, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES
  (:'P1', 'ops1@acube.example', 'Ops one', 'active'), (:'P2', 'ops2@acube.example', 'Ops two', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'P1', sha256(convert_to(repeat('9b', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL),
  (:'P2', sha256(convert_to(repeat('9c', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Kappa', NULL, 'kappa', 'KAP', 'Asia/Kolkata', 'kim@kappa.example', 'Kim K') AS tk \gset
SELECT app.platform_create_tenant(repeat('9a', 32), 'Lambda', NULL, 'lambda', 'LAM', 'Asia/Kolkata', 'lee@lambda.example', 'Lee L') AS tl \gset
RESET ROLE;
SELECT first_admin_user_id AS kim FROM tenants WHERE id = :'tk' \gset
SELECT first_admin_user_id AS lee FROM tenants WHERE id = :'tl' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c1', 32), 'UTF8')) WHERE user_id = :'kim';
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c2', 32), 'UTF8')) WHERE user_id = :'lee';
SET ROLE acube_auth;
SELECT (app.auth_accept_invitation(repeat('c1', 32), :hash1, NULL, NULL) IS NOT NULL)
   AND (app.auth_accept_invitation(repeat('c2', 32), :hash1, NULL, NULL) IS NOT NULL) AS acc0 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'acc0'::text, 't', 'both first admins active');
-- An employee of Kappa without admin rights.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000811', :'tk', 'emp@kappa.example', 'Emp', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
  SELECT :'tk', '00000000-0000-7000-8000-000000000811', r.id, true, :'kim' FROM roles r WHERE r.tenant_id = :'tk' AND r.key = 'employee';
-- Sessions: d1 Kim (verified), d2 Lee (verified), d3 Kim (unverified), d4 the employee (verified).
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tk', :'kim', sha256(convert_to(repeat('d1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tl', :'lee', sha256(convert_to(repeat('d2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tk', :'kim', sha256(convert_to(repeat('d3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL),
  (:'tk', '00000000-0000-7000-8000-000000000811', sha256(convert_to(repeat('d4', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());


INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('second_admin_request_seconds', 1, current_date, 'synthetic test value');

-- Only the company's administrators may read it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d4', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT * FROM app.admin_second_admin_status()$$, 'ACB04', 'an employee may not read it');
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(grantee, ',' ORDER BY grantee) FROM information_schema.routine_privileges
   WHERE routine_schema = 'app' AND routine_name = 'admin_second_admin_status'), 'acube_app,acube_owner', 'only the API role may call it');

-- No request yet: Kim may file one.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq((SELECT available::text || '|' || coalesce(status, '-') || '|' || (request_id IS NULL)::text FROM app.admin_second_admin_status()),
  'true|-|true', 'no request: available');
SELECT app.admin_request_second_admin('sam@kappa.example', 'Sam S') AS rq1 \gset
SELECT pg_temp.assert_eq((SELECT available::text || '|' || status || '|' || recipient_name || '|' || requested_by_name || '|' || (request_id = :'rq1')::text
   FROM app.admin_second_admin_status()), 'false|open|Sam S|Kim K|true', 'an open request: not available, with names and no email');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.routines r JOIN information_schema.parameters p
   ON p.specific_schema = r.specific_schema AND p.specific_name = r.specific_name
   WHERE r.routine_schema = 'app' AND r.routine_name = 'admin_second_admin_status' AND p.parameter_name ILIKE '%email%'), 0::bigint, 'no email column');

-- Past its expiry, an open request reads as expired and a new one may be filed.
SELECT pg_sleep(1.2);
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq((SELECT available::text || '|' || status FROM app.admin_second_admin_status()), 'true|expired', 'expired: available again');
COMMIT;
UPDATE app.security_parameters SET value = 604800 WHERE key = 'second_admin_request_seconds';

-- Cancelled.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT app.admin_request_second_admin('sam@kappa.example', 'Sam S') AS rq2 \gset
SELECT app.admin_cancel_second_admin_request();
SELECT pg_temp.assert_eq((SELECT available::text || '|' || status || '|' || (closed_at IS NOT NULL)::text FROM app.admin_second_admin_status()),
  'true|cancelled|true', 'cancelled: available again');
SELECT app.admin_request_second_admin('sam@kappa.example', 'Sam S') AS rq3 \gset
COMMIT;

-- Fulfilled by the platform: waiting for the recipient, with the invitation's expiry.
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq3');
SELECT pg_temp.assert_fails($$SELECT * FROM app.admin_second_admin_status()$$, '42501', 'the platform role may not call it');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq((SELECT available::text || '|' || status || '|' || (fulfilled_at IS NOT NULL)::text || '|'
     || (invitation_expires_at > now() + interval '71 hours')::text FROM app.admin_second_admin_status()),
  'false|fulfilled|true|true', 'fulfilled: waiting, the invitation''s 72 hours shown');
COMMIT;

-- Another company sees nothing of it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.assert_eq((SELECT available::text || '|' || (request_id IS NULL)::text FROM app.admin_second_admin_status()), 'true|true', 'Lambda sees no Kappa request');
COMMIT;

-- The invitation expires: the request is void and reads as invitation_expired.
SELECT app.void_second_admin_request(:'rq3', 'invitation_expired');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq((SELECT available::text || '|' || status FROM app.admin_second_admin_status()), 'true|invitation_expired', 'invitation expired: available again');
COMMIT;

-- Cancelled after fulfilment (00111 D-07 (5)): void with cause cancelled, read as cancelled.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT app.admin_request_second_admin('tia@kappa.example', 'Tia T') AS rq4 \gset
COMMIT;
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq4');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT app.admin_cancel_second_admin_request();
SELECT pg_temp.assert_eq((SELECT available::text || '|' || status || '|' || (request_id = :'rq4')::text FROM app.admin_second_admin_status()),
  'true|cancelled|true', 'cancelled after fulfilment: cancelled, available again');
COMMIT;
