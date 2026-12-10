-- Gate 1 F2 (owner decision, 2026-12-07): failed and unauthenticated authentication events.
-- An unauthenticated request is recorded with actor_type 'unauthenticated' and no actor
-- user; it never impersonates a signed-in user or the system. Only the four contract names
-- auth.sign_in_failed, auth.two_step_failed, auth.oidc_sign_in_failed and
-- auth.password_reset_requested may use that actor (table constraint), and only database
-- functions write them (reserved names; owner-only writer app.write_unauthenticated_audit):
--   * auth_record_sign_in_failure (signIn) and auth_record_two_step_failure (verifyTwoStep)
--     write their event themselves;
--   * auth_record_unauthenticated_event (acube_auth) records the two events whose flows run
--     outside the database in 00008 (Google sign-in failure, password reset request).
-- The company comes from the targeted account, never from the caller; with no matching
-- account nothing is recorded and nothing is reported. details stay empty (no secret, email
-- or typed identifier); request_id is the caller's correlation value; ip stays empty (no
-- trusted source for unbound requests before Prompt 07). Fixtures are committed by
-- db/scripts/test.sh.
\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set ev 'app.auth_record_unauthenticated_event(text,uuid,text)'
\set w 'app.write_unauthenticated_audit(uuid,text,uuid,text)'

SELECT pg_temp.assert_true(to_regprocedure(:'ev') IS NOT NULL AND to_regprocedure(:'w') IS NOT NULL, 'unauthenticated audit functions exist');

-- Schema: the actor is explicit, carries no user, and is limited to the four names.
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'unauthenticated', 'branch.created', 'branch')$$, '23514', 'unauthenticated actor with another event');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'unauthenticated', 'auth.sign_in_failed_', 'user')$$, '23514', 'unauthenticated actor with a lookalike');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'unauthenticated', '00000000-0000-7000-8000-0000000000a1', 'auth.sign_in_failed', 'user')$$, '23514', 'unauthenticated actor naming a user');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', 'auth.sign_in_failed', 'user')$$, '23514', 'user actor without a user');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'system', 'auth.sign_in_failed', 'user')$$, '23514', 'a failure event under the system actor');

-- Privileges: no runtime role writes audit_events for an unbound request. acube_auth has no
-- audit privilege and cannot reach the owner-only writer; acube_app cannot call either
-- function. Only acube_auth may call the event function.
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_auth', 'audit_events', 'INSERT')
  AND NOT has_any_column_privilege('acube_auth', 'audit_events', 'INSERT')
  AND NOT has_table_privilege('acube_platform', 'audit_events', 'INSERT'), 'acube_auth and acube_platform cannot insert audit events');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform']) r
    WHERE has_function_privilege(r, :'w', 'EXECUTE')), NULL::text, 'roles that can call the unauthenticated writer');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform']) r
    WHERE has_function_privilege(r, :'ev', 'EXECUTE')), 'acube_auth', 'roles that can call the unauthenticated event function');
SELECT pg_temp.assert_eq((SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE oid = :'ev'::regprocedure), 'p_action,p_user_id,p_request_id',
  'event function inputs: no company, actor, address or details');

BEGIN; SET LOCAL ROLE acube_auth;
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'unauthenticated', 'auth.sign_in_failed', 'user')$$, '42501', 'acube_auth writes an audit event directly');
SELECT pg_temp.assert_fails($$SELECT app.write_unauthenticated_audit('00000000-0000-7000-8000-00000000000a', 'auth.sign_in_failed', NULL, NULL)$$, '42501', 'acube_auth calls the owner-only writer');
COMMIT;
-- acube_app, unbound and bound: no unauthenticated event, no failure name, no missing actor.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'unauthenticated', 'auth.sign_in_failed', 'user')$$, '42501', 'unbound application writes an unauthenticated event');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'unauthenticated', 'auth.sign_in_failed', 'user')$$, '42501', 'bound application writes an unauthenticated event');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'auth.sign_in_failed', 'user')$$, '42501', 'application writes a failure event under its own actor');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', NULL, 'department.created', 'department')$$, '42501', 'authenticated event without its actor');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000b1', 'department.created', 'department')$$, '42501', 'application impersonates another user');
SELECT pg_temp.assert_fails($$SELECT app.auth_record_unauthenticated_event('auth.password_reset_requested', '00000000-0000-7000-8000-0000000000a1', NULL)$$, '42501', 'application calls the event function');
COMMIT;

