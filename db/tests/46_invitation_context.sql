-- S2 W9 migration 00016: app.auth_invitation_context gives acube_auth, for an open invitation
-- only (the conditions of find_open_invitation: invited user, active company, not accepted,
-- revoked or expired), the company's minimum password length and the invitee's email, so the
-- API can apply BR-SEC-001 before the first password is set. Red first: before 00016 the
-- function does not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set i1 '''00000000-0000-7000-8000-0000000009a1'''
\set i2 '''00000000-0000-7000-8000-0000000009a2'''
\set i3 '''00000000-0000-7000-8000-0000000009a3'''
\set i4 '''00000000-0000-7000-8000-0000000009a4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:i1, :A, 'invitee@tenant-a.example', 'Invitee A', 'invited'),
  (:i2, :A, 'expired@tenant-a.example', 'Expired A', 'invited'),
  (:i3, :A, 'revoked@tenant-a.example', 'Revoked A', 'invited'),
  (:i4, :A, 'accepted@tenant-a.example', 'Accepted A', 'active');
UPDATE organization_settings SET password_min_length = 14 WHERE tenant_id = :A;
INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, created_at, expires_at, accepted_at, revoked_at) VALUES
  (:A, :i1, app.token_hash(repeat('a', 64)), :a1, now(), now() + interval '1 day', NULL, NULL),
  (:A, :i2, app.token_hash(repeat('b', 64)), :a1, now() - interval '2 days', now() - interval '1 second', NULL, NULL),
  (:A, :i3, app.token_hash(repeat('c', 64)), :a1, now() - interval '1 hour', now() + interval '1 day', NULL, now()),
  (:A, :i4, app.token_hash(repeat('d', 64)), :a1, now() - interval '1 hour', now() + interval '1 day', now(), NULL);

SET ROLE acube_auth;
SELECT min_length AS ml, email AS em FROM app.auth_invitation_context(repeat('a', 64)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_context(repeat('b', 64))), 0::bigint, 'an expired invitation has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_context(repeat('c', 64))), 0::bigint, 'a revoked invitation has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_context(repeat('d', 64))), 0::bigint, 'an accepted invitation has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_context(repeat('e', 64))), 0::bigint, 'an unknown token has no context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_context(NULL)), 0::bigint, 'no token has no context');
RESET ROLE;
SELECT pg_temp.assert_eq(:'ml'::integer, 14, 'the context carries the company minimum');
SELECT pg_temp.assert_eq(:'em'::text, 'invitee@tenant-a.example', 'the context carries the invitee email');

UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :A;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_context(repeat('a', 64))), 0::bigint, 'a suspended company has no context');
RESET ROLE;
-- Reading the context accepts nothing.
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE accepted_at IS NULL AND token_hash = app.token_hash(repeat('a', 64))), 1::bigint, 'the invitation is not consumed');

SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_invitation_context(text)', 'EXECUTE')), 'acube_auth', 'only acube_auth reads an invitation context');
