-- Prompt 07, migration 00010: shared rate-limit counters (D7 approved rules A4 and A5;
-- docs/security/SECURITY_CONTROLS.md section 8; decision IMP-038).
--
-- Mechanism only. No numeric limit lives here: each limit and window comes from the API's
-- configuration once the owner approves it (D7 P3 and P4). Counters are shared by every API
-- server (A4). A key is an HMAC computed by the API over the policy and its scope (identifier,
-- client address, user, company), so no identifier, email or address is stored.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up

CREATE TABLE app.rate_limit_counters (
  key       bytea       PRIMARY KEY CHECK (length(key) = 32),
  hit_count integer     NOT NULL CHECK (hit_count > 0),
  reset_at  timestamptz NOT NULL
);
COMMENT ON TABLE app.rate_limit_counters IS 'Fixed-window rate-limit counters shared by all API servers (D7 A4). Keys are API-side HMACs; no personal data.';
CREATE INDEX rate_limit_counters_reset_at ON app.rate_limit_counters (reset_at);
REVOKE ALL ON app.rate_limit_counters FROM PUBLIC;

-- Counts one hit and returns the count in the current window and when the window ends.
-- One statement: concurrent hits on a key serialize on its row, and none is lost.
-- +goose StatementBegin
CREATE FUNCTION app.rate_limit_hit(p_key bytea, p_window_seconds integer, OUT hit_count integer, OUT reset_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE now_ts timestamptz := clock_timestamp();
BEGIN
  IF p_key IS NULL OR length(p_key) <> 32 THEN
    RAISE EXCEPTION 'rate limit key must be 32 bytes' USING ERRCODE = '22023';
  END IF;
  IF p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'rate limit window must be 1 to 86400 seconds' USING ERRCODE = '22023';
  END IF;
  INSERT INTO app.rate_limit_counters AS c (key, hit_count, reset_at)
  VALUES (p_key, 1, now_ts + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE
    SET hit_count = CASE WHEN c.reset_at <= now_ts THEN 1 ELSE c.hit_count + 1 END,
        reset_at  = CASE WHEN c.reset_at <= now_ts THEN EXCLUDED.reset_at ELSE c.reset_at END
  RETURNING c.hit_count, c.reset_at INTO hit_count, reset_at;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.rate_limit_hit(bytea, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.rate_limit_hit(bytea, integer) TO acube_auth;

-- Removes up to p_limit finished windows; for the owner's background job (Prompt 09).
-- +goose StatementBegin
CREATE FUNCTION app.rate_limit_purge(p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100000 THEN
    RAISE EXCEPTION 'purge limit must be 1 to 100000' USING ERRCODE = '22023';
  END IF;
  DELETE FROM app.rate_limit_counters WHERE key IN (
    SELECT key FROM app.rate_limit_counters WHERE reset_at <= clock_timestamp() ORDER BY reset_at LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.rate_limit_purge(integer) FROM PUBLIC;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00010 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.rate_limit_purge(integer);
DROP FUNCTION app.rate_limit_hit(bytea, integer);
DROP TABLE app.rate_limit_counters;
