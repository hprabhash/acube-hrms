-- Prompt 09, migration 00012: background jobs, job tokens and the mailer.
-- P09 proposal D-1 to D-7 approved by the owner on 2026-12-10 (A15, IMP-045); U-1 lease-based
-- outbox claim (A16); U-14 password-reset outbox kind (A17); v16 sections 11.6 and 13; ADR-009.
--
--   1. Schema river: River v0.51.2's tables (main line, migrations 1 to 8, written here in their
--      final form), owned by acube_owner. acube_app may only INSERT jobs (enqueue in the business
--      transaction); acube_worker holds what the River client needs; nobody else has access.
--      River's own migrator never runs in any environment: no runtime role holds DDL rights, and
--      river_migration records 1 to 8 so River sees an up-to-date schema.
--   2. Job tokens (D-4): app.issue_job_token (acube_app, inside a bound session, kind's permission
--      required) and app.bind_job (acube_worker, first statement, single use, kind, purpose and
--      claimed company must all match; company and user still active; permission still held).
--      A job binding lives in app.job_bindings, not app.tenant_bindings, so no tenant policy ever
--      sees a worker connection; per-kind definer functions read it through app.current_job().
--   3. Maintenance (D-3): purges granted to acube_worker alone.
--   4. The mailer (U-1): source attribution, a 300-second lease, at most 5 attempts.
--   5. app.auth_request_password_reset (v16 11.6; U-14).
--
-- No business rule, lifetime or limit is invented here. job_token_seconds (A15) and
-- password_reset_seconds (A11) come from app.security_parameters; the lease (300 seconds) and the
-- attempt limit (5) are the owner's U-1 answer.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up

-- ---------------------------------------------------------------------------
-- 1. The queue (D-2)
-- ---------------------------------------------------------------------------
CREATE SCHEMA river AUTHORIZATION acube_owner;
REVOKE ALL ON SCHEMA river FROM PUBLIC;
COMMENT ON SCHEMA river IS 'River v0.51.2 job queue (ADR-009, P09 D-2). Owned by acube_owner; River''s migrator never runs.';

-- River main line migration 005 shape; versions 1 to 8 recorded as applied.
CREATE TABLE river.river_migration (
  line       text        NOT NULL,
  version    bigint      NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT line_length CHECK (char_length(line) > 0 AND char_length(line) < 128),
  CONSTRAINT version_gte_1 CHECK (version >= 1),
  PRIMARY KEY (line, version)
);
INSERT INTO river.river_migration (line, version) SELECT 'main', v FROM generate_series(1, 8) v;

-- Migration 004 added 'pending' after 'discarded'; the final order is kept.
CREATE TYPE river.river_job_state AS ENUM ('available', 'cancelled', 'completed', 'discarded', 'pending', 'retryable', 'running', 'scheduled');

