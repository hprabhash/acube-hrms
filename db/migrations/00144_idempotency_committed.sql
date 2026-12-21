-- Z-53 (KL-114, KL-39; owner decision 2026-12-20, production first).
-- (1) The idempotency store learns that a request's work committed. The API's tenant transaction,
-- when it carries a reserved key, calls app.idempotency_mark_committed in the same transaction as
-- the handler's writes. If the process dies before the answer is stored, a retry meets
-- 'committed' (409 idempotency_outcome_unknown) instead of running the request a second time, and
-- release keeps such a key.
-- (2) acube_app no longer inserts into river.river_job itself: app.enqueue_job (definer) queues
-- only a fresh job (available or scheduled, no attempt, default queue and priority, no tags, 1 to
-- 25 attempts, a dotted lower-case kind). The worker role is unaffected.

-- +goose Up
ALTER TABLE idempotency_keys ADD COLUMN committed_at timestamptz;
COMMENT ON COLUMN idempotency_keys.committed_at IS 'When the request''s own write transaction committed (Z-53); a key committed without a stored answer is never run again.';
GRANT UPDATE (committed_at) ON idempotency_keys TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.idempotency_mark_committed(p_operation text, p_key text, p_hash bytea) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  PERFORM app.idempotency_check(p_operation, p_key, p_hash);
  UPDATE public.idempotency_keys k SET committed_at = coalesce(k.committed_at, now())
   WHERE k.tenant_id = app.current_tenant_id() AND k.user_id = app.current_user_id()
     AND k.operation = p_operation AND k.idempotency_key = p_key AND k.request_hash = p_hash AND k.status = 'in_progress';
  RETURN FOUND;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.idempotency_mark_committed(text, text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.idempotency_mark_committed(text, text, bytea) TO acube_app;
COMMENT ON FUNCTION app.idempotency_mark_committed(text, text, bytea) IS 'Marks a reserved idempotency key as committed, in the handler''s own write transaction (Z-53, KL-114).';

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.idempotency_begin(p_operation text, p_key text, p_hash bytea)
RETURNS TABLE (outcome text, response_status smallint, response_sealed bytea)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  r record;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  PERFORM app.idempotency_check(p_operation, p_key, p_hash);
  PERFORM app.idempotency_sweep();
  -- This key expired but was not swept yet: it starts afresh.
  DELETE FROM public.idempotency_keys k
   WHERE k.tenant_id = v_tenant AND k.user_id = v_user AND k.operation = p_operation
     AND k.idempotency_key = p_key AND k.expires_at <= now();
  INSERT INTO public.idempotency_keys AS k (tenant_id, user_id, operation, idempotency_key, request_hash, status, locked_until, expires_at)
  VALUES (v_tenant, v_user, p_operation, p_key, p_hash, 'in_progress', clock_timestamp() + interval '5 minutes', now() + interval '24 hours')
  ON CONFLICT ON CONSTRAINT idempotency_keys_pkey DO NOTHING;
  IF FOUND THEN
    RETURN QUERY SELECT 'new'::text, NULL::smallint, NULL::bytea;
    RETURN;
  END IF;
  SELECT k.request_hash, k.status, k.response_status, k.response_sealed, k.locked_until, k.committed_at INTO r
    FROM public.idempotency_keys k
   WHERE k.tenant_id = v_tenant AND k.user_id = v_user AND k.operation = p_operation AND k.idempotency_key = p_key
   FOR UPDATE;
  IF r.request_hash <> p_hash THEN
    RETURN QUERY SELECT 'mismatch'::text, NULL::smallint, NULL::bytea;
  ELSIF r.status = 'completed' THEN
    RETURN QUERY SELECT 'replay'::text, r.response_status, r.response_sealed;
  ELSIF r.locked_until > clock_timestamp() THEN
    RETURN QUERY SELECT 'in_progress'::text, NULL::smallint, NULL::bytea;
  ELSIF r.committed_at IS NOT NULL THEN
    -- Z-53 (KL-114): the handler's transaction committed but its answer was never stored (the
    -- process died in between): running it again could duplicate the work.
    RETURN QUERY SELECT 'committed'::text, NULL::smallint, NULL::bytea;
  ELSE
    -- The lease lapsed (the process that held it died): the same request takes it over.
    UPDATE public.idempotency_keys k SET locked_until = clock_timestamp() + interval '5 minutes'
     WHERE k.tenant_id = v_tenant AND k.user_id = v_user AND k.operation = p_operation AND k.idempotency_key = p_key;
    RETURN QUERY SELECT 'new'::text, NULL::smallint, NULL::bytea;
  END IF;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.idempotency_release(p_operation text, p_key text, p_hash bytea) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  PERFORM app.idempotency_check(p_operation, p_key, p_hash);
  DELETE FROM public.idempotency_keys k
   WHERE k.tenant_id = app.current_tenant_id() AND k.user_id = app.current_user_id()
     AND k.operation = p_operation AND k.idempotency_key = p_key AND k.request_hash = p_hash AND k.status = 'in_progress'
     AND k.committed_at IS NULL;  -- Z-53: a committed key stays, so a retry is never run again
  IF NOT FOUND THEN
    -- A committed key whose request then failed: free its lease, so a retry hears 'committed' now.
    UPDATE public.idempotency_keys k SET locked_until = clock_timestamp()
     WHERE k.tenant_id = app.current_tenant_id() AND k.user_id = app.current_user_id()
       AND k.operation = p_operation AND k.idempotency_key = p_key AND k.request_hash = p_hash
       AND k.status = 'in_progress' AND k.committed_at IS NOT NULL;
    RETURN false;
  END IF;
  RETURN true;
