-- Z-04 (zero-open-items mandate, 2026-12-20): engineering fixes within the approved rules, no
-- owner decision needed (OWNER_DECISION_QUEUE, accepted residuals). Three closures:
--
-- 1. Failure-only rate limits reserve and refund (KL-35, KL-50, KL-54). The API now counts each
--    attempt up front with app.rate_limit_hit, so parallel attempts never pass the limit, and
--    gives back an attempt that did not fail with app.rate_limit_refund, only in the window it was
--    counted in. app.rate_limit_peek (00011), the read that let parallel attempts through, is
--    dropped.
-- 2. A stronger password hash is stored on sign-in (KL-46). app.auth_rehash_password takes a
--    sign-in assertion signed for this use alone (purpose sign_in, ctx 'rehash', so no sign-in
--    accepts it) and a new Argon2id hash, re-checks the account, its credential version and the
--    hash format, and replaces the hash. The password is the same, so nothing else changes: the
--    credential version does not move and no session or trusted device is revoked. An owner-only
--    marker row, written inside this function's own transaction, tells the two password triggers
--    so; no caller can write it. Audited as auth.password_rehashed.
-- 3. A job token works only for its own running job (KL-40). acube_worker reads every job's
--    arguments, so it could read a token before its job ran. app.bind_job now also takes the job's
--    id and binds only while that River job is running, is of the token's kind and carries that
--    very token in its arguments. A token read early is useless outside its job.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up

