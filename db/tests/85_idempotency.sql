-- Migration 00061 (IMP-123, KL-70): the idempotency store for create operations. A key belongs to
-- one person in one company for one operation. app.idempotency_begin reserves a new key
-- (in_progress, leased), replays a completed one, refuses another fingerprint (mismatch) or a key
-- still in flight (in_progress); complete stores a 2xx answer (sealed by the API); release
-- forgets a reservation whose request failed. A lapsed lease is taken over; an expired key starts
-- afresh; each reservation sweeps expired keys of its company. Row-level security keeps every
-- key to its company and its person.
-- Red first: before 00061 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set uX '''00000000-0000-7000-8000-0000000085a1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uX, :A, 'idem-x@tenant-a.example', 'Idem Example', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uX, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  IF tok IS NOT NULL THEN
    PERFORM app.bind_session(tok);
  END IF;
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set balaTok '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set xTok '''6666666666666666666666666666666666666666666666666666666666666666'''

-- A reserve call (app.idempotency_begin; not named begin, which psql reads as BEGIN ATOMIC): the outcome, and for a replay the stored status and sealed answer.
CREATE FUNCTION pg_temp.reserve(tok text, op text, k text, h text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_app(tok, format($q$SELECT outcome || coalesce(' ' || response_status || ' ' || encode(response_sealed, 'escape'), '')
    FROM app.idempotency_begin(%L, %L, sha256(convert_to(%L, 'UTF8')))$q$, op, k, h))
$$;
CREATE FUNCTION pg_temp.complete(tok text, op text, k text, h text, st int, body text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_app(tok, format($q$SELECT app.idempotency_complete(%L, %L, sha256(convert_to(%L, 'UTF8')), %s::smallint, convert_to(%L, 'UTF8'))::text$q$,
    op, k, h, st, body))
$$;
CREATE FUNCTION pg_temp.release(tok text, op text, k text, h text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_app(tok, format($q$SELECT app.idempotency_release(%L, %L, sha256(convert_to(%L, 'UTF8')))::text$q$, op, k, h))
$$;

-- Shape and privileges.
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.idempotency_keys'::regclass), true, 'row-level security is on');
SELECT pg_temp.assert_eq((SELECT string_agg(policyname, ',' ORDER BY policyname) FROM pg_policies WHERE tablename = 'idempotency_keys'),
  'idempotency_keys_own,tenant_isolation', 'the company policy and the own-person policy');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.idempotency_keys', 'TRUNCATE'), false, 'the application cannot truncate the store');
SELECT pg_temp.assert_eq(has_table_privilege('acube_platform', 'public.idempotency_keys', 'SELECT'), false, 'the platform role cannot read the store');
SELECT pg_temp.assert_eq(has_table_privilege('acube_auth', 'public.idempotency_keys', 'SELECT'), false, 'the sign-in role cannot read the store');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.idempotency_begin(text, text, bytea)', 'EXECUTE'), true, 'acube_app begins');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.idempotency_begin(text, text, bytea)', 'EXECUTE'), false, 'only acube_app begins');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.idempotency_sweep()', 'EXECUTE'), false, 'only acube_app sweeps');

-- No bound session, no store.
SELECT pg_temp.assert_eq(pg_temp.reserve(NULL, 'createBranch', 'key-0001', 'body'), 'error 42501', 'a begin needs a bound session');

-- Key format: 1 to 100 visible ASCII characters.
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', '', 'body'), 'error 22023', 'an empty key');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'has space', 'body'), 'error 22023', 'a key with a space');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', repeat('k', 101), 'body'), 'error 22023', 'a key over 100 characters');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'clé-0001', 'body'), 'error 22023', 'a key outside visible ASCII');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'create branch', 'key-0001', 'body'), 'error 22023', 'an operation that is not an operation ID');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT outcome FROM app.idempotency_begin('createBranch', 'key-0001', '\x00'::bytea)$q$),
  'error 22023', 'a fingerprint that is not a SHA-256');

-- New, then in flight, then another body.
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0001', 'body'), 'new', 'the first use reserves the key');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0001', 'body'), 'in_progress', 'the same request while the first is in flight');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0001', 'other'), 'mismatch', 'another body while in flight');
SELECT pg_temp.assert_eq(pg_temp.release(:ashaTok, 'createBranch', 'key-0001', 'other'), 'false', 'another body cannot release the reservation');
SELECT pg_temp.assert_eq(pg_temp.complete(:ashaTok, 'createBranch', 'key-0001', 'body', 500, 'x'), 'error 23514', 'only a 2xx answer is stored');
SELECT pg_temp.assert_eq(pg_temp.complete(:ashaTok, 'createBranch', 'key-0001', 'other', 201, 'x'), 'false', 'another body cannot complete it');
SELECT pg_temp.assert_eq(pg_temp.complete(:ashaTok, 'createBranch', 'key-0001', 'body', 201, 'sealed-answer'), 'true', 'the answer is stored');
SELECT pg_temp.assert_eq(pg_temp.complete(:ashaTok, 'createBranch', 'key-0001', 'body', 201, 'again'), 'false', 'a completed key is not completed twice');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0001', 'body'), 'replay 201 sealed-answer', 'a retry replays the stored answer');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0001', 'other'), 'mismatch', 'another body after completion');
SELECT pg_temp.assert_eq(pg_temp.release(:ashaTok, 'createBranch', 'key-0001', 'body'), 'false', 'a completed key is not released');
SELECT pg_temp.assert_eq((SELECT status || ' ' || response_status || ' ' || (locked_until IS NULL)::text || ' ' || extract(epoch FROM expires_at - created_at)::bigint::text
  FROM idempotency_keys WHERE idempotency_key = 'key-0001'), 'completed 201 true 86400', 'completed, lease cleared, kept 24 hours');

-- Scope: another operation, another person, another company.
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createDepartment', 'key-0001', 'other'), 'new', 'the same key on another operation is independent');
SELECT pg_temp.assert_eq(pg_temp.reserve(:xTok, 'createBranch', 'key-0001', 'other'), 'new', 'another person''s same key is independent');
SELECT pg_temp.assert_eq(pg_temp.reserve(:balaTok, 'createBranch', 'key-0001', 'other'), 'new', 'another company''s same key is independent');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, 'SELECT count(*)::text FROM idempotency_keys'), '2', 'Asha sees her two keys only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:xTok, 'SELECT count(*)::text FROM idempotency_keys'), '1', 'a colleague sees only their own key');
SELECT pg_temp.assert_eq(pg_temp.as_app(:xTok, $q$UPDATE idempotency_keys SET status = 'in_progress' WHERE user_id = '00000000-0000-7000-8000-0000000000a1' RETURNING 'changed'$q$),
  'ok', 'a colleague cannot change another person''s key');
SELECT pg_temp.assert_eq(pg_temp.as_app(:balaTok, $q$INSERT INTO idempotency_keys (tenant_id, user_id, operation, idempotency_key, request_hash, status, locked_until, expires_at)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'createBranch', 'planted-1', sha256('x'), 'in_progress', now(), now() + interval '1 day')$q$),
  'error 42501', 'a key cannot be planted for another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:xTok, $q$INSERT INTO idempotency_keys (tenant_id, user_id, operation, idempotency_key, request_hash, status, locked_until, expires_at)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'createBranch', 'planted-2', sha256('x'), 'in_progress', now(), now() + interval '1 day')$q$),
  'error 42501', 'a key cannot be planted for a colleague');

-- Release: a failed request forgets its reservation, so a retry runs again.
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0002', 'body'), 'new', 'a second key');
SELECT pg_temp.assert_eq(pg_temp.release(:ashaTok, 'createBranch', 'key-0002', 'body'), 'true', 'released');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0002', 'body'), 'new', 'a released key is new again');

-- A lapsed lease (a process that died) is taken over by the same request only.
UPDATE idempotency_keys SET locked_until = now() - interval '1 second' WHERE idempotency_key = 'key-0002';
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0002', 'other'), 'mismatch', 'another body cannot take over a lapsed lease');
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0002', 'body'), 'new', 'the same request takes over a lapsed lease');
SELECT pg_temp.assert_eq((SELECT (locked_until > now() + interval '4 minutes' AND locked_until <= now() + interval '5 minutes')::text
  FROM idempotency_keys WHERE idempotency_key = 'key-0002'), 'true', 'the lease is renewed for 5 minutes');

-- Expiry: after 24 hours the key starts afresh, whatever was stored.
UPDATE idempotency_keys SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 second' WHERE idempotency_key = 'key-0001' AND operation = 'createBranch'
  AND user_id = :asha;
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0001', 'other'), 'new', 'an expired key starts afresh');

-- The sweep: each reservation deletes expired keys of the caller's company, nobody else's.
UPDATE idempotency_keys SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 second' WHERE user_id = :uX;
UPDATE idempotency_keys SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 second' WHERE tenant_id = :B;
SELECT pg_temp.assert_eq(pg_temp.reserve(:ashaTok, 'createBranch', 'key-0003', 'body'), 'new', 'a third key');
SELECT pg_temp.assert_eq((SELECT count(*) FROM idempotency_keys WHERE user_id = :uX), 0::bigint, 'a colleague''s expired key was swept');
SELECT pg_temp.assert_eq((SELECT count(*) FROM idempotency_keys WHERE tenant_id = :B), 1::bigint, 'another company''s expired key was not');

-- Removing a person removes their keys.
SELECT pg_temp.assert_eq((SELECT confdeltype FROM pg_constraint WHERE conrelid = 'public.idempotency_keys'::regclass AND contype = 'f'
  AND confrelid = 'public.users'::regclass), 'c', 'keys go with their person');
