-- Migration 00061 (IMP-123, KL-70; T-A11): the idempotency store for create operations. Engineering
-- defaults under the owner's directive of 2026-12-13 (IMPLEMENTATION_DECISIONS "IMP-123:
-- Idempotency store, spec"); no business rule.
--
-- 1. idempotency_keys: one row per (company, person, operation, key). The request fingerprint is
--    the SHA-256 the API computes over method, path and body. A row is in_progress (leased for
--    5 minutes) while its request runs, then completed with the answer's 2xx status and the answer
--    sealed by the API's field cipher (never in clear). A key lives 24 hours.
-- 2. app.idempotency_begin(operation, key, fingerprint): new (reserved), replay (the stored
--    answer), mismatch (another fingerprint) or in_progress (in flight). A lapsed lease is taken
--    over by the same fingerprint; an expired key starts afresh. Each call sweeps up to 100
--    expired keys of the bound company (app.idempotency_sweep, definer, expired rows only).
-- 3. app.idempotency_complete stores a 2xx answer; app.idempotency_release forgets a reservation
--    whose request failed. Both only for the same fingerprint and an in_progress row.
-- 4. Row-level security: the company policy and a restrictive own-person policy. The functions
--    run as the caller (invoker), so both apply to them too.

-- +goose Up
CREATE TABLE idempotency_keys (
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  user_id           uuid NOT NULL,
  operation         text NOT NULL CHECK (operation ~ '^[a-z][A-Za-z0-9]{0,99}$'),
  idempotency_key   text NOT NULL CHECK (idempotency_key ~ '^[!-~]{1,100}$'),
  request_hash      bytea NOT NULL CHECK (octet_length(request_hash) = 32),
  status            text NOT NULL CHECK (status IN ('in_progress', 'completed')),
  response_status   smallint CHECK (response_status BETWEEN 200 AND 299),
  response_sealed   bytea CHECK (octet_length(response_sealed) <= 2097152),
  locked_until      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id, operation, idempotency_key),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  CHECK (CASE status
           WHEN 'in_progress' THEN response_status IS NULL AND response_sealed IS NULL AND locked_until IS NOT NULL
           ELSE response_status IS NOT NULL AND response_sealed IS NOT NULL AND locked_until IS NULL END),
  CHECK (expires_at > created_at)
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (tenant_id, expires_at);
COMMENT ON TABLE idempotency_keys IS 'Idempotency keys of create operations (IMP-123, KL-70): per company, person and operation, the request fingerprint, the in-flight lease, and the 2xx answer sealed by the API (never in clear). Kept 24 hours.';
COMMENT ON COLUMN idempotency_keys.request_hash IS 'SHA-256 over the method, path and body, computed by the API.';
COMMENT ON COLUMN idempotency_keys.response_sealed IS 'The stored answer (headers and body), sealed with the API field cipher; the company, person, operation and key are its associated data.';
COMMENT ON COLUMN idempotency_keys.locked_until IS 'The in-flight lease (5 minutes); after it the same request may take the key over.';
SELECT app.apply_tenant_policy('idempotency_keys');
CREATE POLICY idempotency_keys_own ON idempotency_keys AS RESTRICTIVE FOR ALL TO acube_app
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (user_id = (SELECT app.current_user_id()));
REVOKE ALL ON idempotency_keys FROM PUBLIC, acube_app, acube_platform, acube_auth;
GRANT SELECT, DELETE, INSERT (tenant_id, user_id, operation, idempotency_key, request_hash, status, locked_until, expires_at),
  UPDATE (status, response_status, response_sealed, locked_until) ON idempotency_keys TO acube_app;

-- Rule 2: the sweep (definer: a colleague's expired keys are outside the caller's policy).
-- +goose StatementBegin
CREATE FUNCTION app.idempotency_sweep() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id(); v_n integer;
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.idempotency_keys k
   WHERE k.ctid IN (SELECT x.ctid FROM public.idempotency_keys x
                     WHERE x.tenant_id = v_tenant AND x.expires_at <= now()
                     LIMIT 100 FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.idempotency_sweep() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.idempotency_sweep() TO acube_app;
COMMENT ON FUNCTION app.idempotency_sweep() IS 'Deletes up to 100 expired idempotency keys of the bound company (IMP-123); called by app.idempotency_begin.';

-- Checks shared by the three functions.
-- +goose StatementBegin
CREATE FUNCTION app.idempotency_check(p_operation text, p_key text, p_hash bytea) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF p_operation IS NULL OR p_operation !~ '^[a-z][A-Za-z0-9]{0,99}$' THEN
    RAISE EXCEPTION 'not an operation ID' USING ERRCODE = '22023';
  END IF;
  IF p_key IS NULL OR p_key !~ '^[!-~]{1,100}$' THEN
    RAISE EXCEPTION 'an idempotency key is 1 to 100 visible ASCII characters' USING ERRCODE = '22023';
  END IF;
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN
    RAISE EXCEPTION 'the fingerprint is a SHA-256' USING ERRCODE = '22023';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.idempotency_check(text, text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.idempotency_check(text, text, bytea) TO acube_app;
COMMENT ON FUNCTION app.idempotency_check(text, text, bytea) IS 'Refuses (22023) an operation, key or fingerprint the idempotency store does not take (IMP-123).';

-- +goose StatementBegin
CREATE FUNCTION app.idempotency_begin(p_operation text, p_key text, p_hash bytea)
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
REVOKE EXECUTE ON FUNCTION app.idempotency_begin(text, text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.idempotency_begin(text, text, bytea) TO acube_app;
COMMENT ON FUNCTION app.idempotency_begin(text, text, bytea) IS 'Reserves an idempotency key for the bound person, or answers replay, mismatch or in_progress (IMP-123).';

-- Rule 3.
-- +goose StatementBegin
CREATE FUNCTION app.idempotency_complete(p_operation text, p_key text, p_hash bytea, p_status smallint, p_sealed bytea) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  PERFORM app.idempotency_check(p_operation, p_key, p_hash);
  UPDATE public.idempotency_keys k
     SET status = 'completed', response_status = p_status, response_sealed = p_sealed, locked_until = NULL
   WHERE k.tenant_id = app.current_tenant_id() AND k.user_id = app.current_user_id()
     AND k.operation = p_operation AND k.idempotency_key = p_key AND k.request_hash = p_hash AND k.status = 'in_progress';
  RETURN FOUND;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.idempotency_complete(text, text, bytea, smallint, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.idempotency_complete(text, text, bytea, smallint, bytea) TO acube_app;
COMMENT ON FUNCTION app.idempotency_complete(text, text, bytea, smallint, bytea) IS 'Stores the 2xx answer of a reserved idempotency key, sealed by the API (IMP-123).';

-- +goose StatementBegin
CREATE FUNCTION app.idempotency_release(p_operation text, p_key text, p_hash bytea) RETURNS boolean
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
REVOKE EXECUTE ON FUNCTION app.idempotency_release(text, text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.idempotency_release(text, text, bytea) TO acube_app;
COMMENT ON FUNCTION app.idempotency_release(text, text, bytea) IS 'Forgets a reserved idempotency key whose request failed, so a retry runs again (IMP-123).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00061 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.idempotency_release(text, text, bytea);
DROP FUNCTION app.idempotency_complete(text, text, bytea, smallint, bytea);
DROP FUNCTION app.idempotency_begin(text, text, bytea);
DROP FUNCTION app.idempotency_check(text, text, bytea);
DROP FUNCTION app.idempotency_sweep();
DROP TABLE idempotency_keys;