END
$$;
-- +goose StatementEnd

-- (2) The API queues jobs only through app.enqueue_job (definer), which inserts a fresh job; its
-- direct INSERT on river.river_job and the job sequence are revoked. Schema river stays exactly
-- River's own (TestTheRiverSchemaMatchesRiversOwnMigrations).
-- +goose StatementBegin
CREATE FUNCTION app.enqueue_job(p_args jsonb, p_kind text, p_max_attempts smallint, p_metadata jsonb,
  p_scheduled_at timestamptz, p_unique_key bytea, p_unique_states bit(8)) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_id bigint; v_at timestamptz := coalesce(p_scheduled_at, now());
BEGIN
  IF p_kind IS NULL OR length(p_kind) > 64 OR p_kind !~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$' THEN
    RAISE EXCEPTION 'a job kind is dotted lower-case words (KL-39)' USING ERRCODE = '22023';
  END IF;
  IF p_max_attempts IS NULL OR p_max_attempts NOT BETWEEN 1 AND 25 THEN
    RAISE EXCEPTION 'a job takes 1 to 25 attempts (KL-39)' USING ERRCODE = '22023';
  END IF;
  IF p_args IS NULL OR jsonb_typeof(p_args) <> 'object' OR p_metadata IS NULL OR jsonb_typeof(p_metadata) <> 'object'
     OR octet_length(p_args::text) > 65536 THEN
    RAISE EXCEPTION 'job arguments and metadata are JSON objects, arguments at most 64 KiB (KL-39)' USING ERRCODE = '22023';
  END IF;
  IF (p_unique_key IS NULL) <> (p_unique_states IS NULL) THEN
    RAISE EXCEPTION 'a unique job gives both its key and its states' USING ERRCODE = '22023';
  END IF;
  INSERT INTO river.river_job (args, kind, max_attempts, metadata, queue, priority, scheduled_at, state, unique_key, unique_states)
  VALUES (p_args, p_kind, p_max_attempts, p_metadata, 'default', 1, v_at,
          CASE WHEN v_at <= now() THEN 'available' ELSE 'scheduled' END::river.river_job_state, p_unique_key, p_unique_states)
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;  -- null: a unique job already waiting
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.enqueue_job(jsonb, text, smallint, jsonb, timestamptz, bytea, bit) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.enqueue_job(jsonb, text, smallint, jsonb, timestamptz, bytea, bit) TO acube_app;
COMMENT ON FUNCTION app.enqueue_job(jsonb, text, smallint, jsonb, timestamptz, bytea, bit) IS 'The API''s only way to queue a job (Z-53, KL-39): a fresh job on the default queue and priority; null for a unique job already waiting.';
REVOKE INSERT ON river.river_job FROM acube_app;
REVOKE USAGE ON SEQUENCE river.river_job_id_seq FROM acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00144 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
GRANT INSERT ON river.river_job TO acube_app;
GRANT USAGE ON SEQUENCE river.river_job_id_seq TO acube_app;
DROP FUNCTION app.enqueue_job(jsonb, text, smallint, jsonb, timestamptz, bytea, bit);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.idempotency_begin(p_operation text, p_key text, p_hash bytea)
RETURNS TABLE (outcome text, response_status smallint, response_sealed bytea)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  r record;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  PERFORM app.idempotency_check(p_operation, p_key, p_hash);
  PERFORM app.idempotency_sweep();
  -- This key expired but was not swept yet: it starts afresh.
  DELETE FROM public.idempotency_keys k
   WHERE k.tenant_id = v_tenant AND k.user_id = v_user AND k.operation = p_operation
     AND k.idempotency_key = p_key AND k.expires_at <= now();
  INSERT INTO public.idempotency_keys AS k (tenant_id, user_id, operation, idempotency_key, request_hash, status, locked_until, expires_at)
  VALUES (v_tenant, v_user, p_operation, p_key, p_hash, 'in_progress', clock_timestamp() + interval '5 minutes', now() + interval '24 hours')
  ON CONFLICT ON CONSTRAINT idempotency_keys_pkey DO NOTHING;
  IF FOUND THEN
    RETURN QUERY SELECT 'new'::text, NULL::smallint, NULL::bytea;
    RETURN;
  END IF;
  SELECT k.request_hash, k.status, k.response_status, k.response_sealed, k.locked_until INTO r
    FROM public.idempotency_keys k
   WHERE k.tenant_id = v_tenant AND k.user_id = v_user AND k.operation = p_operation AND k.idempotency_key = p_key
   FOR UPDATE;
  IF r.request_hash <> p_hash THEN
    RETURN QUERY SELECT 'mismatch'::text, NULL::smallint, NULL::bytea;
  ELSIF r.status = 'completed' THEN
    RETURN QUERY SELECT 'replay'::text, r.response_status, r.response_sealed;
  ELSIF r.locked_until > clock_timestamp() THEN
    RETURN QUERY SELECT 'in_progress'::text, NULL::smallint, NULL::bytea;
  ELSE
    -- The lease lapsed (the process that held it died): the same request takes it over.
    UPDATE public.idempotency_keys k SET locked_until = clock_timestamp() + interval '5 minutes'
     WHERE k.tenant_id = v_tenant AND k.user_id = v_user AND k.operation = p_operation AND k.idempotency_key = p_key;
    RETURN QUERY SELECT 'new'::text, NULL::smallint, NULL::bytea;
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.idempotency_release(p_operation text, p_key text, p_hash bytea) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  PERFORM app.idempotency_check(p_operation, p_key, p_hash);
  DELETE FROM public.idempotency_keys k
   WHERE k.tenant_id = app.current_tenant_id() AND k.user_id = app.current_user_id()
     AND k.operation = p_operation AND k.idempotency_key = p_key AND k.request_hash = p_hash AND k.status = 'in_progress';
  RETURN FOUND;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.idempotency_mark_committed(text, text, bytea);
ALTER TABLE idempotency_keys DROP COLUMN committed_at;
