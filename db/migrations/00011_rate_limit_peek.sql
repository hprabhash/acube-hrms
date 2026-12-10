-- Prompt 07, migration 00011: reading a shared rate-limit counter without counting
-- (D7 P3, approved by the owner on 2026-12-10; decision IMP-041).
--
-- The approved sign-in, two-step and recovery limits count failed attempts only. The API
-- reads the count before doing any work (a refused request does no Argon2id work and does
-- not count toward the account lockout) and counts only a failure, through
-- app.rate_limit_hit. No numeric limit lives here.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up

-- Returns the count in the key's current window and when it ends; 0 and NULL when there is
-- no live window. Reads only. VOLATILE, not STABLE: it reads clock_timestamp(), which changes
-- within a statement (Codex CX-IMP041-1).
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00011 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.rate_limit_peek(bytea);
