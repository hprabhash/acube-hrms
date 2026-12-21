-- Migration 00144 (Z-53; KL-114, KL-39). (1) The handler's own write transaction marks a reserved
-- idempotency key as committed (app.idempotency_mark_committed). A retry after the process died
-- between that commit and the stored answer is answered 'committed' instead of running again, even
-- after the lease lapsed; release keeps a committed key. (2) acube_app queues jobs only
-- through app.enqueue_job: a fresh job, default queue and priority, 1 to 25 attempts, a dotted
-- lower-case kind; its direct INSERT is revoked. Red first: before 00144 the functions and column
-- do not exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uY '''00000000-0000-7000-8000-000000166a01'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uY, :A, 'idem-y@tenant-a.example', 'Idem Y', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uY, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set yTok '''7777777777777777777777777777777777777777777777777777777777777777'''

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  IF tok IS NOT NULL THEN PERFORM app.bind_session(tok); END IF;
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
SELECT '\x' || repeat('ab', 32) AS h \gset
\set beginQ '$q$SELECT outcome FROM app.idempotency_begin(''createThing'', %L, %L::bytea)$q$'
\set markQ '$q$SELECT app.idempotency_mark_committed(''createThing'', %L, %L::bytea)::text$q$'
\set releaseQ '$q$SELECT app.idempotency_release(''createThing'', %L, %L::bytea)::text$q$'

-- (1) Committed keys.
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:beginQ, 'k1', :'h')), 'new', 'a new key is reserved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:markQ, 'k1', :'h')), 'true', 'the handler''s transaction marks it committed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:beginQ, 'k1', :'h')), 'in_progress', 'within the lease: still in progress');
UPDATE idempotency_keys SET locked_until = now() - interval '1 second' WHERE user_id = :uY AND idempotency_key = 'k1';
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:beginQ, 'k1', :'h')), 'committed', 'after the lease: committed, never run again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:releaseQ, 'k1', :'h')), 'false', 'release keeps a committed key');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM idempotency_keys WHERE user_id = :uY AND idempotency_key = 'k1'), '1', 'the committed key stays');

SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:beginQ, 'k2', :'h')), 'new', 'another key');
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:releaseQ, 'k2', :'h')), 'true', 'an uncommitted key is released as before');
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:markQ, 'k9', :'h')), 'false', 'marking an unknown key does nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:beginQ, 'k3', :'h')), 'new', 'a third key');
UPDATE idempotency_keys SET locked_until = now() - interval '1 second' WHERE user_id = :uY AND idempotency_key = 'k3';
SELECT pg_temp.assert_eq(pg_temp.as_app(:yTok, format(:beginQ, 'k3', :'h')), 'new', 'an uncommitted lapsed lease is still taken over');
SELECT pg_temp.assert_eq(pg_temp.as_app(NULL, format(:markQ, 'k3', :'h')), 'error 42501', 'marking needs a bound session');

-- (2) Jobs, through app.enqueue_job only.
\set enq '$q$SELECT CASE WHEN app.enqueue_job(%L::jsonb, %L, %s::smallint, ''{}''::jsonb, NULL, NULL, NULL) IS NULL THEN ''none'' ELSE ''queued'' END$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(NULL, format(:enq, '{}', 'export_run', 5)), 'queued', 'a fresh job is queued');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', state, queue, priority, attempt) FROM river.river_job WHERE kind = 'export_run' AND args = '{}'), 'available default 1 0', 'available, default queue and priority, no attempt');
SELECT pg_temp.assert_eq(pg_temp.as_app(NULL, format(:enq, '{}', 'Export Run!', 5)), 'error 22023', 'a dotted lower-case kind');
SELECT pg_temp.assert_eq(pg_temp.as_app(NULL, format(:enq, '{}', 'export_run', 500)), 'error 22023', 'at most 25 attempts');
SELECT pg_temp.assert_eq(pg_temp.as_app(NULL, format(:enq, '[1]', 'export_run', 5)), 'error 22023', 'arguments are an object');
SELECT pg_temp.assert_eq(pg_temp.as_app(NULL, $q$INSERT INTO river.river_job (args, kind, state, attempt) VALUES ('{}', 'export_run', 'running', 3) RETURNING 'inserted'$q$), 'error 42501', 'no direct insert any more');
SELECT pg_temp.assert_eq(pg_temp.as_app(NULL, $q$SELECT nextval('river.river_job_id_seq')::text$q$), 'error 42501', 'nor the job sequence');
DELETE FROM river.river_job WHERE kind = 'export_run' AND args = '{}';