-- The four approved events, recorded with the unauthenticated actor. A two-step challenge
-- for a1 (created by a valid password step in the real flow).
INSERT INTO two_step_challenges (tenant_id, user_id, token_hash, expires_at, sign_in_assertion_id, sign_in_amr, sign_in_cv)
VALUES (:A, :a1, sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '5 minutes', '00000000-0000-7000-8000-00000000c001', 'password', 0);
SELECT count(*) AS before FROM audit_events \gset
BEGIN; SET LOCAL ROLE acube_auth;
SELECT app.auth_record_sign_in_failure('00000000-0000-7000-8000-0000000000a1', 'req-signin') AS r1 \gset
SELECT app.auth_record_two_step_failure(repeat('c', 64), 'req-2fa') AS r2 \gset
SELECT app.auth_record_unauthenticated_event('auth.oidc_sign_in_failed', '00000000-0000-7000-8000-0000000000a1', 'req-oidc') AS r3 \gset
SELECT app.auth_record_unauthenticated_event('auth.password_reset_requested', '00000000-0000-7000-8000-0000000000a1', 'req-reset') AS r4 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(action || ' ' || actor_type || ' ' || coalesce(actor_user_id::text, '-') || ' ' || entity_type || ' ' || entity_id
    || ' ' || request_id || ' ' || coalesce(host(ip), '-') || ' ' || details::text || ' ' || (tenant_id = :A)::text || ' ' || (id IS NOT NULL AND occurred_at IS NOT NULL)::text,
    ',' ORDER BY request_id) FROM audit_events WHERE actor_type = 'unauthenticated'),
  'auth.two_step_failed unauthenticated - user ' || :a1 || ' req-2fa - {} true true,'
  'auth.oidc_sign_in_failed unauthenticated - user ' || :a1 || ' req-oidc - {} true true,'
  'auth.password_reset_requested unauthenticated - user ' || :a1 || ' req-reset - {} true true,'
  'auth.sign_in_failed unauthenticated - user ' || :a1 || ' req-signin - {} true true', 'the four events: unauthenticated actor, target account, correlation, no address, no details');

-- Only the two event names whose flows run outside the database use the event function;
-- every other name, lookalike or case variant is refused before anything is written.
CREATE FUNCTION pg_temp.unauth_event(act text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM app.auth_record_unauthenticated_event(act, '00000000-0000-7000-8000-0000000000a1', 'req-bad');
  RETURN 'accepted';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.unauth_event(text) TO acube_auth;
BEGIN; SET LOCAL ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT string_agg(n || '=' || x.r, ',' ORDER BY n COLLATE "C") FROM unnest(ARRAY['auth.sign_in_failed', 'auth.two_step_failed', 'branch.created',
    'auth.sign_in_succeeded', 'auth.password_reset_requested_', 'Auth.oidc_sign_in_failed', 'made.up', '']) n,
    LATERAL (SELECT pg_temp.unauth_event(n)) x(r)),
  '=22023,Auth.oidc_sign_in_failed=22023,auth.password_reset_requested_=22023,auth.sign_in_failed=22023,auth.sign_in_succeeded=22023,auth.two_step_failed=22023,branch.created=22023,made.up=22023',
  'names refused by the event function');
SELECT pg_temp.assert_fails($$SELECT app.auth_record_unauthenticated_event(NULL, '00000000-0000-7000-8000-0000000000a1', NULL)$$, '22023', 'event function without a name');
COMMIT;