-- Column order is River's physical order (002, then 005 unique_key, 006 unique_states): River's
-- generated queries scan RETURNING * by position.
CREATE TABLE river.river_job (
  id            bigserial PRIMARY KEY,
  state         river.river_job_state NOT NULL DEFAULT 'available',
  attempt       smallint NOT NULL DEFAULT 0,
  max_attempts  smallint NOT NULL DEFAULT 25,
  attempted_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finalized_at  timestamptz,
  scheduled_at  timestamptz NOT NULL DEFAULT now(),
  priority      smallint NOT NULL DEFAULT 1,
  args          jsonb NOT NULL,
  attempted_by  text[],
  errors        jsonb[],
  kind          text NOT NULL,
  metadata      jsonb NOT NULL DEFAULT '{}',
  queue         text NOT NULL DEFAULT 'default',
  tags          varchar(255)[] NOT NULL DEFAULT '{}',
  unique_key    bytea,
  unique_states bit(8),
  CONSTRAINT finalized_or_finalized_at_null CHECK (
    (finalized_at IS NULL AND state NOT IN ('cancelled', 'completed', 'discarded')) OR
    (finalized_at IS NOT NULL AND state IN ('cancelled', 'completed', 'discarded'))),
  CONSTRAINT max_attempts_is_positive CHECK (max_attempts > 0),
  CONSTRAINT priority_in_range CHECK (priority >= 1 AND priority <= 4),
  CONSTRAINT queue_length CHECK (char_length(queue) > 0 AND char_length(queue) < 128),
  CONSTRAINT kind_length CHECK (char_length(kind) > 0 AND char_length(kind) < 128)
);
CREATE INDEX river_job_kind ON river.river_job USING btree (kind);
CREATE INDEX river_job_state_and_finalized_at_index ON river.river_job USING btree (state, finalized_at) WHERE finalized_at IS NOT NULL;
CREATE INDEX river_job_prioritized_fetching_index ON river.river_job USING btree (state, queue, priority, scheduled_at, id);
CREATE INDEX river_job_args_index ON river.river_job USING gin (args);
CREATE INDEX river_job_metadata_index ON river.river_job USING gin (metadata);

-- +goose StatementBegin
CREATE FUNCTION river.river_job_state_in_bitmask(bitmask bit(8), state river.river_job_state)
RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
    SELECT CASE state
        WHEN 'available' THEN get_bit(bitmask, 7)
        WHEN 'cancelled' THEN get_bit(bitmask, 6)
        WHEN 'completed' THEN get_bit(bitmask, 5)
        WHEN 'discarded' THEN get_bit(bitmask, 4)
        WHEN 'pending'   THEN get_bit(bitmask, 3)
        WHEN 'retryable' THEN get_bit(bitmask, 2)
        WHEN 'running'   THEN get_bit(bitmask, 1)
        WHEN 'scheduled' THEN get_bit(bitmask, 0)
        ELSE 0
    END = 1;
$$;
-- +goose StatementEnd
CREATE UNIQUE INDEX river_job_unique_idx ON river.river_job (unique_key)
  WHERE unique_key IS NOT NULL AND unique_states IS NOT NULL AND river.river_job_state_in_bitmask(unique_states, state);

CREATE UNLOGGED TABLE river.river_leader (
  elected_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  leader_id  text NOT NULL,
  name       text PRIMARY KEY DEFAULT 'default',
  CONSTRAINT name_length CHECK (name = 'default'),
  CONSTRAINT leader_id_length CHECK (char_length(leader_id) > 0 AND char_length(leader_id) < 128)
);