-- 1. Reserve and refund.
-- +goose StatementBegin
CREATE FUNCTION app.rate_limit_refund(p_key bytea, p_reset_at timestamptz) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  IF p_key IS NULL OR length(p_key) <> 32 THEN
    RAISE EXCEPTION 'rate limit key must be 32 bytes' USING ERRCODE = '22023';
  END IF;
  -- Only the window the hit was counted in, and only while it lasts: a later window is never
  -- reduced. The last hit removes the row (hit_count stays positive).
  UPDATE app.rate_limit_counters c SET hit_count = c.hit_count - 1
   WHERE c.key = p_key AND c.reset_at = p_reset_at AND c.reset_at > clock_timestamp() AND c.hit_count > 1;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    DELETE FROM app.rate_limit_counters c
     WHERE c.key = p_key AND c.reset_at = p_reset_at AND c.reset_at > clock_timestamp() AND c.hit_count = 1;
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  RETURN n > 0;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.rate_limit_refund(bytea, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.rate_limit_refund(bytea, timestamptz) TO acube_auth;
COMMENT ON FUNCTION app.rate_limit_refund(bytea, timestamptz) IS 'KL-35, KL-50, KL-54: gives back one reserved attempt of a failure-only limit, only in the window it was counted in.';

DROP FUNCTION app.rate_limit_peek(bytea);

-- 2. Rehash on sign-in.
CREATE TABLE app.password_rehash_marks (
  xact_id xid8 NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (xact_id, user_id)
);
REVOKE ALL ON app.password_rehash_marks FROM PUBLIC;
COMMENT ON TABLE app.password_rehash_marks IS 'KL-46: marks a hash replacement of the same password, for the duration of app.auth_rehash_password only. No runtime privilege; always empty outside that function.';

-- +goose StatementBegin
CREATE FUNCTION app.password_rehashing(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM app.password_rehash_marks m
                  WHERE m.xact_id = pg_current_xact_id_if_assigned() AND m.user_id = p_user)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.password_rehashing(uuid) FROM PUBLIC;

-- The two password triggers of 00008, unchanged except that a rehash keeps the credential
-- version and revokes nothing.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.epoch_on_password() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND app.password_rehashing(NEW.user_id) THEN
    NEW.set_epoch := OLD.set_epoch;
    RETURN NEW;
  END IF;
  NEW.set_epoch := app.bump_credential_epoch(NEW.tenant_id, NEW.user_id);
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION app.revoke_on_password_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.password_rehashing(NEW.user_id) THEN
    RETURN NULL;
  END IF;
  UPDATE public.sessions s SET revoked_at = now()
   WHERE s.tenant_id = NEW.tenant_id AND s.user_id = NEW.user_id AND s.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now()
   WHERE d.tenant_id = NEW.tenant_id AND d.user_id = NEW.user_id AND d.revoked_at IS NULL;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

INSERT INTO app.database_audit_actions (action) VALUES ('auth.password_rehashed');

-- +goose StatementBegin
CREATE FUNCTION app.auth_rehash_password(p_assertion app.assertion, p_new_hash text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.password_credentials%ROWTYPE; v record;
BEGIN
  IF p_assertion IS NULL OR p_assertion.amr IS DISTINCT FROM 'password' OR NOT app.valid_password_hash(p_new_hash) THEN
    RETURN false;
  END IF;
  SELECT pc.* INTO c FROM public.password_credentials pc
    JOIN public.users u ON u.tenant_id = pc.tenant_id AND u.id = pc.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = pc.tenant_id AND t.status = 'active'
   WHERE pc.user_id = p_assertion.sub
   FOR NO KEY UPDATE OF pc;
  IF NOT FOUND OR p_assertion.cv IS DISTINCT FROM c.set_epoch::text THEN
    RETURN false;
  END IF;
  -- One use, bound to this account and credential version, and to this use alone.
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'sign_in', c.user_id, 'rehash', false);
  IF NOT v.ok THEN
    RETURN false;
  END IF;
  INSERT INTO app.password_rehash_marks (xact_id, user_id) VALUES (pg_current_xact_id(), c.user_id);
  UPDATE public.password_credentials pc SET password_hash = p_new_hash
   WHERE pc.tenant_id = c.tenant_id AND pc.user_id = c.user_id;
  DELETE FROM app.password_rehash_marks m WHERE m.xact_id = pg_current_xact_id() AND m.user_id = c.user_id;
  PERFORM app.write_audit(c.tenant_id, 'user', c.user_id, 'auth.password_rehashed', 'user', c.user_id);
  RETURN true;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.auth_rehash_password(app.assertion, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_rehash_password(app.assertion, text) TO acube_auth;
COMMENT ON FUNCTION app.auth_rehash_password(app.assertion, text) IS 'KL-46: stores a stronger hash of the same password after a password sign-in; keeps the credential version and every session.';

-- 3. A job token binds only inside its own running job.
DROP FUNCTION app.bind_job(text, text, text, uuid);
-- +goose StatementBegin
CREATE FUNCTION app.bind_job(p_token text, p_kind text, p_purpose text, p_tenant uuid, p_job_id bigint)
RETURNS TABLE (tenant_id uuid, user_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t app.job_tokens;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_job must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  -- KL-40: the token must be the one its own running job carries.
  IF NOT EXISTS (SELECT 1 FROM river.river_job j
                  WHERE j.id = p_job_id AND j.state = 'running' AND j.kind = p_kind
                    AND j.args ->> 'job_token' = p_token) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE app.job_tokens j SET consumed_at = now()
   WHERE j.token_hash = app.token_hash(p_token) AND j.consumed_at IS NULL AND j.expires_at > now()
     AND j.kind = p_kind AND j.purpose = p_purpose AND j.tenant_id = p_tenant
  RETURNING j.* INTO t;
  IF NOT FOUND
     OR NOT EXISTS (SELECT 1 FROM public.users u JOIN public.tenants c ON c.id = u.tenant_id AND c.status = 'active'
                     WHERE u.tenant_id = t.tenant_id AND u.id = t.user_id AND u.status = 'active')
     OR NOT app.user_has_use(t.tenant_id, t.user_id, (SELECT k.permission_code FROM app.job_kinds k WHERE k.kind = t.kind AND k.purpose = t.purpose)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  INSERT INTO app.job_bindings AS b (backend_pid, postmaster_start, xact_id, token_id, tenant_id, user_id, kind, purpose, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), t.id, t.tenant_id, t.user_id, t.kind, t.purpose, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id, token_id = EXCLUDED.token_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id, kind = EXCLUDED.kind, purpose = EXCLUDED.purpose,
         bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT t.tenant_id, t.user_id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bind_job(text, text, text, uuid, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bind_job(text, text, text, uuid, bigint) TO acube_worker;
COMMENT ON FUNCTION app.bind_job(text, text, text, uuid, bigint) IS 'P09 D-4 and KL-40: binds a worker transaction to a job token, only inside the token''s own running River job.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00107 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd

DROP FUNCTION app.bind_job(text, text, text, uuid, bigint);
-- +goose StatementBegin
CREATE FUNCTION app.bind_job(p_token text, p_kind text, p_purpose text, p_tenant uuid)
RETURNS TABLE (tenant_id uuid, user_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t app.job_tokens;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_job must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  UPDATE app.job_tokens j SET consumed_at = now()
   WHERE j.token_hash = app.token_hash(p_token) AND j.consumed_at IS NULL AND j.expires_at > now()
     AND j.kind = p_kind AND j.purpose = p_purpose AND j.tenant_id = p_tenant
  RETURNING j.* INTO t;
  IF NOT FOUND
     OR NOT EXISTS (SELECT 1 FROM public.users u JOIN public.tenants c ON c.id = u.tenant_id AND c.status = 'active'
                     WHERE u.tenant_id = t.tenant_id AND u.id = t.user_id AND u.status = 'active')
     OR NOT app.user_has_use(t.tenant_id, t.user_id, (SELECT k.permission_code FROM app.job_kinds k WHERE k.kind = t.kind AND k.purpose = t.purpose)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  INSERT INTO app.job_bindings AS b (backend_pid, postmaster_start, xact_id, token_id, tenant_id, user_id, kind, purpose, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), t.id, t.tenant_id, t.user_id, t.kind, t.purpose, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id, token_id = EXCLUDED.token_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id, kind = EXCLUDED.kind, purpose = EXCLUDED.purpose,
         bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT t.tenant_id, t.user_id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bind_job(text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bind_job(text, text, text, uuid) TO acube_worker;

DROP FUNCTION app.auth_rehash_password(app.assertion, text);
DELETE FROM app.database_audit_actions WHERE action = 'auth.password_rehashed';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.epoch_on_password() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.set_epoch := app.bump_credential_epoch(NEW.tenant_id, NEW.user_id);
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION app.revoke_on_password_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.sessions s SET revoked_at = now()
   WHERE s.tenant_id = NEW.tenant_id AND s.user_id = NEW.user_id AND s.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now()
   WHERE d.tenant_id = NEW.tenant_id AND d.user_id = NEW.user_id AND d.revoked_at IS NULL;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.password_rehashing(uuid);
DROP TABLE app.password_rehash_marks;

-- +goose StatementBegin
CREATE FUNCTION app.rate_limit_peek(p_key bytea, OUT hit_count integer, OUT reset_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF p_key IS NULL OR length(p_key) <> 32 THEN
    RAISE EXCEPTION 'rate limit key must be 32 bytes' USING ERRCODE = '22023';
  END IF;
  SELECT c.hit_count, c.reset_at INTO hit_count, reset_at
    FROM app.rate_limit_counters c
   WHERE c.key = p_key AND c.reset_at > clock_timestamp();
  IF NOT FOUND THEN
    hit_count := 0;
    reset_at := NULL;
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.rate_limit_peek(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.rate_limit_peek(bytea) TO acube_auth;
DROP FUNCTION app.rate_limit_refund(bytea, timestamptz);