-- No account, no record and no different answer: an unknown account, another company's
-- unknown identifier and an invalid challenge return the same empty result and write nothing.
SELECT count(*) AS before FROM audit_events \gset
BEGIN; SET LOCAL ROLE acube_auth;
-- (r1 to r4 are the results returned for the real account above.)
SELECT app.auth_record_sign_in_failure('00000000-0000-7000-8000-00000000dead', 'req-x')::text IS NOT DISTINCT FROM :'r1'
   AND app.auth_record_two_step_failure(repeat('d', 64), 'req-x')::text IS NOT DISTINCT FROM :'r2'
   AND app.auth_record_unauthenticated_event('auth.password_reset_requested', '00000000-0000-7000-8000-00000000dead', 'req-x')::text IS NOT DISTINCT FROM :'r4'
   AND app.auth_record_unauthenticated_event('auth.oidc_sign_in_failed', NULL, 'req-x')::text IS NOT DISTINCT FROM :'r3' AS same \gset
COMMIT;
SELECT pg_temp.assert_true(:'same'::boolean, 'unknown accounts get the same empty result');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events), :before::bigint, 'nothing recorded for unknown accounts');

-- An over-long correlation value is dropped, never allowed to fail the failure recording
-- (the lockout counter still advances).
INSERT INTO password_credentials (tenant_id, user_id, password_hash)
SELECT :A, :a1, '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g'
WHERE NOT EXISTS (SELECT 1 FROM password_credentials WHERE user_id = :a1);
SELECT coalesce(failed_attempts, 0) AS fa FROM password_credentials WHERE user_id = :a1 \gset
BEGIN; SET LOCAL ROLE acube_auth;
SELECT app.auth_record_sign_in_failure('00000000-0000-7000-8000-0000000000a1', repeat('r', 101)) AS r5 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'auth.sign_in_failed' AND request_id IS NULL), 1::bigint, 'over-long correlation value dropped');
SELECT pg_temp.assert_eq((SELECT failed_attempts FROM password_credentials WHERE user_id = :a1), :fa + 1, 'failure still counted');

-- No secret, email or typed identifier in any unauthenticated event.
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events e WHERE e.actor_type = 'unauthenticated'
    AND (e.details <> '{}' OR e.ip IS NOT NULL OR e.actor_user_id IS NOT NULL
         OR to_jsonb(e)::text ~* '@|argon2|ATS-|cccccccc|password_hash')), 0::bigint, 'unauthenticated events carry no secret or raw identifier');

-- Codex and independent review (L1): request_id is a server-generated opaque correlation
-- value (contract RequestId). Only letters, digits, '_' and '-' are accepted, so an email,
-- spaces, punctuation or control characters cannot be stored there by any writer. The
-- unauthenticated writer drops a non-conforming value instead of failing.
BEGIN; SET LOCAL ROLE acube_auth;
SELECT app.auth_record_unauthenticated_event('auth.password_reset_requested', '00000000-0000-7000-8000-0000000000a1', 'asha@tenant-a.example password=hunter2') AS r6 \gset
SELECT app.auth_record_unauthenticated_event('auth.password_reset_requested', '00000000-0000-7000-8000-0000000000a1', E'line\nbreak\u0001') AS r7 \gset
SELECT app.auth_record_unauthenticated_event('auth.password_reset_requested', '00000000-0000-7000-8000-0000000000a1', '01JEXAMPLE0000000000000001') AS r8 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(coalesce(request_id, '-'), ',' ORDER BY occurred_at, id) FROM audit_events
    WHERE action = 'auth.password_reset_requested' AND request_id IS DISTINCT FROM 'req-reset'), '-,-,01JEXAMPLE0000000000000001', 'non-opaque correlation values dropped');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, request_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'department.created', 'department', 'a@b.example')$$, '23514', 'non-opaque request_id from any writer');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE request_id !~ '^[A-Za-z0-9_-]{1,100}$'), 0::bigint, 'every stored request_id is opaque');