CREATE TABLE river.river_queue (
  name       text PRIMARY KEY NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  metadata   jsonb NOT NULL DEFAULT '{}'::jsonb,
  paused_at  timestamptz,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE river.river_notification (
  id         bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  payload    text NOT NULL,
  topic      text NOT NULL,
  CONSTRAINT topic_length CHECK (length(topic) > 0 AND length(topic) < 128)
);
CREATE INDEX river_notification_created_at_idx ON river.river_notification (created_at);
CREATE INDEX river_notification_topic_id_idx ON river.river_notification (topic, id);

REVOKE ALL ON ALL TABLES IN SCHEMA river FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA river FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION river.river_job_state_in_bitmask(bit, river.river_job_state) FROM PUBLIC;

GRANT USAGE ON SCHEMA river TO acube_app, acube_worker;
-- acube_app enqueues only (River's InsertManyFastTx: COPY, no RETURNING, no conflict handling).
GRANT INSERT ON river.river_job TO acube_app;
GRANT USAGE ON SEQUENCE river.river_job_id_seq TO acube_app;
-- acube_worker: the River client (fetch, complete, retry, rescue, clean, elect, notify).
GRANT SELECT, INSERT, UPDATE, DELETE ON river.river_job, river.river_leader, river.river_queue TO acube_worker;
GRANT SELECT, INSERT, DELETE ON river.river_notification TO acube_worker;
GRANT SELECT ON river.river_migration TO acube_worker;
GRANT USAGE ON SEQUENCE river.river_job_id_seq, river.river_notification_id_seq TO acube_worker;
-- The pure function in the unique index's predicate: an enqueue with ON CONFLICT DO NOTHING
-- evaluates it, so the enqueuer needs it too.
GRANT EXECUTE ON FUNCTION river.river_job_state_in_bitmask(bit, river.river_job_state) TO acube_app, acube_worker;

-- ---------------------------------------------------------------------------
-- 2. Job tokens and job bindings (D-4)
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA app TO acube_worker, acube_mailer;

CREATE TABLE app.job_kinds (
  kind            text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{2,62}$'),
  purpose         text NOT NULL CHECK (purpose ~ '^[a-z][a-z0-9_]{0,62}$'),
  permission_code text NOT NULL REFERENCES app.permission_codes (code),
  description     text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 500),
  PRIMARY KEY (kind, purpose)
);
COMMENT ON TABLE app.job_kinds IS 'Tenant job kinds a token may be issued for (P09 D-4). Ships empty; each kind is added by a reviewed migration. No runtime privilege.';

CREATE TABLE app.job_tokens (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  token_hash  bytea NOT NULL UNIQUE CHECK (length(token_hash) = 32),
  kind        text NOT NULL,
  purpose     text NOT NULL,
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  FOREIGN KEY (kind, purpose) REFERENCES app.job_kinds (kind, purpose),
  FOREIGN KEY (tenant_id, user_id) REFERENCES public.users (tenant_id, id),
  CHECK (expires_at > created_at),
  CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);
CREATE INDEX job_tokens_expires_at ON app.job_tokens (expires_at);
COMMENT ON TABLE app.job_tokens IS 'Single-use job tokens (P09 D-4; v16 section 13). Only the hash is stored. No runtime privilege.';

CREATE TABLE app.job_bindings (
  backend_pid      integer     PRIMARY KEY,
  postmaster_start timestamptz NOT NULL,
  xact_id          xid8        NOT NULL,
  token_id         uuid        NOT NULL,
  tenant_id        uuid        NOT NULL,
  user_id          uuid        NOT NULL,
  kind             text        NOT NULL,
  purpose          text        NOT NULL,
  bound_at         timestamptz NOT NULL
) WITH (fillfactor = 50);
COMMENT ON TABLE app.job_bindings IS 'Job context per worker connection and transaction (P09 D-4). Never read by tenant policies. No runtime privilege. Exclude its data from logical dumps; truncate on restore.';
REVOKE ALL ON app.job_kinds, app.job_tokens, app.job_bindings FROM PUBLIC;

-- The job bound in this transaction, for per-kind definer functions. No runtime grant.
-- +goose StatementBegin
CREATE FUNCTION app.current_job()
RETURNS TABLE (token_id uuid, tenant_id uuid, user_id uuid, kind text, purpose text, bound_at timestamptz)
LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT b.token_id, b.tenant_id, b.user_id, b.kind, b.purpose, b.bound_at FROM app.job_bindings b
   WHERE b.backend_pid = pg_backend_pid()
     AND b.postmaster_start = pg_postmaster_start_time()
     AND b.xact_id = pg_current_xact_id_if_assigned()
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.current_job() FROM PUBLIC;

-- Issued inside a bound session: the company and user come from the binding, never from
-- arguments. Refusals: no binding, unknown kind or purpose, missing permission (ACB04); no
-- approved job_token_seconds (ACB02). Returns the raw token, to be put in the job's arguments in
-- the same transaction; only its hash is stored.
-- +goose StatementBegin
CREATE FUNCTION app.issue_job_token(p_kind text, p_purpose text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; k app.job_kinds; secs integer; tok text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.tenant_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  secs := app.require_parameter('job_token_seconds');
  SELECT * INTO k FROM app.job_kinds j WHERE j.kind = p_kind AND j.purpose = p_purpose;
  IF NOT FOUND OR NOT app.current_user_has_permission(k.permission_code) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- The binding checked both when it was made; a change committed since then also counts
  -- (CX-P09-2 #1), as it does in bind_job.
  IF NOT EXISTS (SELECT 1 FROM public.users u JOIN public.tenants t ON t.id = u.tenant_id
                  WHERE u.tenant_id = b.tenant_id AND u.id = b.user_id AND u.status = 'active' AND t.status = 'active') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  tok := app.new_token();
  INSERT INTO app.job_tokens (token_hash, kind, purpose, tenant_id, user_id, expires_at)
  VALUES (app.token_hash(tok), k.kind, k.purpose, b.tenant_id, b.user_id, now() + pg_catalog.make_interval(secs => secs));
  RETURN tok;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.issue_job_token(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.issue_job_token(text, text) TO acube_app;

-- The worker's binding. The guard is the first executable statement (as bind_session, ACB01).
-- The token is consumed atomically and only if kind, purpose and the job's claimed company all
-- match, it has not expired and was not consumed; the company and user must still be active and
-- the user must still hold the kind's permission. Every refusal is the same ACB04, and a refusal
-- (or any later failure of the job's transaction) rolls the consumption back.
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

-- ---------------------------------------------------------------------------
-- 3. Maintenance (D-3): bounded purges, acube_worker only, no tenant row touched
-- ---------------------------------------------------------------------------
-- Consumed or expired job tokens can never bind again.
-- +goose StatementBegin
CREATE FUNCTION app.job_token_purge(p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100000 THEN
    RAISE EXCEPTION 'purge limit must be 1 to 100000' USING ERRCODE = '22023';
  END IF;
  DELETE FROM app.job_tokens WHERE id IN (
    SELECT j.id FROM app.job_tokens j WHERE j.consumed_at IS NOT NULL OR j.expires_at <= clock_timestamp()
     ORDER BY j.expires_at LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
-- +goose StatementEnd

-- A consumed assertion past its own expiry is refused by verify_assertion on expiry alone, so
-- its replay record is no longer needed.
-- +goose StatementBegin
CREATE FUNCTION app.assertion_purge(p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100000 THEN
    RAISE EXCEPTION 'purge limit must be 1 to 100000' USING ERRCODE = '22023';
  END IF;
  DELETE FROM app.consumed_assertions WHERE aid IN (
    SELECT a.aid FROM app.consumed_assertions a WHERE a.expires_at <= clock_timestamp() ORDER BY a.expires_at LIMIT p_limit);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.job_token_purge(integer), app.assertion_purge(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.job_token_purge(integer), app.assertion_purge(integer), app.rate_limit_purge(integer) TO acube_worker;

-- ---------------------------------------------------------------------------
-- 4. The mailer (U-1)
-- ---------------------------------------------------------------------------
ALTER TABLE app.auth_email_outbox
  ADD COLUMN attempts         smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  ADD COLUMN lease_id         uuid,
  ADD COLUMN lease_expires_at timestamptz,
  ADD COLUMN failed_at        timestamptz,
  ADD COLUMN source_kind      text CHECK (source_kind ~ '^[a-z][a-z_]{2,49}$'),
  ADD COLUMN source_id        uuid,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset')),
  ADD CONSTRAINT auth_email_outbox_lease_pair CHECK ((lease_id IS NULL) = (lease_expires_at IS NULL)),
  ADD CONSTRAINT auth_email_outbox_sent_or_failed CHECK (sent_at IS NULL OR failed_at IS NULL);

-- Source attribution. The writers built before 00012 do not name a source; their source is
-- determined exactly: an invitation kind has the user's one open invitation
-- (invitations_one_open_idx), and a clearance email has the attempt's one live verification
-- token, both inserted earlier in the same function. password_reset and any later kind must name
-- its source. A row whose source cannot be determined is refused.
-- +goose StatementBegin
CREATE FUNCTION app.outbox_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.source_kind IS NULL AND NEW.source_id IS NULL THEN
    IF NEW.kind IN ('invitation', 'first_admin_invitation', 'second_admin_invitation', 'first_admin_notice') THEN
      NEW.source_kind := 'invitation';
      SELECT i.id INTO NEW.source_id FROM public.invitations i
       WHERE i.tenant_id = NEW.tenant_id AND i.user_id = NEW.user_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
    ELSIF NEW.kind IN ('email_confirmation', 'email_change_confirmation') THEN
      NEW.source_kind := 'email_verification_token';
      SELECT k.id INTO NEW.source_id FROM public.email_verification_tokens k
       WHERE k.tenant_id = NEW.tenant_id AND k.user_id = NEW.user_id AND k.kind = NEW.kind
         AND k.used_at IS NULL AND k.revoked_at IS NULL AND k.created_at = now()
       ORDER BY k.id DESC LIMIT 1;
    END IF;
  END IF;
  IF NEW.source_kind IS NULL OR NEW.source_id IS NULL THEN
    RAISE EXCEPTION 'outbox row without a source' USING ERRCODE = 'ACB04';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.outbox_source() FROM PUBLIC;
-- Rows written before 00012 (local and test databases only; no environment has a mailer yet):
-- the most recent matching source created no later than the row.
UPDATE app.auth_email_outbox o SET source_kind = 'invitation', source_id = (
  SELECT i.id FROM public.invitations i WHERE i.tenant_id = o.tenant_id AND i.user_id = o.user_id AND i.created_at <= o.created_at
   ORDER BY i.created_at DESC, i.id DESC LIMIT 1)
 WHERE o.kind IN ('invitation', 'first_admin_invitation', 'second_admin_invitation', 'first_admin_notice');
UPDATE app.auth_email_outbox o SET source_kind = 'email_verification_token', source_id = (
  SELECT k.id FROM public.email_verification_tokens k WHERE k.tenant_id = o.tenant_id AND k.user_id = o.user_id AND k.kind = o.kind
     AND k.created_at <= o.created_at ORDER BY k.created_at DESC, k.id DESC LIMIT 1)
 WHERE o.kind IN ('email_confirmation', 'email_change_confirmation');
ALTER TABLE app.auth_email_outbox ALTER COLUMN source_kind SET NOT NULL, ALTER COLUMN source_id SET NOT NULL;
CREATE TRIGGER a_outbox_source BEFORE INSERT ON app.auth_email_outbox FOR EACH ROW EXECUTE FUNCTION app.outbox_source();
CREATE INDEX auth_email_outbox_claimable ON app.auth_email_outbox (created_at, id) WHERE sent_at IS NULL AND failed_at IS NULL;
COMMENT ON TABLE app.auth_email_outbox IS 'Encrypted mailer outbox (11.6, U-1). No runtime privilege; acube_mailer uses mailer_claim_next and mailer_mark_sent.';

-- Claims the oldest claimable row: unsent, not failed, fewer than 5 attempts, and not under a
-- live lease. Locks it with SKIP LOCKED, so concurrent mailers never claim the same row, counts
-- the attempt and sets a new 300-second lease. Rows at 5 attempts whose lease has ended are
-- marked failed first. Returns the recipient's current address with the encrypted payload.
-- +goose StatementBegin
CREATE FUNCTION app.mailer_claim_next()
RETURNS TABLE (id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint,
               lease_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL
   WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts >= 5
     AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp());
  RETURN QUERY
  WITH c AS (
    SELECT o.id FROM app.auth_email_outbox o
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts < 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
     ORDER BY o.created_at, o.id
     LIMIT 1
     FOR UPDATE SKIP LOCKED
  ), u AS (
    UPDATE app.auth_email_outbox o
       SET attempts = o.attempts + 1, lease_id = pg_catalog.gen_random_uuid(),
           lease_expires_at = clock_timestamp() + interval '300 seconds'
      FROM c WHERE o.id = c.id
    RETURNING o.id, o.lease_id, o.kind, o.tenant_id, o.user_id, o.payload_ciphertext, o.attempts, o.lease_expires_at
  )
  SELECT u.id, u.lease_id, u.kind, x.email, u.payload_ciphertext, u.attempts, u.lease_expires_at
    FROM u JOIN public.users x ON x.tenant_id = u.tenant_id AND x.id = u.user_id;
END
$$;
-- +goose StatementEnd

-- Marks a claimed row sent. Called only after the provider confirmed acceptance (D-7). Succeeds
-- only while the caller's lease is live; a stale holder after a reclaim gets false.
-- +goose StatementBegin
CREATE FUNCTION app.mailer_mark_sent(p_id uuid, p_lease uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE app.auth_email_outbox o SET sent_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL
   WHERE o.id = p_id AND o.lease_id = p_lease AND o.lease_expires_at > clock_timestamp()
     AND o.sent_at IS NULL AND o.failed_at IS NULL;
  RETURN FOUND;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.mailer_claim_next(), app.mailer_mark_sent(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.mailer_claim_next(), app.mailer_mark_sent(uuid, uuid) TO acube_mailer;

-- ---------------------------------------------------------------------------
-- 5. Password reset request (v16 11.6; U-14)
-- ---------------------------------------------------------------------------
-- acube_auth only; returns nothing. Configuration is checked first (ACB02 for every input). If
-- exactly one active account in an active company matches the identifier (email, any case, or
-- employee code), the request is audited (auth.password_reset_requested, unauthenticated actor,
-- no identifier recorded) and, under a lock on the user row, unless the account's active recovery
-- restrictions include an email change (11.17) or it has an unexpired unused reset: a token is
-- generated in the database, its hash stored for password_reset_seconds, and the raw token written
-- encrypted to the outbox as kind password_reset, naming its token as the source.
-- +goose StatementBegin
CREATE FUNCTION app.auth_request_password_reset(p_identifier text, p_request_id text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE secs integer; ident text := pg_catalog.btrim(p_identifier); m record; n integer; tok text; rid uuid;
BEGIN
  secs := app.require_parameter('password_reset_seconds');
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys k WHERE k.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  IF ident IS NULL OR ident = '' OR pg_catalog.length(ident) > 320 THEN
    RETURN;
  END IF;
  SELECT pg_catalog.count(*) AS n, pg_catalog.min(x.tenant_id::text)::uuid AS tenant_id, pg_catalog.min(x.user_id::text)::uuid AS user_id
    INTO m
    FROM (SELECT u.tenant_id, u.id AS user_id FROM public.users u
            JOIN public.tenants t ON t.id = u.tenant_id AND t.status = 'active'
           WHERE pg_catalog.strpos(ident, '@') > 0 AND pg_catalog.lower(u.email) = pg_catalog.lower(ident) AND u.status = 'active'
          UNION
          SELECT u.tenant_id, u.id FROM public.employees e
            JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
            JOIN public.tenants t ON t.id = u.tenant_id AND t.status = 'active'
           WHERE pg_catalog.strpos(ident, '@') = 0 AND e.employee_code = pg_catalog.upper(ident) AND u.status = 'active') x;
  IF m.n = 0 THEN
    -- No eligible account. If the identifier names exactly one existing account (disabled,
    -- invited, or in a suspended company), its company sees the request in its audit; nothing
    -- is issued. An unknown or ambiguous identifier records nothing (00008 design; CX-P09-2 #2).
    SELECT pg_catalog.count(*) AS n, pg_catalog.min(x.tenant_id::text)::uuid AS tenant_id, pg_catalog.min(x.user_id::text)::uuid AS user_id
      INTO m
      FROM (SELECT u.tenant_id, u.id AS user_id FROM public.users u
             WHERE pg_catalog.strpos(ident, '@') > 0 AND pg_catalog.lower(u.email) = pg_catalog.lower(ident)
            UNION
            SELECT u.tenant_id, u.id FROM public.employees e
              JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
             WHERE pg_catalog.strpos(ident, '@') = 0 AND e.employee_code = pg_catalog.upper(ident)) x;
    IF m.n = 1 THEN
      PERFORM app.write_unauthenticated_audit(m.tenant_id, 'auth.password_reset_requested', m.user_id, p_request_id);
    END IF;
    RETURN;
  END IF;
  IF m.n <> 1 THEN
    RETURN;
  END IF;
  PERFORM 1 FROM public.users u WHERE u.tenant_id = m.tenant_id AND u.id = m.user_id AND u.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM app.write_unauthenticated_audit(m.tenant_id, 'auth.password_reset_requested', m.user_id, p_request_id);
  IF EXISTS (SELECT 1 FROM public.recovery_restrictions r
              WHERE r.tenant_id = m.tenant_id AND r.target_user_id = m.user_id AND r.cleared_at IS NULL AND r.action = 'change_email')
     OR EXISTS (SELECT 1 FROM public.password_reset_tokens p
                 WHERE p.tenant_id = m.tenant_id AND p.user_id = m.user_id AND p.used_at IS NULL AND p.expires_at > now()) THEN
    RETURN;
  END IF;
  tok := app.new_token();
  INSERT INTO public.password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
  VALUES (m.tenant_id, m.user_id, app.token_hash(tok), now() + pg_catalog.make_interval(secs => secs)) RETURNING id INTO rid;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
  VALUES (m.tenant_id, m.user_id, 'password_reset', app.mailer_encrypt(tok), 'password_reset_token', rid);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.auth_request_password_reset(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_request_password_reset(text, text) TO acube_auth;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00012 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.auth_request_password_reset(text, text);
DROP FUNCTION app.mailer_mark_sent(uuid, uuid);
DROP FUNCTION app.mailer_claim_next();
DROP INDEX app.auth_email_outbox_claimable;
DROP TRIGGER a_outbox_source ON app.auth_email_outbox;
DROP FUNCTION app.outbox_source();
ALTER TABLE app.auth_email_outbox
  DROP CONSTRAINT auth_email_outbox_sent_or_failed,
  DROP CONSTRAINT auth_email_outbox_lease_pair,
  DROP CONSTRAINT auth_email_outbox_kind_known,
  DROP COLUMN source_id, DROP COLUMN source_kind, DROP COLUMN failed_at,
  DROP COLUMN lease_expires_at, DROP COLUMN lease_id, DROP COLUMN attempts;
COMMENT ON TABLE app.auth_email_outbox IS 'Encrypted mailer outbox (11.6). No runtime privilege.';
REVOKE EXECUTE ON FUNCTION app.rate_limit_purge(integer) FROM acube_worker;
DROP FUNCTION app.assertion_purge(integer);
DROP FUNCTION app.job_token_purge(integer);
DROP FUNCTION app.bind_job(text, text, text, uuid);
DROP FUNCTION app.issue_job_token(text, text);
DROP FUNCTION app.current_job();
DROP TABLE app.job_bindings;
DROP TABLE app.job_tokens;
DROP TABLE app.job_kinds;
REVOKE USAGE ON SCHEMA app FROM acube_worker, acube_mailer;
DROP TABLE river.river_notification;
DROP TABLE river.river_queue;
DROP TABLE river.river_leader;
DROP TABLE river.river_job;
DROP FUNCTION river.river_job_state_in_bitmask(bit, river.river_job_state);
DROP TYPE river.river_job_state;
DROP TABLE river.river_migration;
DROP SCHEMA river;
