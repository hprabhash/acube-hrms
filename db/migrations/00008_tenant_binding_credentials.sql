-- Prompt 06, migration 00008: authoritative tenant binding and credential protection.
-- Design: docs/security/TENANT_CONTEXT_DESIGN.md v16 (frozen), sections 3 to 10, 11.1 to
-- 11.4 (binding, session and self-service functions), 11.6 and the credential-version
-- rules of 11.17. Findings addressed: DB-10, F-01, F-02, F-03, F-04, F-05, F-08.
--
-- Gate 1 corrections (owner decisions, 2026-12-07; section 11b): G1-1, acube_app neither
-- creates nor deletes employees, app.app_create_employee is the only creation path,
-- employee IDs are database-issued in the company's own prefix and immutable; G1-6, the
-- database sets audit id, occurred_at and (in bound transactions) ip. Final corrections:
-- G1R-F1, acube_app has no direct write on employees or positions (app_update_employee,
-- app_change_employee_position); G1R-F6, new employees and positions only in active
-- branches; G1R-F5, database-written audit event names are reserved. Final branch
-- correction: R3-F1, branch changes only through app_update_branch; edit scope follows the
-- position in effect on the company's business date; acube_app audit names limited to the
-- contract's; database writers use the contract's names. Gate 1 F2 and F3: unauthenticated
-- authentication events (actor 'unauthenticated'); branch creation only through
-- app_create_branch. Amended in place:
-- 00008 is unreleased and applied only to test databases that are rebuilt on every run.
--
-- Placement decisions (no change to frozen behaviour; execution plan section 4.1):
--   * roles.requires_two_step is added here because auth_sign_in (11.2 rule 2) reads it.
--   * app.permission_codes (11.3, with sensitive from 11.7) is seeded here from the
--     contract catalogue; role_permissions.grant_kind, scope and the foreign key to it,
--     and the delegation, approval, recovery and company-lifecycle functions are 00009.
--   * app.auth_email_outbox is created here with no writer and no grant; its writers
--     (invitations, resets) and the mailer functions come with 00009 and Prompt 07.
--
-- Every SECURITY DEFINER function is owned by acube_owner, has
-- search_path = pg_catalog, pg_temp, schema-qualifies every object, and is granted
-- to exactly one runtime role (section 6). Security values come only from
-- app.security_parameters, which ships EMPTY (G10): functions that need a missing
-- value raise SQLSTATE ACB02.
--
-- PRODUCTION ROLLBACK POLICY (owner decision, 2026-12-07): fix-forward only. The Down
-- section below restores the vulnerable pre-00008 state and exists solely for local
-- test teardown behind db/scripts/test-db-guard.sh. Never run it in production.

-- +goose Up

-- ---------------------------------------------------------------------------
-- 1. Extension schema (section 12)
-- ---------------------------------------------------------------------------
CREATE SCHEMA ext AUTHORIZATION acube_owner;
REVOKE ALL ON SCHEMA ext FROM PUBLIC;
CREATE EXTENSION pgcrypto WITH SCHEMA ext;

-- ---------------------------------------------------------------------------
-- 2. Default privileges (F-02, section 3)
-- ---------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES FOR ROLE acube_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM acube_app, acube_platform;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM acube_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE ON TABLES FROM acube_platform;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC, acube_app, acube_platform;
GRANT USAGE ON SCHEMA app TO acube_auth;

-- ---------------------------------------------------------------------------
-- 3. New tables in schema app (sections 4, 9.4, 10)
-- ---------------------------------------------------------------------------
CREATE TABLE app.tenant_bindings (
  backend_pid      integer     PRIMARY KEY,
  postmaster_start timestamptz NOT NULL,
  xact_id          xid8        NOT NULL,
  tenant_id        uuid        NOT NULL,
  user_id          uuid        NOT NULL,
  session_id       uuid        NOT NULL,
  bound_at         timestamptz NOT NULL
) WITH (fillfactor = 50);
COMMENT ON TABLE app.tenant_bindings IS 'Authoritative tenant context per connection (design section 4). No runtime privilege. Exclude its data from logical dumps; truncate on restore.';

CREATE TABLE app.assertion_keys (
  kid        text PRIMARY KEY CHECK (kid ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  secret     bytea NOT NULL CHECK (length(secret) >= 32),
  status     text NOT NULL CHECK (status IN ('active', 'verify_only', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  CHECK ((status = 'retired') = (retired_at IS NOT NULL))
);
CREATE UNIQUE INDEX assertion_keys_one_active ON app.assertion_keys ((true)) WHERE status = 'active';
COMMENT ON TABLE app.assertion_keys IS 'HMAC keys for signed assertions (9.4). No runtime privilege.';

CREATE TABLE app.consumed_assertions (
  aid         uuid PRIMARY KEY,
  purpose     text NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
COMMENT ON TABLE app.consumed_assertions IS 'Each assertion ID is accepted once, across all purposes (9.3, 11.6).';

CREATE TABLE app.security_parameters (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{2,62}$'),
  value       integer NOT NULL CHECK (value > 0),
  approved_on date NOT NULL,
  approval    text NOT NULL CHECK (length(btrim(approval)) BETWEEN 1 AND 500)
);
COMMENT ON TABLE app.security_parameters IS 'Owner-approved security values (G10). Ships empty; an owner-run step inserts approved values.';

-- Permission catalogue (11.3, 11.7). Must equal the contract's
-- x-acube-permission-catalogue; db/scripts/check-permission-codes.mjs compares them.
-- sensitive has no default: every code states it. delegation_policy: tenant codes are
-- admin_assignable (not_assignable for a tenant code needs an owner decision); platform
-- codes are not_assignable because they can never appear in a tenant role.
CREATE TABLE app.permission_codes (
  code              text PRIMARY KEY CHECK (code ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  scope             text NOT NULL CHECK (scope IN ('tenant', 'platform')),
  delegation_policy text NOT NULL CHECK (delegation_policy IN ('admin_assignable', 'not_assignable')),
  sensitive         boolean NOT NULL,
  UNIQUE (code, scope),
  CHECK ((scope = 'platform') = (code LIKE 'platform.%')),
  CHECK (scope = 'platform' OR delegation_policy = 'admin_assignable'),
  CHECK (scope = 'tenant' OR (delegation_policy = 'not_assignable' AND NOT sensitive))
);
COMMENT ON TABLE app.permission_codes IS 'Permission catalogue seeded from the contract (11.3, 11.7). No runtime privilege.';
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('organization.settings.view',     'tenant',   'admin_assignable', false),
  ('organization.settings.manage',   'tenant',   'admin_assignable', false),
  ('organization.structure.view',    'tenant',   'admin_assignable', false),
  ('organization.structure.manage',  'tenant',   'admin_assignable', false),
  ('holidays.view',                  'tenant',   'admin_assignable', false),
  ('holidays.calendar.manage',       'tenant',   'admin_assignable', false),
  ('access.roles.view',              'tenant',   'admin_assignable', false),
  ('access.roles.assign',            'tenant',   'admin_assignable', false),
  ('users.view',                     'tenant',   'admin_assignable', false),
  ('users.manage',                   'tenant',   'admin_assignable', false),
  ('employees.directory.view',       'tenant',   'admin_assignable', false),
  ('employees.records.view',         'tenant',   'admin_assignable', true),
  ('employees.records.manage',       'tenant',   'admin_assignable', true),
  ('employees.bank.view',            'tenant',   'admin_assignable', true),
  ('employees.bank.manage',          'tenant',   'admin_assignable', true),
  ('employees.invitations.create',   'tenant',   'admin_assignable', false),
  ('employees.documents.view',       'tenant',   'admin_assignable', true),
  ('employees.documents.manage',     'tenant',   'admin_assignable', true),
  ('approvals.decide',               'tenant',   'admin_assignable', false),
  ('projects.master.view',           'tenant',   'admin_assignable', false),
  ('projects.master.manage',         'tenant',   'admin_assignable', false),
  ('projects.assignments.view',      'tenant',   'admin_assignable', false),
  ('projects.assignments.manage',    'tenant',   'admin_assignable', false),
  ('projects.billing.view',          'tenant',   'admin_assignable', true),
  ('projects.billing.manage',        'tenant',   'admin_assignable', true),
  ('audit.view',                     'tenant',   'admin_assignable', false),
  ('audit.export',                   'tenant',   'admin_assignable', false),
  ('platform.tenants.view',          'platform', 'not_assignable',   false),
  ('platform.tenants.manage',        'platform', 'not_assignable',   false),
  ('platform.audit.view',            'platform', 'not_assignable',   false);

-- Mailer outbox (11.2, 11.6). Payloads are tokens encrypted to the mailer's public key.
-- No writer and no grant in 00008; a future acube_mailer reads it only through functions.
CREATE TABLE app.auth_email_outbox (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES public.tenants (id),
  user_id            uuid NOT NULL,
  kind               text NOT NULL CHECK (kind ~ '^[a-z][a-z_]{2,49}$'),
  payload_ciphertext bytea NOT NULL CHECK (length(payload_ciphertext) BETWEEN 1 AND 8192),
  created_at         timestamptz NOT NULL DEFAULT now(),
  sent_at            timestamptz,
  FOREIGN KEY (tenant_id, user_id) REFERENCES public.users (tenant_id, id),
  CHECK (sent_at IS NULL OR sent_at >= created_at)
);
COMMENT ON TABLE app.auth_email_outbox IS 'Encrypted mailer outbox (11.6). No runtime privilege.';

-- ---------------------------------------------------------------------------
-- 4. Schema changes on existing tables (section 12, 11.6, 11.17)
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN credential_epoch bigint NOT NULL DEFAULT 0 CHECK (credential_epoch >= 0);
ALTER TABLE password_credentials ADD COLUMN set_epoch bigint NOT NULL DEFAULT 0;
ALTER TABLE mfa_totp_factors
  ADD COLUMN confirmed_epoch bigint,
  ADD COLUMN failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  ADD COLUMN locked_until timestamptz,
  ADD COLUMN last_totp_step bigint;
ALTER TABLE external_identities ADD COLUMN linked_epoch bigint NOT NULL DEFAULT 0;
ALTER TABLE roles ADD COLUMN requires_two_step boolean NOT NULL DEFAULT false;

ALTER TABLE platform_users
  ADD COLUMN failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  ADD COLUMN first_failed_at timestamptz,
  ADD COLUMN locked_until timestamptz,
  ADD COLUMN totp_confirmed_at timestamptz,
  ADD COLUMN otp_failed_attempts integer NOT NULL DEFAULT 0 CHECK (otp_failed_attempts >= 0),
  ADD COLUMN otp_locked_until timestamptz,
  ADD COLUMN last_totp_step bigint,
  ADD COLUMN enrolment_token_hash bytea UNIQUE,
  ADD CONSTRAINT platform_users_password_format CHECK (password_hash IS NULL OR password_hash LIKE '$argon2id$%');

ALTER TABLE oidc_sign_in_flows DROP CONSTRAINT oidc_sign_in_flows_check1;
ALTER TABLE oidc_sign_in_flows DROP COLUMN invitation_token_hash;
ALTER TABLE oidc_sign_in_flows ADD COLUMN invitation_token_ciphertext bytea;
ALTER TABLE oidc_sign_in_flows ADD CONSTRAINT oidc_sign_in_flows_invitation_check
  CHECK ((purpose = 'accept_invitation') = (invitation_token_ciphertext IS NOT NULL));

-- D6: organizations may only make the approved BR-SEC-001 values stricter (section 10).
ALTER TABLE organization_settings
  ADD CONSTRAINT organization_settings_d6_lockout_threshold CHECK (lockout_threshold BETWEEN 1 AND 5),
  ADD CONSTRAINT organization_settings_d6_lockout_window CHECK (lockout_window_minutes >= 15),
  ADD CONSTRAINT organization_settings_d6_lockout_duration CHECK (lockout_duration_minutes >= 15),
  ADD CONSTRAINT organization_settings_d6_otp_attempts CHECK (otp_max_attempts BETWEEN 1 AND 3),
  ADD CONSTRAINT organization_settings_d6_otp_lock CHECK (otp_lock_minutes >= 15),
  ADD CONSTRAINT organization_settings_d6_idle_privileged CHECK (idle_timeout_privileged_minutes BETWEEN 1 AND 30),
  ADD CONSTRAINT organization_settings_d6_idle CHECK (idle_timeout_minutes BETWEEN 1 AND 480),
  ADD CONSTRAINT organization_settings_d6_absolute CHECK (absolute_session_hours BETWEEN 1 AND 12),
  ADD CONSTRAINT organization_settings_d6_keep_signed_in CHECK (keep_signed_in_days BETWEEN 0 AND 30),
  ADD CONSTRAINT organization_settings_d6_trusted_device CHECK (trusted_device_days BETWEEN 0 AND 30);

CREATE TABLE two_step_challenges (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id),
  user_id              uuid NOT NULL,
  token_hash           bytea NOT NULL UNIQUE,
  created_at           timestamptz NOT NULL DEFAULT now(),
  expires_at           timestamptz NOT NULL,
  consumed_at          timestamptz,
  revoked_at           timestamptz,
  sign_in_assertion_id uuid NOT NULL,
  sign_in_amr          text NOT NULL CHECK (sign_in_amr IN ('password', 'google')),
  sign_in_cv           bigint NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  CHECK (expires_at > created_at)
);
COMMENT ON TABLE two_step_challenges IS 'Pending two-step challenges (F-08). Written only by acube_auth functions.';
CREATE INDEX two_step_challenges_user_idx ON two_step_challenges (tenant_id, user_id) WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE TABLE platform_recovery_codes (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  platform_user_id uuid NOT NULL REFERENCES platform_users (id) ON DELETE CASCADE,
  code_hash        bytea NOT NULL,
  used_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform_user_id, code_hash)
);

-- ---------------------------------------------------------------------------
-- 5. Internal helpers (owner only, no runtime grant)
-- ---------------------------------------------------------------------------
CREATE TYPE app.assertion AS (
  v       integer,
  kid     text,
  aid     uuid,
  sub     uuid,
  amr     text,
  cv      text,
  aud     text,
  purpose text,
  ctx     text,
  iat     bigint,
  exp     bigint,
  mac     bytea
);
COMMENT ON TYPE app.assertion IS 'A signed assertion (9.2). MAC = HMAC-SHA-256(key[kid], "acube-assertion|v1|kid|aid|sub|amr|cv|acube-db|purpose|ctx|iat|exp").';

-- +goose StatementBegin
CREATE FUNCTION app.require_parameter(p_key text) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v integer;
BEGIN
  SELECT p.value INTO v FROM app.security_parameters p WHERE p.key = p_key;
  IF v IS NULL THEN
    RAISE EXCEPTION 'security parameter % is not configured', p_key USING ERRCODE = 'ACB02';
  END IF;
  RETURN v;
END
$$;

CREATE FUNCTION app.lock_company(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.tenants t WHERE t.id = p_tenant FOR NO KEY UPDATE;
END
$$;

CREATE FUNCTION app.new_token() RETURNS text
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT pg_catalog.encode(ext.gen_random_bytes(32), 'hex') $$;

-- Raw tokens are 64 lowercase hex characters, generated in the database. Anything
-- else, including a stored hash, never matches (section 6 rule 4).
CREATE FUNCTION app.token_hash(p_token text) RETURNS bytea
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_token ~ '^[0-9a-f]{64}$' THEN pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')) END
$$;

CREATE FUNCTION app.write_audit(p_tenant uuid, p_actor_type text, p_actor uuid, p_action text,
                                p_entity_type text, p_entity uuid, p_details jsonb DEFAULT '{}')
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO public.audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, details)
  VALUES (p_tenant, p_actor_type, p_actor, p_action, p_entity_type, p_entity, coalesce(p_details, '{}'))
$$;

CREATE FUNCTION app.write_platform_audit(p_admin uuid, p_action text, p_tenant uuid, p_details jsonb DEFAULT '{}')
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO public.platform_audit_events (platform_user_id, action, target_tenant_id, details)
  VALUES (p_admin, p_action, p_tenant, coalesce(p_details, '{}'))
$$;

-- Verifies a signed assertion (9.3) and consumes it. Returns ok = false on any
-- failure, writing nothing. For TOTP purposes (p_step_required) the context must be
-- exactly "<p_ctx>:<step>"; step is returned for the caller's last_totp_step check.
CREATE FUNCTION app.verify_assertion(p_a app.assertion, p_purpose text, p_sub uuid, p_ctx text,
                                     p_step_required boolean, OUT ok boolean, OUT step bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  max_life integer := app.require_parameter('assertion_max_seconds');
  now_s    bigint  := floor(extract(epoch FROM clock_timestamp()))::bigint;
  key_sec  bytea;
  msg      text;
  computed bytea;
  r        bytea;
  n        integer;
  m        text[];
BEGIN
  ok := false; step := NULL;
  IF p_a IS NULL OR p_a.v IS DISTINCT FROM 1 OR p_a.aud IS DISTINCT FROM 'acube-db'
     OR p_a.purpose IS DISTINCT FROM p_purpose OR p_a.sub IS DISTINCT FROM p_sub
     OR p_a.aid IS NULL OR p_a.mac IS NULL OR length(p_a.mac) <> 32
     OR p_a.kid IS NULL OR p_a.kid !~ '^[a-z0-9][a-z0-9_-]{0,31}$'
     OR p_a.ctx IS NULL OR p_a.ctx !~ '^[A-Za-z0-9:_-]{1,200}$'
     OR p_a.iat IS NULL OR p_a.exp IS NULL OR p_a.iat <= 0 THEN
    RETURN;
  END IF;
  -- Allowed purpose and amr pairs (9.2).
  IF NOT ((p_purpose = 'sign_in'             AND p_a.amr IN ('password', 'google'))
       OR (p_purpose = 'two_step'            AND p_a.amr = 'totp')
       OR (p_purpose = 'link_google'         AND p_a.amr = 'google')
       OR (p_purpose = 'totp_enrol'          AND p_a.amr = 'totp')
       OR (p_purpose = 'platform_sign_in'    AND p_a.amr = 'password')
       OR (p_purpose = 'platform_two_step'   AND p_a.amr = 'totp')
       OR (p_purpose = 'platform_totp_enrol' AND p_a.amr = 'totp')
       OR (p_purpose = 'reauth'              AND p_a.amr IN ('password', 'totp'))) THEN
    RETURN;
  END IF;
  -- cv: required digits for sign_in, two_step and reauth; '-' otherwise.
  IF p_purpose IN ('sign_in', 'two_step', 'reauth') THEN
    IF p_a.cv IS NULL OR p_a.cv !~ '^[0-9]{1,18}$' THEN RETURN; END IF;
  ELSIF p_a.cv IS DISTINCT FROM '-' THEN
    RETURN;
  END IF;
  -- Lifetime and clock checks.
  IF p_a.exp <= p_a.iat OR p_a.exp - p_a.iat > max_life OR p_a.iat > now_s + 5 OR p_a.exp <= now_s THEN
    RETURN;
  END IF;
  -- Context: exact match, with the TOTP step parsed by an exact pattern.
  IF p_step_required THEN
    IF p_ctx IS NULL OR left(p_a.ctx, length(p_ctx) + 1) IS DISTINCT FROM p_ctx || ':' THEN RETURN; END IF;
    m := regexp_match(substr(p_a.ctx, length(p_ctx) + 2), '^([0-9]{1,15})$');
    IF m IS NULL THEN RETURN; END IF;
    step := m[1]::bigint;
  ELSIF p_a.ctx IS DISTINCT FROM p_ctx THEN
    RETURN;
  END IF;
  -- Key.
  SELECT k.secret INTO key_sec FROM app.assertion_keys k WHERE k.kid = p_a.kid AND k.status IN ('active', 'verify_only');
  IF key_sec IS NULL THEN RETURN; END IF;
  -- MAC, compared through blinding.
  msg := format('acube-assertion|v1|%s|%s|%s|%s|%s|acube-db|%s|%s|%s|%s',
                p_a.kid, p_a.aid::text, p_a.sub::text, p_a.amr, p_a.cv, p_a.purpose, p_a.ctx, p_a.iat, p_a.exp);
  computed := ext.hmac(convert_to(msg, 'UTF8'), key_sec, 'sha256');
  r := ext.gen_random_bytes(32);
  IF sha256(r || computed) <> sha256(r || p_a.mac) THEN step := NULL; RETURN; END IF;
  -- Consumption: one use, across all purposes. A concurrent replay waits, then fails.
  INSERT INTO app.consumed_assertions (aid, purpose, expires_at)
  VALUES (p_a.aid, p_a.purpose, to_timestamp(p_a.exp))
  ON CONFLICT (aid) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN step := NULL; RETURN; END IF;
  ok := true;
END
$$;

-- Session timing for a user, from organization_settings (BR-SEC-001, D6).
CREATE FUNCTION app.user_is_privileged(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                  WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND r.requires_two_step)
$$;

CREATE FUNCTION app.create_session(p_tenant uuid, p_user uuid, p_keep boolean, p_mfa timestamptz,
                                   p_ip inet, p_ua text, p_absolute timestamptz DEFAULT NULL,
                                   OUT session_id uuid, OUT token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s        public.organization_settings%ROWTYPE;
  priv     boolean := app.user_is_privileged(p_tenant, p_user);
  absolute timestamptz;
  idle     timestamptz;
BEGIN
  SELECT * INTO s FROM public.organization_settings o WHERE o.tenant_id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization settings missing' USING ERRCODE = 'ACB02';
  END IF;
  absolute := coalesce(p_absolute,
                       CASE WHEN p_keep THEN now() + make_interval(days => s.keep_signed_in_days)
                            ELSE now() + make_interval(hours => s.absolute_session_hours) END);
  idle := least(now() + make_interval(mins => CASE WHEN priv THEN s.idle_timeout_privileged_minutes ELSE s.idle_timeout_minutes END),
                absolute);
  token := app.new_token();
  INSERT INTO public.sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at,
                               keep_signed_in, mfa_verified_at, ip, user_agent)
  VALUES (p_tenant, p_user, app.token_hash(token), idle, absolute, coalesce(p_keep, false), p_mfa,
          p_ip, left(p_ua, 512))
  RETURNING id INTO session_id;
END
$$;

-- Recovery codes: 10 codes of 16 hex characters (64 bits each), stored as sha256.
-- Owner-approved format (2026-12-07, design 11.19): 10 codes x 16 hex characters from
-- pgcrypto's CSPRNG; single use; only hashes stored; regeneration replaces all codes.
CREATE FUNCTION app.new_recovery_codes(OUT codes text[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  SELECT array_agg(encode(ext.gen_random_bytes(8), 'hex')) INTO codes FROM generate_series(1, 10);
END
$$;

-- Credential versions (11.17): every set, replacement, removal and re-addition of a
-- credential advances users.credential_epoch under the company lock and invalidates
-- the user's open two-step challenges.
CREATE FUNCTION app.bump_credential_epoch(p_tenant uuid, p_user uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE e bigint;
BEGIN
  PERFORM app.lock_company(p_tenant);
  UPDATE public.users u SET credential_epoch = u.credential_epoch + 1
   WHERE u.tenant_id = p_tenant AND u.id = p_user
  RETURNING u.credential_epoch INTO e;
  IF e IS NULL THEN
    RAISE EXCEPTION 'credential owner not found' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.two_step_challenges c SET revoked_at = now()
   WHERE c.tenant_id = p_tenant AND c.user_id = p_user AND c.consumed_at IS NULL AND c.revoked_at IS NULL;
  RETURN e;
END
$$;

-- Trigger functions (11.4).
CREATE FUNCTION app.epoch_on_password() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.set_epoch := app.bump_credential_epoch(NEW.tenant_id, NEW.user_id);
  RETURN NEW;
END
$$;

CREATE FUNCTION app.epoch_on_totp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM app.bump_credential_epoch(OLD.tenant_id, OLD.user_id);
    RETURN OLD;
  END IF;
  IF NEW.confirmed_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.confirmed_at IS NULL) THEN
    NEW.confirmed_epoch := app.bump_credential_epoch(NEW.tenant_id, NEW.user_id);
  ELSIF TG_OP = 'UPDATE' AND OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS NULL THEN
    -- Un-confirming is a removal, which advances the epoch (11.17).
    PERFORM app.bump_credential_epoch(NEW.tenant_id, NEW.user_id);
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION app.epoch_on_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM app.bump_credential_epoch(OLD.tenant_id, OLD.user_id);
    RETURN OLD;
  END IF;
  NEW.linked_epoch := app.bump_credential_epoch(NEW.tenant_id, NEW.user_id);
  RETURN NEW;
END
$$;

-- Epochs only increase; no path lowers or resets them.
CREATE FUNCTION app.guard_epochs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE decreased boolean;
BEGIN
  -- Each branch reads only its own table's column (record fields resolve at run time).
  IF TG_TABLE_NAME = 'users' THEN
    decreased := NEW.credential_epoch < OLD.credential_epoch;
  ELSIF TG_TABLE_NAME = 'password_credentials' THEN
    decreased := NEW.set_epoch < OLD.set_epoch;
  ELSIF TG_TABLE_NAME = 'mfa_totp_factors' THEN
    decreased := NEW.confirmed_epoch IS DISTINCT FROM OLD.confirmed_epoch
                 AND (NEW.confirmed_epoch IS NULL OR NEW.confirmed_epoch < OLD.confirmed_epoch);
  ELSIF TG_TABLE_NAME = 'external_identities' THEN
    decreased := NEW.linked_epoch < OLD.linked_epoch;
  ELSE
    RAISE EXCEPTION 'guard_epochs attached to an unexpected table %', TG_TABLE_NAME USING ERRCODE = 'ACB05';
  END IF;
  IF decreased THEN
    RAISE EXCEPTION 'credential versions only increase' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;

-- D10: a password change revokes the user's sessions and trusted devices.
CREATE FUNCTION app.revoke_on_password_change() RETURNS trigger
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

-- A used recovery code can never be reused or changed.
CREATE FUNCTION app.guard_recovery_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.used_at IS NOT NULL OR NEW.used_at IS NULL OR NEW.code_hash IS DISTINCT FROM OLD.code_hash
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'recovery codes can only be marked used, once' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

CREATE TRIGGER a_epoch_insert BEFORE INSERT ON password_credentials FOR EACH ROW EXECUTE FUNCTION app.epoch_on_password();
CREATE TRIGGER a_epoch_update BEFORE UPDATE OF password_hash ON password_credentials FOR EACH ROW EXECUTE FUNCTION app.epoch_on_password();
CREATE TRIGGER z_guard_epochs BEFORE UPDATE ON password_credentials FOR EACH ROW EXECUTE FUNCTION app.guard_epochs();
CREATE TRIGGER revoke_on_password_change AFTER UPDATE OF password_hash ON password_credentials FOR EACH ROW
  WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash) EXECUTE FUNCTION app.revoke_on_password_change();
CREATE TRIGGER a_epoch BEFORE INSERT OR UPDATE OF confirmed_at ON mfa_totp_factors FOR EACH ROW EXECUTE FUNCTION app.epoch_on_totp();
CREATE TRIGGER a_epoch_delete AFTER DELETE ON mfa_totp_factors FOR EACH ROW EXECUTE FUNCTION app.epoch_on_totp();
CREATE TRIGGER z_guard_epochs BEFORE UPDATE ON mfa_totp_factors FOR EACH ROW EXECUTE FUNCTION app.guard_epochs();
CREATE TRIGGER a_epoch BEFORE INSERT OR UPDATE OF issuer, subject, user_id ON external_identities FOR EACH ROW EXECUTE FUNCTION app.epoch_on_identity();
CREATE TRIGGER a_epoch_delete AFTER DELETE ON external_identities FOR EACH ROW EXECUTE FUNCTION app.epoch_on_identity();
CREATE TRIGGER z_guard_epochs BEFORE UPDATE ON external_identities FOR EACH ROW EXECUTE FUNCTION app.guard_epochs();
CREATE TRIGGER z_guard_epochs BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION app.guard_epochs();
CREATE TRIGGER guard_recovery_code BEFORE UPDATE ON mfa_recovery_codes FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_code();
CREATE TRIGGER guard_recovery_code BEFORE UPDATE ON platform_recovery_codes FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_code();

-- ---------------------------------------------------------------------------
-- 6. Reading the context (section 5) and binding (section 7)
-- ---------------------------------------------------------------------------
DROP FUNCTION app.find_session(bytea);
DROP FUNCTION app.find_invitation(bytea);
DROP FUNCTION app.find_password_reset(bytea);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT b.tenant_id FROM app.tenant_bindings b
   WHERE b.backend_pid = pg_backend_pid()
     AND b.postmaster_start = pg_postmaster_start_time()
     AND b.xact_id = pg_current_xact_id_if_assigned()
$$;

CREATE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT b.user_id FROM app.tenant_bindings b
   WHERE b.backend_pid = pg_backend_pid()
     AND b.postmaster_start = pg_postmaster_start_time()
     AND b.xact_id = pg_current_xact_id_if_assigned()
$$;

CREATE FUNCTION app.current_binding()
RETURNS TABLE (tenant_id uuid, user_id uuid, session_id uuid, bound_at timestamptz)
LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT b.tenant_id, b.user_id, b.session_id, b.bound_at FROM app.tenant_bindings b
   WHERE b.backend_pid = pg_backend_pid()
     AND b.postmaster_start = pg_postmaster_start_time()
     AND b.xact_id = pg_current_xact_id_if_assigned()
$$;

-- Section 7. The guard is the first executable statement (section 6 rule 3).
CREATE FUNCTION app.bind_session(p_token text)
RETURNS TABLE (tenant_id uuid, user_id uuid, session_id uuid, mfa_verified_at timestamptz,
               keep_signed_in boolean, idle_expires_at timestamptz, absolute_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_session must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  SELECT x.id, x.tenant_id, x.user_id, x.mfa_verified_at, x.keep_signed_in, x.idle_expires_at, x.absolute_expires_at
    INTO s
    FROM public.sessions x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_token)
     AND x.revoked_at IS NULL
     AND x.idle_expires_at > now()
     AND x.absolute_expires_at > now();
  IF NOT FOUND THEN
    RETURN;
  END IF;
  INSERT INTO app.tenant_bindings AS b (backend_pid, postmaster_start, xact_id, tenant_id, user_id, session_id, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), s.tenant_id, s.user_id, s.id, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id,
         session_id = EXCLUDED.session_id, bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT s.tenant_id, s.user_id, s.id, s.mfa_verified_at, s.keep_signed_in,
                      s.idle_expires_at, s.absolute_expires_at;
END
$$;

CREATE FUNCTION app.current_user_has_permission(p_code text) RETURNS boolean
LANGUAGE plpgsql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); b record;
BEGIN
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' OR t IS NULL THEN
    RETURN false;
  END IF;
  -- 11.5 "Effect on two-step": a privileged user (a role with requires_two_step) holds no
  -- permission until the bound session is two-step verified.
  IF app.user_is_privileged(t, u) THEN
    SELECT * INTO b FROM app.current_binding();
    IF NOT EXISTS (SELECT 1 FROM public.sessions s
                    WHERE s.id = b.session_id AND s.tenant_id = t AND s.mfa_verified_at IS NOT NULL) THEN
      RETURN false;
    END IF;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                  WHERE ur.tenant_id = t AND ur.user_id = u AND rp.permission_code = p_code);
END
$$;

-- The standard tenant policy for future tables: acube_app only, scalar subquery (InitPlan).
CREATE OR REPLACE FUNCTION app.apply_tenant_policy(target regclass) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s TO acube_app '
    'USING (tenant_id = (SELECT app.current_tenant_id())) WITH CHECK (tenant_id = (SELECT app.current_tenant_id()))',
    target);
END
$$;
-- +goose StatementEnd

SELECT app.apply_tenant_policy('two_step_challenges');

-- Rewrite every existing tenant policy: acube_app only, authoritative context.
-- +goose StatementBegin
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT schemaname, tablename FROM pg_policies WHERE policyname = 'tenant_isolation' AND tablename <> 'two_step_challenges' LOOP
    EXECUTE format('DROP POLICY tenant_isolation ON %I.%I', r.schemaname, r.tablename);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I.%I TO acube_app '
                   'USING (tenant_id = (SELECT app.current_tenant_id())) WITH CHECK (tenant_id = (SELECT app.current_tenant_id()))',
                   r.schemaname, r.tablename);
  END LOOP;
END
$$;
-- +goose StatementEnd
DROP POLICY tenant_self ON tenants;
DROP POLICY platform_all ON tenants;
CREATE POLICY tenant_self ON tenants FOR SELECT TO acube_app USING (id = (SELECT app.current_tenant_id()));

-- Credential tables acube_app may read: own rows only (restrictive, section 5).
CREATE POLICY own_rows ON sessions AS RESTRICTIVE FOR SELECT TO acube_app USING (user_id = (SELECT app.current_user_id()));
CREATE POLICY own_rows ON trusted_devices AS RESTRICTIVE FOR SELECT TO acube_app USING (user_id = (SELECT app.current_user_id()));
CREATE POLICY own_rows ON external_identities AS RESTRICTIVE FOR SELECT TO acube_app USING (user_id = (SELECT app.current_user_id()));
CREATE POLICY own_rows ON mfa_totp_factors AS RESTRICTIVE FOR SELECT TO acube_app USING (user_id = (SELECT app.current_user_id()));
CREATE POLICY own_rows ON mfa_recovery_codes AS RESTRICTIVE FOR SELECT TO acube_app USING (user_id = (SELECT app.current_user_id()));
-- Audit actor (11.6): acube_app writes only events naming the bound user.
CREATE POLICY audit_actor ON audit_events AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (actor_type = 'user' AND actor_user_id = (SELECT app.current_user_id()));

-- ---------------------------------------------------------------------------
-- 7. Table privileges after 00008 (section 8)
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM acube_platform;
REVOKE ALL ON sessions, trusted_devices, external_identities, mfa_totp_factors, mfa_recovery_codes,
              password_credentials, password_reset_tokens, two_step_challenges, invitations,
              oidc_sign_in_flows, platform_recovery_codes FROM acube_app;
GRANT SELECT (id, tenant_id, user_id, created_at, last_seen_at, idle_expires_at, absolute_expires_at,
              keep_signed_in, mfa_verified_at, revoked_at, ip, user_agent) ON sessions TO acube_app;
GRANT SELECT (id, tenant_id, user_id, created_at, expires_at, revoked_at) ON trusted_devices TO acube_app;
GRANT SELECT ON external_identities TO acube_app;
GRANT SELECT (user_id, tenant_id, confirmed_at, created_at, confirmed_epoch, failed_attempts, locked_until, last_totp_step)
  ON mfa_totp_factors TO acube_app;
GRANT SELECT (id, tenant_id, user_id, used_at, created_at) ON mfa_recovery_codes TO acube_app;
GRANT SELECT (id, tenant_id, user_id, invited_by_user_id, created_at, expires_at, accepted_at, revoked_at) ON invitations TO acube_app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON users, roles, role_permissions, user_roles, user_role_branches FROM acube_app;
GRANT UPDATE (display_name) ON users TO acube_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM acube_app;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM acube_app;
-- 11.6: employee IDs and account links are never changed by acube_app. G1R-F1 (owner
-- decision, 2026-12-07; corrects section 8 and R-DB10-2 for these two tables): acube_app
-- has no direct write on employees or employee_positions at all. Edits go through
-- app.app_update_employee and position changes through app.app_change_employee_position,
-- which check employees.records.manage with branch scope.
REVOKE UPDATE ON employees FROM acube_app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON employee_positions FROM acube_app;
-- R3-F1 and Gate 1 F3 (owner decisions, 2026-12-07): acube_app cannot create, change or
-- delete branches directly. Creation goes through app.app_create_branch (createBranch) and
-- changes through app.app_update_branch (updateBranch), both needing
-- organization.structure.manage with scope all. acube_app keeps SELECT.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON branches FROM acube_app;
-- G1-1 (owner decision, 2026-12-07; corrects section 8): acube_app neither creates nor
-- deletes employee rows and cannot issue or move employee IDs. app.app_create_employee
-- is the only creation path; account links come only from 00009's admin_link_employee_user.
REVOKE INSERT, DELETE ON employees FROM acube_app;
REVOKE INSERT, UPDATE ON employee_id_sequences FROM acube_app;
-- G1-6 (owner decision, 2026-12-07): the database sets id, occurred_at and ip; acube_app
-- supplies only the event payload. The audit_actor policy still pins the actor.
REVOKE INSERT ON audit_events FROM acube_app;
GRANT INSERT (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details) ON audit_events TO acube_app;
GRANT SELECT, INSERT, DELETE ON oidc_sign_in_flows TO acube_auth;

-- ---------------------------------------------------------------------------
-- 8. acube_app functions (11.1: binding, session and self-service)
-- ---------------------------------------------------------------------------
-- +goose StatementBegin
CREATE FUNCTION app.app_touch_session() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; s public.organization_settings%ROWTYPE; mins integer;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN; END IF;
  SELECT * INTO s FROM public.organization_settings o WHERE o.tenant_id = b.tenant_id;
  mins := CASE WHEN app.user_is_privileged(b.tenant_id, b.user_id) THEN s.idle_timeout_privileged_minutes ELSE s.idle_timeout_minutes END;
  UPDATE public.sessions x
     SET idle_expires_at = least(now() + make_interval(mins => mins), x.absolute_expires_at), last_seen_at = now()
   WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id AND x.revoked_at IS NULL;
END
$$;

CREATE FUNCTION app.app_sign_out() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN; END IF;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id AND x.revoked_at IS NULL;
END
$$;

CREATE FUNCTION app.app_revoke_my_session(p_session_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN; END IF;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.id = p_session_id AND x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.revoked_at IS NULL;
END
$$;

CREATE FUNCTION app.app_rotate_session() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; old public.sessions%ROWTYPE; ns record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN NULL; END IF;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id AND x.revoked_at IS NULL
  RETURNING * INTO old;
  IF old.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO ns FROM app.create_session(old.tenant_id, old.user_id, old.keep_signed_in, old.mfa_verified_at,
                                           old.ip, old.user_agent, old.absolute_expires_at);
  RETURN ns.token;
END
$$;

-- Re-authentication helper for reauth assertions (9.2, 11.6): ctx is the bound session
-- ID (password) or "<session id>:<step>" (totp); cv must equal the current version of
-- the verified credential.
CREATE FUNCTION app.check_reauth(p_reauth app.assertion, b record) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v record; f public.mfa_totp_factors%ROWTYPE; cur bigint;
BEGIN
  IF p_reauth IS NULL OR p_reauth.amr NOT IN ('password', 'totp') THEN RETURN false; END IF;
  IF p_reauth.amr = 'password' THEN
    SELECT c.set_epoch INTO cur FROM public.password_credentials c WHERE c.tenant_id = b.tenant_id AND c.user_id = b.user_id;
    IF cur IS NULL OR p_reauth.cv IS DISTINCT FROM cur::text THEN RETURN false; END IF;
    SELECT * INTO v FROM app.verify_assertion(p_reauth, 'reauth', b.user_id, b.session_id::text, false);
    RETURN v.ok;
  END IF;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.tenant_id = b.tenant_id AND m.user_id = b.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF f.user_id IS NULL OR p_reauth.cv IS DISTINCT FROM f.confirmed_epoch::text THEN RETURN false; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_reauth, 'reauth', b.user_id, b.session_id::text, true);
  IF NOT v.ok OR v.step <= coalesce(f.last_totp_step, -1) THEN RETURN false; END IF;
  UPDATE public.mfa_totp_factors m SET last_totp_step = v.step WHERE m.user_id = f.user_id;
  RETURN true;
END
$$;

CREATE FUNCTION app.valid_password_hash(p_hash text) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_hash IS NOT NULL AND p_hash ~ '^\$argon2id\$v=19\$m=[0-9]{1,10},t=[0-9]{1,5},p=[0-9]{1,3}\$[A-Za-z0-9+/]{11,}\$[A-Za-z0-9+/]{16,}$'
         AND length(p_hash) <= 512  -- bounds the open-ended repetitions (regex counts stop at 255)
$$;

CREATE FUNCTION app.app_change_password(p_new_hash text, p_reauth app.assertion) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; old public.sessions%ROWTYPE; ns record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.valid_password_hash(p_new_hash) THEN RETURN NULL; END IF;
  PERFORM app.lock_company(b.tenant_id);
  IF NOT app.check_reauth(p_reauth, b) THEN RETURN NULL; END IF;
  SELECT * INTO old FROM public.sessions x WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id;
  INSERT INTO public.password_credentials (user_id, tenant_id, password_hash)
  VALUES (b.user_id, b.tenant_id, p_new_hash)
  ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, changed_at = now(),
                                      failed_attempts = 0, first_failed_at = NULL, locked_until = NULL;
  -- D10 revokes every session and device (trigger); for a first password, do it here.
  UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = b.tenant_id AND d.user_id = b.user_id AND d.revoked_at IS NULL;
  SELECT * INTO ns FROM app.create_session(b.tenant_id, b.user_id, old.keep_signed_in, old.mfa_verified_at,
                                           old.ip, old.user_agent, old.absolute_expires_at);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.password_changed', 'user', b.user_id);
  RETURN ns.token;
END
$$;

CREATE FUNCTION app.app_start_totp_enrolment(p_secret_ciphertext bytea) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_secret_ciphertext IS NULL OR length(p_secret_ciphertext) NOT BETWEEN 16 AND 1024 THEN RETURN; END IF;
  PERFORM app.lock_company(b.tenant_id);
  IF EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = b.user_id AND m.confirmed_at IS NOT NULL) THEN
    RETURN;
  END IF;
  INSERT INTO public.mfa_totp_factors (user_id, tenant_id, secret_ciphertext)
  VALUES (b.user_id, b.tenant_id, p_secret_ciphertext)
  ON CONFLICT (user_id) DO UPDATE SET secret_ciphertext = EXCLUDED.secret_ciphertext, created_at = now(),
                                      failed_attempts = 0, locked_until = NULL;
END
$$;

CREATE FUNCTION app.app_confirm_totp_enrolment(p_assertion app.assertion) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; f public.mfa_totp_factors%ROWTYPE; v record; codes text[];
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(b.tenant_id);
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = b.user_id AND m.tenant_id = b.tenant_id FOR UPDATE;
  IF f.user_id IS NULL OR f.confirmed_at IS NOT NULL THEN RETURN NULL; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'totp_enrol', b.user_id,
                                            encode(sha256(f.secret_ciphertext), 'hex'), true);
  IF NOT v.ok THEN RETURN NULL; END IF;
  UPDATE public.mfa_totp_factors m SET confirmed_at = now(), last_totp_step = v.step, failed_attempts = 0, locked_until = NULL
   WHERE m.user_id = b.user_id;
  DELETE FROM public.mfa_recovery_codes rc WHERE rc.tenant_id = b.tenant_id AND rc.user_id = b.user_id;
  codes := app.new_recovery_codes();
  INSERT INTO public.mfa_recovery_codes (tenant_id, user_id, code_hash)
  SELECT b.tenant_id, b.user_id, sha256(convert_to(c, 'UTF8')) FROM unnest(codes) c;
  UPDATE public.sessions x SET mfa_verified_at = now() WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id;
  -- An enrolled user never holds an unverified session (11.6): revoke the others.
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.id <> b.session_id
     AND x.mfa_verified_at IS NULL AND x.revoked_at IS NULL;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.totp_enabled', 'user', b.user_id);
  RETURN codes;
END
$$;

CREATE FUNCTION app.app_remove_totp(p_reauth app.assertion) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; s public.sessions%ROWTYPE; st public.organization_settings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN false; END IF;
  PERFORM app.lock_company(b.tenant_id);
  SELECT * INTO s FROM public.sessions x WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id;
  SELECT * INTO st FROM public.organization_settings o WHERE o.tenant_id = b.tenant_id;
  -- Two-step verified within the idle window.
  IF s.mfa_verified_at IS NULL OR s.mfa_verified_at < now() - make_interval(mins => st.idle_timeout_privileged_minutes) THEN
    RETURN false;
  END IF;
  IF NOT app.check_reauth(p_reauth, b) THEN RETURN false; END IF;
  DELETE FROM public.mfa_recovery_codes rc WHERE rc.tenant_id = b.tenant_id AND rc.user_id = b.user_id;
  DELETE FROM public.mfa_totp_factors m WHERE m.tenant_id = b.tenant_id AND m.user_id = b.user_id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.totp_removed', 'user', b.user_id);
  RETURN true;
END
$$;

CREATE FUNCTION app.app_regenerate_recovery_codes() RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; codes text[];
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN NULL; END IF;
  -- Company lock first, then the confirmed factor row, so a concurrent removal is ordered.
  PERFORM app.lock_company(b.tenant_id);
  PERFORM 1 FROM public.mfa_totp_factors m
   WHERE m.tenant_id = b.tenant_id AND m.user_id = b.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.sessions x WHERE x.id = b.session_id AND x.mfa_verified_at IS NOT NULL) THEN
    RETURN NULL;
  END IF;
  DELETE FROM public.mfa_recovery_codes rc WHERE rc.tenant_id = b.tenant_id AND rc.user_id = b.user_id;
  codes := app.new_recovery_codes();
  INSERT INTO public.mfa_recovery_codes (tenant_id, user_id, code_hash)
  SELECT b.tenant_id, b.user_id, sha256(convert_to(c, 'UTF8')) FROM unnest(codes) c;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.recovery_codes_regenerated', 'user', b.user_id);
  RETURN codes;
END
$$;

CREATE FUNCTION app.app_forget_trusted_device(p_device_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN; END IF;
  UPDATE public.trusted_devices d SET revoked_at = now()
   WHERE d.id = p_device_id AND d.tenant_id = b.tenant_id AND d.user_id = b.user_id AND d.revoked_at IS NULL;
END
$$;

-- link_google ctx: hex(sha256(len(issuer) ":" issuer len(subject) ":" subject)), lengths in UTF-8 octets.
CREATE FUNCTION app.google_ctx(p_issuer text, p_subject text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT encode(sha256(convert_to(octet_length(p_issuer)::text || ':' || p_issuer || octet_length(p_subject)::text || ':' || p_subject, 'UTF8')), 'hex')
$$;

CREATE FUNCTION app.app_link_google(p_issuer text, p_subject text, p_assertion app.assertion) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$'
     OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255 THEN
    RETURN false;
  END IF;
  PERFORM app.lock_company(b.tenant_id);
  IF EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN false;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', b.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN false; END IF;
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject) VALUES (b.tenant_id, b.user_id, p_issuer, p_subject);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.identity_linked', 'user', b.user_id);
  RETURN true;
END
$$;

-- users.manage, within the bound company. 00009 adds dominance and the
-- restricted-actor bar (11.8, 11.17).
CREATE FUNCTION app.admin_revoke_user_sessions(p_user_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; n integer;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('users.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = p_user_id AND x.revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.sessions_revoked', 'user', p_user_id, jsonb_build_object('count', n));
  RETURN n;
END
$$;
-- +goose StatementEnd

-- ---------------------------------------------------------------------------
-- 9. acube_auth functions (11.2). acube_auth holds no tenant-table privilege.
-- ---------------------------------------------------------------------------
DROP FUNCTION app.find_sign_in_account(text);
DROP FUNCTION app.find_external_identity(text, text);

-- +goose StatementBegin
CREATE FUNCTION app.find_sign_in_account(p_identifier text)
RETURNS TABLE (user_id uuid, tenant_id uuid, user_status text, password_hash text,
               failed_attempts integer, first_failed_at timestamptz, locked_until timestamptz, set_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT u.id, u.tenant_id, u.status, c.password_hash, c.failed_attempts, c.first_failed_at, c.locked_until, c.set_epoch
    FROM public.users u
    JOIN public.tenants t ON t.id = u.tenant_id AND t.status = 'active'
    LEFT JOIN public.password_credentials c ON c.user_id = u.id
   WHERE strpos(p_identifier, '@') > 0
     AND lower(u.email) = lower(btrim(p_identifier))
  UNION ALL
  SELECT u.id, u.tenant_id, u.status, c.password_hash, c.failed_attempts, c.first_failed_at, c.locked_until, c.set_epoch
    FROM public.employees e
    JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
    JOIN public.tenants t ON t.id = u.tenant_id AND t.status = 'active'
    LEFT JOIN public.password_credentials c ON c.user_id = u.id
   WHERE strpos(p_identifier, '@') = 0
     AND e.employee_code = upper(btrim(p_identifier))
$$;

CREATE FUNCTION app.find_external_identity(p_issuer text, p_subject text)
RETURNS TABLE (user_id uuid, linked_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.user_id, x.linked_epoch
    FROM public.external_identities x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.issuer = p_issuer AND x.subject = p_subject
$$;

-- Increments the counter and applies the organization's lockout. Cannot reset anything.
-- Gate 1 F2: also records auth.sign_in_failed for the targeted account, under the
-- unauthenticated actor (write_unauthenticated_audit). The company comes from the account;
-- an unknown account records nothing and returns the same empty result.
CREATE FUNCTION app.auth_record_sign_in_failure(p_user_id uuid, p_request_id text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.password_credentials%ROWTYPE; s public.organization_settings%ROWTYPE; n integer; t uuid;
BEGIN
  SELECT x.tenant_id INTO t FROM public.users x WHERE x.id = p_user_id;
  IF t IS NULL THEN RETURN; END IF;
  PERFORM app.write_unauthenticated_audit(t, 'auth.sign_in_failed', p_user_id, p_request_id);
  SELECT * INTO c FROM public.password_credentials x WHERE x.user_id = p_user_id FOR UPDATE;
  IF c.user_id IS NULL THEN RETURN; END IF;
  SELECT * INTO s FROM public.organization_settings o WHERE o.tenant_id = c.tenant_id;
  IF c.first_failed_at IS NULL OR c.first_failed_at < now() - make_interval(mins => s.lockout_window_minutes) THEN
    n := 1;
    UPDATE public.password_credentials x SET failed_attempts = 1, first_failed_at = now() WHERE x.user_id = p_user_id;
  ELSE
    n := c.failed_attempts + 1;
    UPDATE public.password_credentials x SET failed_attempts = n WHERE x.user_id = p_user_id;
  END IF;
  IF n >= s.lockout_threshold THEN
    UPDATE public.password_credentials x SET locked_until = greatest(coalesce(x.locked_until, now()), now() + make_interval(mins => s.lockout_duration_minutes))
     WHERE x.user_id = p_user_id;
  END IF;
END
$$;

CREATE FUNCTION app.auth_sign_in(p_assertion app.assertion, p_keep_signed_in boolean, p_trusted_device_token text,
                                 p_ip inet, p_user_agent text)
RETURNS TABLE (outcome text, session_token text, challenge_token text, two_step_verified boolean, enrolment_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  u        public.users%ROWTYPE;
  st       public.organization_settings%ROWTYPE;
  priv     boolean;
  enrolled boolean;
  device   boolean := false;
  v        record;
  ns       record;
  ctoken   text;
  cur      bigint;
BEGIN
  IF p_assertion IS NULL OR p_assertion.sub IS NULL THEN RETURN; END IF;
  SELECT x.tenant_id INTO u.tenant_id FROM public.users x WHERE x.id = p_assertion.sub;
  IF u.tenant_id IS NULL THEN RETURN; END IF;
  -- Company lock first (11.17), then re-read the account and credential under it, so a
  -- credential change that committed while this call waited is always seen (no stale cv).
  PERFORM app.lock_company(u.tenant_id);
  SELECT x.* INTO u FROM public.users x JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.id = p_assertion.sub AND x.status = 'active';
  IF u.id IS NULL THEN RETURN; END IF;
  -- The verified credential must be unchanged since the lookup (cv, 11.17).
  IF p_assertion.amr = 'password' THEN
    SELECT c.set_epoch INTO cur FROM public.password_credentials c
     WHERE c.user_id = u.id AND (c.locked_until IS NULL OR c.locked_until <= now()) FOR UPDATE;
  ELSIF p_assertion.amr = 'google' THEN
    SELECT x.linked_epoch INTO cur FROM public.external_identities x
     WHERE x.user_id = u.id AND x.linked_epoch::text = p_assertion.cv;
  END IF;
  IF cur IS NULL OR p_assertion.cv IS DISTINCT FROM cur::text THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'sign_in', u.id, '-', false);
  IF NOT v.ok THEN RETURN; END IF;
  SELECT * INTO st FROM public.organization_settings o WHERE o.tenant_id = u.tenant_id;
  -- 1. Reset the failure counter.
  UPDATE public.password_credentials c SET failed_attempts = 0, first_failed_at = NULL, locked_until = NULL WHERE c.user_id = u.id;
  -- 2. Privilege is derived in the database.
  priv := app.user_is_privileged(u.tenant_id, u.id);
  -- 3. No "keep me signed in" for privileged users, or when the organization disabled it.
  IF coalesce(p_keep_signed_in, false) AND (priv OR st.keep_signed_in_days = 0) THEN RETURN; END IF;
  -- 4. Trusted device: same user and company, unrevoked, unexpired.
  IF p_trusted_device_token IS NOT NULL THEN
    device := EXISTS (SELECT 1 FROM public.trusted_devices d
                       WHERE d.token_hash = app.token_hash(p_trusted_device_token)
                         AND d.tenant_id = u.tenant_id AND d.user_id = u.id
                         AND d.revoked_at IS NULL AND d.expires_at > now());
  END IF;
  enrolled := EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = u.id AND m.confirmed_at IS NOT NULL);
  -- 5. Enrolled and no valid trusted device: a challenge, never a session.
  IF enrolled AND NOT device THEN
    ctoken := app.new_token();
    INSERT INTO public.two_step_challenges (tenant_id, user_id, token_hash, expires_at, sign_in_assertion_id, sign_in_amr, sign_in_cv)
    VALUES (u.tenant_id, u.id, app.token_hash(ctoken),
            now() + make_interval(secs => app.require_parameter('two_step_challenge_seconds')),
            p_assertion.aid, p_assertion.amr, p_assertion.cv::bigint);
    RETURN QUERY SELECT 'two_step_required'::text, NULL::text, ctoken, false, false;
    RETURN;
  END IF;
  -- 6. A session, verified only with a valid trusted device.
  SELECT * INTO ns FROM app.create_session(u.tenant_id, u.id, coalesce(p_keep_signed_in, false),
                                           CASE WHEN device THEN now() END, p_ip, p_user_agent);
  RETURN QUERY SELECT 'session'::text, ns.token, NULL::text, device, (priv AND NOT enrolled);
END
$$;

-- Finds an open challenge by raw token: unexpired, unconsumed, unrevoked, active user and company.
CREATE FUNCTION app.find_challenge(p_challenge_token text) RETURNS public.two_step_challenges
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.* FROM public.two_step_challenges c
    JOIN public.users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = c.tenant_id AND t.status = 'active'
   WHERE c.token_hash = app.token_hash(p_challenge_token)
     AND c.consumed_at IS NULL AND c.revoked_at IS NULL AND c.expires_at > now()
$$;

CREATE FUNCTION app.auth_two_step_context(p_challenge_token text)
RETURNS TABLE (challenge_id uuid, secret_ciphertext bytea, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.id, m.secret_ciphertext, m.locked_until
    FROM app.find_challenge(p_challenge_token) c
    JOIN public.mfa_totp_factors m ON m.user_id = c.user_id AND m.confirmed_at IS NOT NULL
   WHERE c.id IS NOT NULL
$$;

-- Two-step lock (BR-SEC-001: otp_max_attempts, then otp_lock_minutes).
CREATE FUNCTION app.record_totp_failure(p_tenant uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.organization_settings%ROWTYPE; f public.mfa_totp_factors%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.organization_settings o WHERE o.tenant_id = p_tenant;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = p_user FOR UPDATE;
  IF f.user_id IS NULL THEN RETURN; END IF;
  IF f.locked_until IS NOT NULL AND f.locked_until <= now() THEN
    f.failed_attempts := 0;
  END IF;
  UPDATE public.mfa_totp_factors m
     SET failed_attempts = f.failed_attempts + 1,
         locked_until = CASE WHEN f.failed_attempts + 1 >= s.otp_max_attempts
                             THEN now() + make_interval(mins => s.otp_lock_minutes) ELSE m.locked_until END
   WHERE m.user_id = p_user;
END
$$;

-- Gate 1 F2: also records auth.two_step_failed (unauthenticated actor) for a valid challenge.
CREATE FUNCTION app.auth_record_two_step_failure(p_challenge_token text, p_request_id text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.two_step_challenges;
BEGIN
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  PERFORM app.write_unauthenticated_audit(c.tenant_id, 'auth.two_step_failed', c.user_id, p_request_id);
  PERFORM app.record_totp_failure(c.tenant_id, c.user_id);
END
$$;

-- Completes a challenge: creates a two-step verified session and optionally a trusted device.
CREATE FUNCTION app.finish_challenge(c public.two_step_challenges, p_trust_device boolean, p_ip inet, p_ua text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE ns record; s public.organization_settings%ROWTYPE; dtoken text;
BEGIN
  UPDATE public.two_step_challenges x SET consumed_at = now() WHERE x.id = c.id;
  UPDATE public.mfa_totp_factors m SET failed_attempts = 0, locked_until = NULL WHERE m.user_id = c.user_id;
  SELECT * INTO ns FROM app.create_session(c.tenant_id, c.user_id, false, now(), p_ip, p_ua);
  SELECT * INTO s FROM public.organization_settings o WHERE o.tenant_id = c.tenant_id;
  IF coalesce(p_trust_device, false) AND s.trusted_device_days > 0 THEN
    dtoken := app.new_token();
    INSERT INTO public.trusted_devices (tenant_id, user_id, token_hash, expires_at)
    VALUES (c.tenant_id, c.user_id, app.token_hash(dtoken), now() + make_interval(days => s.trusted_device_days));
  END IF;
  RETURN QUERY SELECT ns.token, dtoken;
END
$$;

CREATE FUNCTION app.auth_complete_two_step(p_challenge_token text, p_assertion app.assertion, p_trust_device boolean,
                                           p_ip inet, p_user_agent text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.two_step_challenges; f public.mfa_totp_factors%ROWTYPE; v record; cur bigint;
BEGIN
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  PERFORM app.lock_company(c.tenant_id);
  -- Re-read under the company lock.
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = c.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF f.user_id IS NULL OR (f.locked_until IS NOT NULL AND f.locked_until > now()) THEN RETURN; END IF;
  -- Step A (11.17): the stored sign-in cv must still be current, and the TOTP cv must
  -- equal the factor's confirmed_epoch.
  IF c.sign_in_amr = 'password' THEN
    SELECT p.set_epoch INTO cur FROM public.password_credentials p WHERE p.user_id = c.user_id;
  ELSE
    SELECT x.linked_epoch INTO cur FROM public.external_identities x WHERE x.user_id = c.user_id AND x.linked_epoch = c.sign_in_cv;
  END IF;
  IF cur IS DISTINCT FROM c.sign_in_cv OR p_assertion.cv IS DISTINCT FROM f.confirmed_epoch::text THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'two_step', c.user_id, c.id::text, true);
  IF NOT v.ok OR v.step <= coalesce(f.last_totp_step, -1) THEN RETURN; END IF;
  UPDATE public.mfa_totp_factors m SET last_totp_step = v.step WHERE m.user_id = c.user_id;
  RETURN QUERY SELECT * FROM app.finish_challenge(c, p_trust_device, p_ip, p_user_agent);
END
$$;

CREATE FUNCTION app.auth_complete_two_step_recovery(p_challenge_token text, p_recovery_code text, p_trust_device boolean,
                                                    p_ip inet, p_user_agent text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.two_step_challenges; f public.mfa_totp_factors%ROWTYPE; code_id uuid; cur bigint;
BEGIN
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  PERFORM app.lock_company(c.tenant_id);
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = c.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF f.user_id IS NULL OR (f.locked_until IS NOT NULL AND f.locked_until > now()) THEN RETURN; END IF;
  -- Step A (11.17), as on the TOTP path: the stored sign-in cv must still be current.
  IF c.sign_in_amr = 'password' THEN
    SELECT p.set_epoch INTO cur FROM public.password_credentials p WHERE p.user_id = c.user_id;
  ELSE
    SELECT x.linked_epoch INTO cur FROM public.external_identities x WHERE x.user_id = c.user_id AND x.linked_epoch = c.sign_in_cv;
  END IF;
  IF cur IS DISTINCT FROM c.sign_in_cv THEN RETURN; END IF;
  SELECT rc.id INTO code_id FROM public.mfa_recovery_codes rc
   WHERE rc.tenant_id = c.tenant_id AND rc.user_id = c.user_id AND rc.used_at IS NULL
     AND rc.code_hash = sha256(convert_to(coalesce(p_recovery_code, ''), 'UTF8'))
   FOR UPDATE;
  IF code_id IS NULL THEN
    PERFORM app.record_totp_failure(c.tenant_id, c.user_id);
    RETURN;
  END IF;
  UPDATE public.mfa_recovery_codes rc SET used_at = now() WHERE rc.id = code_id;
  PERFORM app.write_audit(c.tenant_id, 'user', c.user_id, 'auth.recovery_code_used', 'user', c.user_id);
  RETURN QUERY SELECT * FROM app.finish_challenge(c, p_trust_device, p_ip, p_user_agent);
END
$$;

-- Finds an open invitation by raw token for an invited user in an active company.
CREATE FUNCTION app.find_open_invitation(p_token text) RETURNS public.invitations
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.* FROM public.invitations i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id AND u.status = 'invited'
    JOIN public.tenants t ON t.id = i.tenant_id AND t.status = 'active'
   WHERE i.token_hash = app.token_hash(p_token)
     AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
$$;

CREATE FUNCTION app.auth_inspect_invitation(p_token text)
RETURNS TABLE (organization_name text, email text, display_name text, expires_at timestamptz, sign_in_methods text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.name, u.email, u.display_name, i.expires_at, ARRAY['password', 'google']
    FROM app.find_open_invitation(p_token) i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id
    JOIN public.tenants t ON t.id = i.tenant_id
   WHERE i.id IS NOT NULL
$$;

CREATE FUNCTION app.auth_accept_invitation(p_token text, p_password_hash text, p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; ns record;
BEGIN
  IF NOT app.valid_password_hash(p_password_hash) THEN RETURN NULL; END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.password_credentials (user_id, tenant_id, password_hash) VALUES (i.user_id, i.tenant_id, p_password_hash)
  ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, changed_at = now();
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id);
  RETURN ns.token;
END
$$;

CREATE FUNCTION app.auth_accept_invitation_google(p_token text, p_issuer text, p_subject text, p_assertion app.assertion,
                                                  p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; v record; ns record;
BEGIN
  IF p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$' OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255 THEN
    RETURN NULL;
  END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', i.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN NULL; END IF;
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject) VALUES (i.tenant_id, i.user_id, p_issuer, p_subject);
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id, '{"method": "google"}');
  RETURN ns.token;
END
$$;

-- Sets the password from a raw reset token; D10 revokes sessions and devices. No session is created.
CREATE FUNCTION app.auth_confirm_password_reset(p_token text, p_password_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r public.password_reset_tokens%ROWTYPE;
BEGIN
  IF NOT app.valid_password_hash(p_password_hash) THEN RETURN false; END IF;
  SELECT x.* INTO r FROM public.password_reset_tokens x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_token) AND x.used_at IS NULL AND x.expires_at > now();
  IF r.id IS NULL THEN RETURN false; END IF;
  PERFORM app.lock_company(r.tenant_id);
  UPDATE public.password_reset_tokens x SET used_at = now() WHERE x.id = r.id AND x.used_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.password_credentials (user_id, tenant_id, password_hash) VALUES (r.user_id, r.tenant_id, p_password_hash)
  ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, changed_at = now(),
                                      failed_attempts = 0, first_failed_at = NULL, locked_until = NULL;
  UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = r.tenant_id AND x.user_id = r.user_id AND x.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = r.tenant_id AND d.user_id = r.user_id AND d.revoked_at IS NULL;
  PERFORM app.write_audit(r.tenant_id, 'user', r.user_id, 'auth.password_reset_completed', 'user', r.user_id);
  RETURN true;
END
$$;
-- +goose StatementEnd

-- ---------------------------------------------------------------------------
-- 10. acube_platform functions (11.3, 11.6). acube_platform holds no table privilege.
-- ---------------------------------------------------------------------------
-- +goose StatementBegin
-- Validates a raw platform session token: unrevoked, idle and absolute expiry in the
-- future, admin active; optionally two-step verified.
CREATE FUNCTION app.platform_check(p_token text, p_verified boolean) RETURNS public.platform_sessions
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.* FROM public.platform_sessions s
    JOIN public.platform_users a ON a.id = s.platform_user_id AND a.status = 'active'
   WHERE s.token_hash = app.token_hash(p_token)
     AND s.revoked_at IS NULL AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
     AND (NOT p_verified OR s.mfa_verified_at IS NOT NULL)
$$;

CREATE FUNCTION app.platform_new_session(p_admin uuid, p_mfa timestamptz, p_ip inet, p_ua text,
                                         p_absolute timestamptz DEFAULT NULL, OUT session_id uuid, OUT token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE absolute timestamptz;
BEGIN
  absolute := coalesce(p_absolute, now() + make_interval(hours => app.require_parameter('platform_absolute_hours')));
  token := app.new_token();
  INSERT INTO public.platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at, ip, user_agent)
  VALUES (p_admin, app.token_hash(token),
          least(now() + make_interval(mins => app.require_parameter('platform_idle_minutes')), absolute),
          absolute, p_mfa, p_ip, left(p_ua, 512))
  RETURNING id INTO session_id;
END
$$;

CREATE FUNCTION app.platform_find_account(p_email text)
RETURNS TABLE (admin_id uuid, status text, password_hash text, failed_attempts integer, first_failed_at timestamptz, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.id, a.status, a.password_hash, a.failed_attempts, a.first_failed_at, a.locked_until
    FROM public.platform_users a WHERE lower(a.email) = lower(btrim(p_email))
$$;

CREATE FUNCTION app.platform_record_sign_in_failure(p_admin_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.platform_users%ROWTYPE; n integer;
  threshold integer := app.require_parameter('platform_lockout_threshold');
  window_m  integer := app.require_parameter('platform_lockout_window_minutes');
  lock_m    integer := app.require_parameter('platform_lockout_minutes');
BEGIN
  SELECT * INTO a FROM public.platform_users x WHERE x.id = p_admin_id FOR UPDATE;
  IF a.id IS NULL THEN RETURN; END IF;
  IF a.first_failed_at IS NULL OR a.first_failed_at < now() - make_interval(mins => window_m) THEN
    n := 1;
    UPDATE public.platform_users x SET failed_attempts = 1, first_failed_at = now() WHERE x.id = a.id;
  ELSE
    n := a.failed_attempts + 1;
    UPDATE public.platform_users x SET failed_attempts = n WHERE x.id = a.id;
  END IF;
  IF n >= threshold THEN
    UPDATE public.platform_users x SET locked_until = now() + make_interval(mins => lock_m) WHERE x.id = a.id;
  END IF;
END
$$;

CREATE FUNCTION app.platform_sign_in(p_assertion app.assertion, p_ip inet, p_user_agent text)
RETURNS TABLE (session_token text, authenticator_confirmed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.platform_users%ROWTYPE; v record; ns record;
BEGIN
  -- 1 purpose and amr (verify_assertion); 2 active admin; 3 lockout; 4 consume with reset and session.
  IF p_assertion IS NULL OR p_assertion.purpose IS DISTINCT FROM 'platform_sign_in' OR p_assertion.amr IS DISTINCT FROM 'password' THEN RETURN; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = p_assertion.sub AND x.status = 'active' FOR UPDATE;
  IF a.id IS NULL OR (a.locked_until IS NOT NULL AND a.locked_until > now()) THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'platform_sign_in', a.id, '-', false);
  IF NOT v.ok THEN RETURN; END IF;
  UPDATE public.platform_users x SET failed_attempts = 0, first_failed_at = NULL, locked_until = NULL WHERE x.id = a.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, NULL, p_ip, p_user_agent);
  PERFORM app.write_platform_audit(a.id, 'platform.sign_in_succeeded', NULL);
  RETURN QUERY SELECT ns.token, (a.totp_confirmed_at IS NOT NULL);
END
$$;

CREATE FUNCTION app.platform_session(p_token text)
RETURNS TABLE (session_id uuid, admin_id uuid, email text, display_name text, two_step_verified boolean,
               authenticator_confirmed boolean, idle_expires_at timestamptz, absolute_expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.id, a.id, a.email, a.display_name, s.mfa_verified_at IS NOT NULL, a.totp_confirmed_at IS NOT NULL,
         s.idle_expires_at, s.absolute_expires_at
    FROM app.platform_check(p_token, false) s JOIN public.platform_users a ON a.id = s.platform_user_id
   WHERE s.id IS NOT NULL
$$;

CREATE FUNCTION app.platform_sign_out(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.signed_out', NULL);
END
$$;

-- 11.6: with no confirmed authenticator, enrolment needs the operator's one-time token,
-- so a stolen platform password alone never yields a verified session.
CREATE FUNCTION app.platform_start_totp_enrolment(p_token text, p_enrolment_token text, p_secret_ciphertext bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL OR p_secret_ciphertext IS NULL OR length(p_secret_ciphertext) NOT BETWEEN 16 AND 1024 THEN RETURN false; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NOT NULL OR a.enrolment_token_hash IS NULL
     OR a.enrolment_token_hash IS DISTINCT FROM app.token_hash(p_enrolment_token) THEN
    RETURN false;
  END IF;
  UPDATE public.platform_users x SET totp_secret_ciphertext = p_secret_ciphertext, otp_failed_attempts = 0, otp_locked_until = NULL
   WHERE x.id = a.id;
  PERFORM app.write_platform_audit(a.id, 'platform.totp_enrolment_started', NULL);
  RETURN true;
END
$$;

CREATE FUNCTION app.platform_confirm_totp_enrolment(p_token text, p_assertion app.assertion)
RETURNS TABLE (session_token text, codes text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; v record; ns record; c text[];
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NOT NULL OR a.totp_secret_ciphertext IS NULL OR a.enrolment_token_hash IS NULL THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'platform_totp_enrol', a.id,
                                            encode(sha256(a.totp_secret_ciphertext), 'hex'), true);
  IF NOT v.ok THEN RETURN; END IF;
  UPDATE public.platform_users x SET totp_confirmed_at = now(), last_totp_step = v.step, enrolment_token_hash = NULL,
                                      otp_failed_attempts = 0, otp_locked_until = NULL
   WHERE x.id = a.id;
  DELETE FROM public.platform_recovery_codes rc WHERE rc.platform_user_id = a.id;
  c := app.new_recovery_codes();
  INSERT INTO public.platform_recovery_codes (platform_user_id, code_hash) SELECT a.id, sha256(convert_to(x, 'UTF8')) FROM unnest(c) x;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, now(), s.ip, s.user_agent, s.absolute_expires_at);
  PERFORM app.write_platform_audit(a.id, 'platform.totp_enabled', NULL);
  RETURN QUERY SELECT ns.token, c;
END
$$;

CREATE FUNCTION app.platform_two_step_context(p_token text)
RETURNS TABLE (secret_ciphertext bytea, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.totp_secret_ciphertext, a.otp_locked_until
    FROM app.platform_check(p_token, false) s JOIN public.platform_users a ON a.id = s.platform_user_id
   WHERE s.id IS NOT NULL AND a.totp_confirmed_at IS NOT NULL
$$;

CREATE FUNCTION app.platform_otp_failure(p_admin uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.platform_users%ROWTYPE; n integer;
  max_attempts integer := app.require_parameter('platform_otp_max_attempts');
  lock_m       integer := app.require_parameter('platform_otp_lock_minutes');
BEGIN
  SELECT * INTO a FROM public.platform_users x WHERE x.id = p_admin FOR UPDATE;
  IF a.id IS NULL THEN RETURN; END IF;
  n := CASE WHEN a.otp_locked_until IS NOT NULL AND a.otp_locked_until <= now() THEN 0 ELSE a.otp_failed_attempts END + 1;
  UPDATE public.platform_users x
     SET otp_failed_attempts = n,
         otp_locked_until = CASE WHEN n >= max_attempts THEN now() + make_interval(mins => lock_m) ELSE x.otp_locked_until END
   WHERE x.id = a.id;
END
$$;

CREATE FUNCTION app.platform_record_two_step_failure(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  PERFORM app.platform_otp_failure(s.platform_user_id);
END
$$;

CREATE FUNCTION app.platform_complete_two_step(p_token text, p_assertion app.assertion) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; v record; ns record;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NULL OR (a.otp_locked_until IS NOT NULL AND a.otp_locked_until > now()) THEN RETURN NULL; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'platform_two_step', a.id, s.id::text, true);
  IF NOT v.ok OR v.step <= coalesce(a.last_totp_step, -1) THEN RETURN NULL; END IF;
  UPDATE public.platform_users x SET last_totp_step = v.step, otp_failed_attempts = 0, otp_locked_until = NULL WHERE x.id = a.id;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, now(), s.ip, s.user_agent, s.absolute_expires_at);
  PERFORM app.write_platform_audit(a.id, 'platform.two_step_succeeded', NULL);
  RETURN ns.token;
END
$$;

CREATE FUNCTION app.platform_complete_two_step_recovery(p_token text, p_recovery_code text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; code_id uuid; ns record;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NULL OR (a.otp_locked_until IS NOT NULL AND a.otp_locked_until > now()) THEN RETURN NULL; END IF;
  SELECT rc.id INTO code_id FROM public.platform_recovery_codes rc
   WHERE rc.platform_user_id = a.id AND rc.used_at IS NULL
     AND rc.code_hash = sha256(convert_to(coalesce(p_recovery_code, ''), 'UTF8'))
   FOR UPDATE;
  IF code_id IS NULL THEN
    PERFORM app.platform_otp_failure(a.id);
    RETURN NULL;
  END IF;
  UPDATE public.platform_recovery_codes rc SET used_at = now() WHERE rc.id = code_id;
  UPDATE public.platform_users x SET otp_failed_attempts = 0, otp_locked_until = NULL WHERE x.id = a.id;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, now(), s.ip, s.user_agent, s.absolute_expires_at);
  PERFORM app.write_platform_audit(a.id, 'platform.recovery_code_used', NULL);
  RETURN ns.token;
END
$$;

CREATE FUNCTION app.platform_regenerate_recovery_codes(p_token text) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; c text[];
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN RETURN NULL; END IF;
  DELETE FROM public.platform_recovery_codes rc WHERE rc.platform_user_id = s.platform_user_id;
  c := app.new_recovery_codes();
  INSERT INTO public.platform_recovery_codes (platform_user_id, code_hash)
  SELECT s.platform_user_id, sha256(convert_to(x, 'UTF8')) FROM unnest(c) x;
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.recovery_codes_regenerated', NULL);
  RETURN c;
END
$$;

CREATE FUNCTION app.platform_list_tenants(p_token text, p_status text, p_after_id uuid, p_page_size integer)
RETURNS TABLE (id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text,
               timezone text, suspended_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size NOT BETWEEN 1 AND 100
     OR (p_status IS NOT NULL AND p_status NOT IN ('active', 'suspended')) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.legal_name, t.slug, t.employee_id_prefix, t.status, t.timezone, t.suspended_at, t.created_at
    FROM public.tenants t
   WHERE (p_status IS NULL OR t.status = p_status) AND (p_after_id IS NULL OR t.id > p_after_id)
   ORDER BY t.id LIMIT p_page_size;
END
$$;

CREATE FUNCTION app.platform_list_audit_events(p_token text, p_after_id uuid, p_page_size integer)
RETURNS TABLE (id uuid, occurred_at timestamptz, platform_user_id uuid, action text, target_tenant_id uuid, details jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size NOT BETWEEN 1 AND 100 THEN RETURN; END IF;
  RETURN QUERY
  SELECT e.id, e.occurred_at, e.platform_user_id, e.action, e.target_tenant_id, e.details
    FROM public.platform_audit_events e
   WHERE p_after_id IS NULL OR e.id < p_after_id
   ORDER BY e.id DESC LIMIT p_page_size;
END
$$;

-- ---------------------------------------------------------------------------
-- 11. Owner-only functions (11.4, 11.6). No runtime grant.
-- ---------------------------------------------------------------------------
CREATE FUNCTION app.install_assertion_key(p_kid text, p_secret bytea) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE app.assertion_keys k SET status = 'verify_only' WHERE k.status = 'active';
  INSERT INTO app.assertion_keys (kid, secret, status) VALUES (p_kid, p_secret, 'active');
END
$$;

CREATE FUNCTION app.retire_assertion_key(p_kid text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE app.assertion_keys k SET status = 'retired', retired_at = now() WHERE k.kid = p_kid AND k.status <> 'retired';
END
$$;

CREATE FUNCTION app.purge_consumed_assertions() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  DELETE FROM app.consumed_assertions c WHERE c.expires_at < now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;

CREATE FUNCTION app.purge_stale_bindings() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  DELETE FROM app.tenant_bindings b WHERE NOT EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.pid = b.backend_pid);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;

-- Platform admin provisioning by the operator (11.6). The enrolment token is single
-- use and replaced on every reset; no lifetime is defined by the design.
CREATE FUNCTION app.create_platform_admin(p_email text, p_display_name text, p_password_hash text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t text := app.new_token();
BEGIN
  IF NOT app.valid_password_hash(p_password_hash) THEN
    RAISE EXCEPTION 'invalid password hash format' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.platform_users (email, display_name, password_hash, enrolment_token_hash)
  VALUES (btrim(p_email), p_display_name, p_password_hash, app.token_hash(t));
  RETURN t;
END
$$;

CREATE FUNCTION app.set_platform_admin_status(p_admin_id uuid, p_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.platform_users a SET status = p_status WHERE a.id = p_admin_id;
  IF p_status = 'disabled' THEN
    UPDATE public.platform_sessions s SET revoked_at = now() WHERE s.platform_user_id = p_admin_id AND s.revoked_at IS NULL;
  END IF;
END
$$;

CREATE FUNCTION app.reset_platform_admin_password(p_admin_id uuid, p_password_hash text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t text := app.new_token();
BEGIN
  IF NOT app.valid_password_hash(p_password_hash) THEN
    RAISE EXCEPTION 'invalid password hash format' USING ERRCODE = '22023';
  END IF;
  UPDATE public.platform_users a
     SET password_hash = p_password_hash, enrolment_token_hash = app.token_hash(t),
         totp_secret_ciphertext = NULL, totp_confirmed_at = NULL, last_totp_step = NULL,
         failed_attempts = 0, first_failed_at = NULL, locked_until = NULL, otp_failed_attempts = 0, otp_locked_until = NULL
   WHERE a.id = p_admin_id;
  DELETE FROM public.platform_recovery_codes rc WHERE rc.platform_user_id = p_admin_id;
  UPDATE public.platform_sessions s SET revoked_at = now() WHERE s.platform_user_id = p_admin_id AND s.revoked_at IS NULL;
  RETURN t;
END
$$;
-- +goose StatementEnd

-- ---------------------------------------------------------------------------
-- 11b. Gate 1 corrections (owner decisions G1-1 and G1-6, 2026-12-07)
-- ---------------------------------------------------------------------------
-- Employee IDs come only from the sequence, in the bound company's prefix. Unchanged
-- behaviour from 00002; hardened to a pinned search_path and qualified names, because it
-- now runs only inside app.app_create_employee (owner-only, no runtime grant).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.next_employee_code() RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tid      uuid := app.current_tenant_id();
  issued   integer;
  prefix   text;
BEGIN
  IF tid IS NULL THEN
    RAISE EXCEPTION 'no tenant is set' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.employee_id_sequences s SET next_value = s.next_value + 1
   WHERE s.tenant_id = tid
  RETURNING s.next_value - 1 INTO issued;
  IF issued IS NULL THEN
    RAISE EXCEPTION 'no employee ID sequence for this tenant' USING ERRCODE = 'P0002';
  END IF;
  SELECT t.employee_id_prefix INTO prefix FROM public.tenants t WHERE t.id = tid;
  RETURN prefix || '-' || lpad(issued::text, 6, '0');
END
$$;
-- +goose StatementEnd

-- Employee identity (G1-1): for every role, the owner and superuser included, an
-- employee's ID, row ID and company never change after creation (superusers excepted: they
-- can disable triggers), and an inserted ID must
-- carry the row's own company prefix.
-- +goose StatementBegin
CREATE FUNCTION app.guard_employee_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE prefix text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.employee_code IS DISTINCT FROM OLD.employee_code THEN
      RAISE EXCEPTION 'employee identity is immutable' USING ERRCODE = 'ACB05';
    END IF;
    RETURN NEW;
  END IF;
  SELECT t.employee_id_prefix INTO prefix FROM public.tenants t WHERE t.id = NEW.tenant_id;
  IF prefix IS NULL OR NEW.employee_code IS NULL OR left(NEW.employee_code, length(prefix) + 1) <> prefix || '-' THEN
    RAISE EXCEPTION 'employee ID must use the company''s own prefix' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- Fires on every insert and update (no column list) and is named to run after every
-- other BEFORE trigger, so no earlier trigger can change the identity after the check.
-- Not a defence against a superuser, who can disable triggers.
CREATE TRIGGER zz_guard_identity BEFORE INSERT OR UPDATE ON employees
  FOR EACH ROW EXECUTE FUNCTION app.guard_employee_identity();

-- Employee-record authority (G1-1, G1R-F1): the bound user holds employees.records.manage
-- through the shared check (which applies the 11.5 two-step rule) by a grant that covers
-- the branch: all_branches, or a user_role_branches row of that same grant (contract
-- scopes branch and all). A NULL branch (an employee without a current position) is
-- covered only by an all-branches grant. Internal: no runtime role may call it.
-- +goose StatementBegin
CREATE FUNCTION app.records_manage_covers(p_branch_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_has_permission('employees.records.manage') AND EXISTS (
    SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id()
       AND rp.permission_code = 'employees.records.manage'
       AND (ur.all_branches OR EXISTS (SELECT 1 FROM public.user_role_branches urb
                                        WHERE urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
                                          AND urb.branch_id = p_branch_id)))
$$;
-- +goose StatementEnd

-- G1R-F6 (owner rule, 2026-12-07): new employees and new positions only in an active
-- branch. The status is read here, never taken from the caller, and the branch row is
-- share-locked so a concurrent closure waits for this transaction (or this one sees it).
-- A branch outside the company is left to the composite foreign key (23503). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.require_active_branch(p_tenant uuid, p_branch_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE st text;
BEGIN
  SELECT br.status INTO st FROM public.branches br WHERE br.tenant_id = p_tenant AND br.id = p_branch_id FOR SHARE;
  IF FOUND AND st <> 'active' THEN
    RAISE EXCEPTION 'branch is not active' USING ERRCODE = '22023';
  END IF;
END
$$;
-- +goose StatementEnd

-- The only employee creation path (G1-1; contract operation createEmployee). The bound
-- user needs employees.records.manage through a grant covering the position's branch
-- (all_branches or user_role_branches; contract scopes branch and all). Initial status is
-- probation or active (contract EmployeeCreate). The company comes from the binding, the
-- ID from the sequence, and no sign-in account is linked. Creates the first position from
-- the joining date and writes the operation's audit event (employee.created).
-- +goose StatementBegin
CREATE FUNCTION app.app_create_employee(p_first_name text, p_middle_name text, p_last_name text, p_preferred_name text,
                                        p_work_email text, p_mobile_phone text, p_birth_date date, p_joining_date date,
                                        p_status text, p_branch_id uuid, p_department_id uuid, p_designation_id uuid,
                                        p_reporting_manager_id uuid)
RETURNS TABLE (employee_id uuid, employee_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e_id uuid; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  -- The shared check: permission (with the 11.5 two-step rule) and branch scope.
  IF b.session_id IS NULL OR p_branch_id IS NULL OR NOT app.records_manage_covers(p_branch_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('probation', 'active') THEN
    RAISE EXCEPTION 'initial status must be probation or active' USING ERRCODE = '22023';
  END IF;
  -- Contract dates are calendar dates (format: date): 'infinity' and '-infinity' are refused.
  IF NOT isfinite(coalesce(p_joining_date, '2000-01-01')) OR NOT isfinite(coalesce(p_birth_date, '2000-01-01')) THEN
    RAISE EXCEPTION 'dates must be calendar dates' USING ERRCODE = '22023';
  END IF;
  PERFORM app.require_active_branch(b.tenant_id, p_branch_id);
  code := app.next_employee_code();
  INSERT INTO public.employees (tenant_id, user_id, employee_code, first_name, middle_name, last_name, preferred_name,
                                work_email, mobile_phone, birth_date, joining_date, status)
  VALUES (b.tenant_id, NULL, code, p_first_name, p_middle_name, p_last_name, p_preferred_name,
          p_work_email, p_mobile_phone, p_birth_date, p_joining_date, p_status)
  RETURNING id INTO e_id;
  INSERT INTO public.employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
  VALUES (b.tenant_id, e_id, p_joining_date, p_branch_id, p_department_id, p_designation_id, p_reporting_manager_id);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.created', 'employee', e_id,
                          jsonb_build_object('employee_code', code));
  RETURN QUERY SELECT e_id, code;
END
$$;
-- +goose StatementEnd

-- Employee edits (G1R-F1; contract operation updateEmployee). The eight fields of
-- EmployeePatch are replaced by the values given: the application merges the PATCH body
-- into the record it read, and passes that record's version (updated_at, its If-Match
-- value). Status, exit date, account link, employee ID, row ID and company cannot change
-- here. The employee is locked; a version that is no longer current raises ACB06 (412).
-- The audit event records which fields changed, not their values.
-- +goose StatementBegin
CREATE FUNCTION app.app_update_employee(p_employee_id uuid, p_expected_updated_at timestamptz,
                                        p_first_name text, p_middle_name text, p_last_name text, p_preferred_name text,
                                        p_work_email text, p_mobile_phone text, p_birth_date date, p_joining_date date)
RETURNS SETOF public.employees
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e public.employees; br uuid; d date; changed text[] := '{}';
BEGIN
  SELECT * INTO b FROM app.current_binding();
  -- Permission before the row lock, so a user without it cannot hold employee rows.
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('employees.records.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO e FROM public.employees x WHERE x.tenant_id = b.tenant_id AND x.id = p_employee_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- Scope: the branch of the position in effect on the company's business date (decision
  -- 2), not a scheduled one; positions change only under this lock.
  d := app.company_today(b.tenant_id);
  SELECT p.branch_id INTO br FROM public.employee_positions p
   WHERE p.tenant_id = b.tenant_id AND p.employee_id = e.id
     AND p.effective_from <= d AND (p.effective_to IS NULL OR p.effective_to > d);
  IF NOT app.records_manage_covers(br) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF e.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'employee record is stale' USING ERRCODE = 'ACB06';
  END IF;
  -- Contract dates are calendar dates (format: date): 'infinity' and '-infinity' are refused.
  IF NOT isfinite(coalesce(p_joining_date, '2000-01-01')) OR NOT isfinite(coalesce(p_birth_date, '2000-01-01')) THEN
    RAISE EXCEPTION 'dates must be calendar dates' USING ERRCODE = '22023';
  END IF;
  IF e.first_name IS DISTINCT FROM p_first_name THEN changed := changed || 'first_name'::text; END IF;
  IF e.middle_name IS DISTINCT FROM p_middle_name THEN changed := changed || 'middle_name'::text; END IF;
  IF e.last_name IS DISTINCT FROM p_last_name THEN changed := changed || 'last_name'::text; END IF;
  IF e.preferred_name IS DISTINCT FROM p_preferred_name THEN changed := changed || 'preferred_name'::text; END IF;
  IF e.work_email IS DISTINCT FROM p_work_email THEN changed := changed || 'work_email'::text; END IF;
  IF e.mobile_phone IS DISTINCT FROM p_mobile_phone THEN changed := changed || 'mobile_phone'::text; END IF;
  IF e.birth_date IS DISTINCT FROM p_birth_date THEN changed := changed || 'birth_date'::text; END IF;
  IF e.joining_date IS DISTINCT FROM p_joining_date THEN changed := changed || 'joining_date'::text; END IF;
  UPDATE public.employees x
     SET first_name = p_first_name, middle_name = p_middle_name, last_name = p_last_name, preferred_name = p_preferred_name,
         work_email = p_work_email, mobile_phone = p_mobile_phone, birth_date = p_birth_date, joining_date = p_joining_date
   WHERE x.tenant_id = b.tenant_id AND x.id = e.id
  RETURNING x.* INTO e;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.updated', 'employee', e.id,
                          jsonb_build_object('fields', to_jsonb(changed)));
  RETURN NEXT e;
END
$$;
-- +goose StatementEnd

-- Position changes (G1R-F1; contract operation changeEmployeePosition): a new position from
-- a date; the current position ends the day before (effective_to is exclusive, so it ends
-- at the new start). The employee is locked, so concurrent changes run one after another.
-- The caller must cover both the current branch and the new one; the new branch must be
-- active (G1R-F6); department, designation, branch and manager must belong to the same
-- company (composite foreign keys). A new position must start after the current one, so
-- earlier history is never rewritten. No function edits or deletes a position: the
-- contract has no such operation.
-- +goose StatementBegin
CREATE FUNCTION app.app_change_employee_position(p_employee_id uuid, p_effective_from date, p_branch_id uuid,
                                                 p_department_id uuid, p_designation_id uuid, p_reporting_manager_id uuid)
RETURNS SETOF public.employee_positions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e_id uuid; d date; eff uuid; cur public.employee_positions; np public.employee_positions;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_branch_id IS NULL OR NOT app.current_user_has_permission('employees.records.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT x.id INTO e_id FROM public.employees x WHERE x.tenant_id = b.tenant_id AND x.id = p_employee_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- Scope: the branch in effect on the company's business date (decision 2), the branch of
  -- the open-ended position this change closes when that is a scheduled one elsewhere,
  -- and the new branch.
  d := app.company_today(b.tenant_id);
  SELECT p.branch_id INTO eff FROM public.employee_positions p
   WHERE p.tenant_id = b.tenant_id AND p.employee_id = e_id
     AND p.effective_from <= d AND (p.effective_to IS NULL OR p.effective_to > d);
  SELECT * INTO cur FROM public.employee_positions p
   WHERE p.tenant_id = b.tenant_id AND p.employee_id = e_id AND p.effective_to IS NULL;
  IF NOT app.records_manage_covers(eff)
     OR (cur.id IS NOT NULL AND cur.branch_id IS DISTINCT FROM eff AND NOT app.records_manage_covers(cur.branch_id))
     OR NOT app.records_manage_covers(p_branch_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- Contract dates are calendar dates (format: date): 'infinity' and '-infinity' are refused.
  IF NOT isfinite(coalesce(p_effective_from, '2000-01-01')) THEN
    RAISE EXCEPTION 'dates must be calendar dates' USING ERRCODE = '22023';
  END IF;
  PERFORM app.require_active_branch(b.tenant_id, p_branch_id);
  IF p_effective_from IS NULL OR (cur.id IS NOT NULL AND p_effective_from <= cur.effective_from) THEN
    RAISE EXCEPTION 'a new position must start after the current position' USING ERRCODE = '22023';
  END IF;
  IF cur.id IS NOT NULL THEN
    UPDATE public.employee_positions p SET effective_to = p_effective_from WHERE p.tenant_id = b.tenant_id AND p.id = cur.id;
  END IF;
  INSERT INTO public.employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
  VALUES (b.tenant_id, e_id, p_effective_from, p_branch_id, p_department_id, p_designation_id, p_reporting_manager_id)
  RETURNING * INTO np;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.position_changed', 'employee', e_id,
                          jsonb_build_object('position_id', np.id, 'effective_from', np.effective_from));
  RETURN NEXT np;
END
$$;
-- +goose StatementEnd

-- G1R-F5 (owner decision, 2026-12-07): event names written by database functions are
-- reserved for them. acube_app (which writes its own events directly, under the
-- audit_actor policy) cannot use them; definer functions run as the owner and are not
-- subject to the policy. db/tests/14 checks that every name a database function writes is
-- listed. acube_app may read the list (the policy reads it as acube_app) but no runtime
-- role may change it.
CREATE TABLE app.database_audit_actions (
  action text PRIMARY KEY CHECK (action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$')
);
-- Database writers use the contract's names (final branch correction, decision 5).
-- auth.recovery_code_used has no contract operation and stays a database-only name.
INSERT INTO app.database_audit_actions (action) VALUES
  ('auth.identity_linked'), ('auth.invitation_accepted'), ('auth.password_changed'), ('auth.password_reset_completed'),
  ('auth.recovery_code_used'), ('auth.recovery_codes_regenerated'), ('auth.totp_enabled'), ('auth.totp_removed'),
  ('branch.updated'), ('employee.created'), ('employee.position_changed'), ('employee.updated'), ('user.sessions_revoked'),
  -- Gate 1 F3 and F2: written by app_create_branch and the unauthenticated-event writer.
  ('branch.created'), ('auth.sign_in_failed'), ('auth.two_step_failed'), ('auth.oidc_sign_in_failed'),
  ('auth.password_reset_requested');
GRANT SELECT ON app.database_audit_actions TO acube_app;
CREATE POLICY audit_reserved_actions ON audit_events AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (NOT EXISTS (SELECT 1 FROM app.database_audit_actions r WHERE r.action = audit_events.action));

-- Final branch correction, decision 5 (owner, 2026-12-07): acube_app may write only the
-- contract's tenant event names (x-acube-audit, excluding platform.* and the reserved
-- names above), spelled exactly. db/scripts/check-audit-actions.mjs keeps this list and
-- the reserved list equal to the contract. Read by the policy as acube_app; no runtime
-- role may change it.
CREATE TABLE app.application_audit_actions (
  action text PRIMARY KEY CHECK (action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$')
);
INSERT INTO app.application_audit_actions (action) VALUES
  ('approval.step_decided'), ('audit.export_started'), ('auth.oidc_sign_in_succeeded'),
  ('auth.session_revoked'), ('auth.sign_in_succeeded'),
  ('auth.signed_out'), ('auth.totp_enrolment_started'), ('auth.trusted_device_revoked'),
  ('auth.two_step_succeeded'), ('client.created'), ('client.updated'), ('department.created'),
  ('department.updated'), ('designation.created'), ('designation.updated'), ('employee.bank_account_added'),
  ('employee.bank_accounts_viewed'), ('employee.document_attached'), ('file.download_link_issued'), ('file.upload_completed'),
  ('file.upload_started'), ('holiday.added'), ('holiday_calendar.created'), ('holiday_calendar.published'),
  ('notification.preferences_updated'), ('organization.settings_updated'), ('project.assignment_created'),
  ('project.assignment_updated'), ('project.billing_rate_set'), ('project.created'), ('project.updated'), ('user.disabled'),
  ('user.enabled'), ('user.invited'), ('user.role_granted'), ('user.role_revoked');
GRANT SELECT ON app.application_audit_actions TO acube_app;
CREATE POLICY audit_application_actions ON audit_events AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM app.application_audit_actions a WHERE a.action = audit_events.action));

-- The company's business date (final branch correction, decision 2): business dates are in
-- the organization's time zone (docs/api/README.md; tenants.timezone). An unknown time
-- zone raises an error, so no check silently uses another calendar. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.company_today(p_tenant uuid) RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (now() AT TIME ZONE t.timezone)::date FROM public.tenants t WHERE t.id = p_tenant
$$;
-- +goose StatementEnd

-- Gate 1 F2 (owner decision, 2026-12-07): unauthenticated authentication events. An
-- unauthenticated request is recorded explicitly as actor_type 'unauthenticated' with no
-- actor user; it never impersonates a signed-in user or the system. Only the four contract
-- names below may use that actor, and none of them may use another (table constraints).
-- The names are reserved (database-written only).
ALTER TABLE audit_events DROP CONSTRAINT audit_events_actor_type_check;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_actor_type_check
  CHECK (actor_type IN ('user', 'system', 'platform', 'unauthenticated'));
ALTER TABLE audit_events ADD CONSTRAINT audit_events_unauthenticated_actions
  CHECK ((actor_type = 'unauthenticated')
         = (action IN ('auth.sign_in_failed', 'auth.two_step_failed', 'auth.oidc_sign_in_failed', 'auth.password_reset_requested')));
-- request_id is a server-generated opaque correlation value (contract RequestId: client
-- values are not accepted). Only letters, digits, '_' and '-' (UUIDs and ULIDs fit), so no
-- writer can store an email, spaces, punctuation or control characters there (Codex and
-- independent review L1). The database cannot tell an opaque value from a secret of the
-- same shape: callers must pass only the server's request ID.
ALTER TABLE audit_events ADD CONSTRAINT audit_events_request_id_opaque CHECK (request_id ~ '^[A-Za-z0-9_-]{1,100}$');

-- The only writer for the unauthenticated actor. Owner-only (called by the acube_auth
-- definer functions). The company is the targeted account's; the entity is that account
-- (an internal identifier, never the email or identifier typed); details stay empty, so no
-- secret or raw identifier can be recorded. request_id is the caller's correlation value,
-- dropped unless it is opaque (audit_events_request_id_opaque), so it can never fail the
-- failure recording. ip
-- stays empty: unbound requests have no trusted address source before Prompt 07 (D7).
-- +goose StatementBegin
CREATE FUNCTION app.write_unauthenticated_audit(p_tenant uuid, p_action text, p_user uuid, p_request_id text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO public.audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details)
  VALUES (p_tenant, 'unauthenticated', NULL, p_action, 'user', p_user,
          CASE WHEN p_request_id ~ '^[A-Za-z0-9_-]{1,100}$' THEN p_request_id END, '{}')
$$;
-- +goose StatementEnd

-- acube_auth records the two events whose flows run outside the database in 00008: a
-- failed Google sign-in (completeGoogleSignIn) and a password reset request
-- (requestPasswordReset; its mailer writers come with 00009 and Prompt 07). Failed password
-- sign-ins and two-step attempts are recorded by auth_record_sign_in_failure and
-- auth_record_two_step_failure. Any other name raises 22023 before anything is written. An
-- unknown or absent account records nothing and returns the same empty result, so the
-- caller learns nothing about account existence.
-- +goose StatementBegin
CREATE FUNCTION app.auth_record_unauthenticated_event(p_action text, p_user_id uuid, p_request_id text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('auth.oidc_sign_in_failed', 'auth.password_reset_requested') THEN
    RAISE EXCEPTION 'not an unauthenticated event recorded here' USING ERRCODE = '22023';
  END IF;
  SELECT x.tenant_id INTO t FROM public.users x WHERE x.id = p_user_id;
  IF t IS NULL THEN RETURN; END IF;
  IF p_action = 'auth.oidc_sign_in_failed' THEN
    PERFORM app.write_unauthenticated_audit(t, 'auth.oidc_sign_in_failed', p_user_id, p_request_id);
  ELSE
    PERFORM app.write_unauthenticated_audit(t, 'auth.password_reset_requested', p_user_id, p_request_id);
  END IF;
END
$$;
-- +goose StatementEnd

-- organization.structure.manage held through an all-branches grant (the contract's only
-- scope for it is all; independent review F1), with the 11.5 two-step rule from the shared
-- check. Internal; used by branch creation and branch changes.
-- +goose StatementBegin
CREATE FUNCTION app.structure_manage_all() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_has_permission('organization.structure.manage') AND EXISTS (
    SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id() AND ur.all_branches
       AND rp.permission_code = 'organization.structure.manage')
$$;
-- +goose StatementEnd

-- Branch creation (Gate 1 F3; contract operation createBranch): the BranchCreate fields
-- only. The company comes from the binding; the status is always the default, active; no
-- actor, time or audit input. The code must match the contract pattern (22023); a code
-- already used in the company fails the unique key (23505, the contract's 409), which also
-- makes a concurrent duplicate wait for the first and then fail. Writes branch.created
-- (reserved) through write_audit, with the bound actor and the session address (G1-6).
-- +goose StatementBegin
CREATE FUNCTION app.app_create_branch(p_code text, p_name text, p_city text, p_state text)
RETURNS SETOF public.branches
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; br public.branches;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.structure_manage_all() THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_code IS NULL OR p_code !~ '^[A-Z0-9][A-Z0-9_-]{0,19}$' THEN
    RAISE EXCEPTION 'branch code is invalid' USING ERRCODE = '22023';
  END IF;
  -- Contract maxLength 200; the 00003 constraint measures the trimmed name (review L3).
  IF length(p_name) > 200 THEN
    RAISE EXCEPTION 'branch name is too long' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.branches (tenant_id, code, name, city, state)
  VALUES (b.tenant_id, p_code, p_name, p_city, p_state)
  RETURNING * INTO br;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'branch.created', 'branch', br.id, '{}');
  RETURN NEXT br;
END
$$;
-- +goose StatementEnd

-- Branch changes (R3-F1; contract operation updateBranch): name, city, state and status,
-- replaced by the values given (the application merges the PATCH body into the branch it
-- read) with that branch's version (updated_at, its If-Match value). Needs a binding and
-- organization.structure.manage through the shared check, which applies the 11.5
-- two-step rule, held through an all-branches grant (the contract's scope is all only;
-- independent review F1). The branch is looked up and locked in the bound company only (an
-- absent or foreign branch fails like a refusal, ACB04). The code cannot change. Status
-- moves only between the contract's values, active and inactive, in either direction;
-- deactivation keeps every position (contract: "Deactivating a branch keeps its history").
-- The row lock (FOR NO KEY UPDATE) conflicts with require_active_branch's FOR SHARE, so a
-- closure and an employee creation or position change in that branch run one after the
-- other. Writes branch.updated with the changed field names and any status change.
-- +goose StatementBegin
CREATE FUNCTION app.app_update_branch(p_branch_id uuid, p_expected_updated_at timestamptz,
                                      p_name text, p_city text, p_state text, p_status text)
RETURNS SETOF public.branches
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; br public.branches; old_status text; changed text[] := '{}'; details jsonb;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  -- Scope all (contract _structureManage): a grant limited to branches gives no authority.
  IF b.session_id IS NULL OR NOT app.structure_manage_all() THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO br FROM public.branches x WHERE x.tenant_id = b.tenant_id AND x.id = p_branch_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF br.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'branch record is stale' USING ERRCODE = 'ACB06';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('active', 'inactive') THEN
    RAISE EXCEPTION 'branch status must be active or inactive' USING ERRCODE = '22023';
  END IF;
  -- Contract maxLength 200; the 00003 constraint measures the trimmed name (review L3).
  IF length(p_name) > 200 THEN
    RAISE EXCEPTION 'branch name is too long' USING ERRCODE = '22023';
  END IF;
  old_status := br.status;
  IF br.name IS DISTINCT FROM p_name THEN changed := changed || 'name'::text; END IF;
  IF br.city IS DISTINCT FROM p_city THEN changed := changed || 'city'::text; END IF;
  IF br.state IS DISTINCT FROM p_state THEN changed := changed || 'state'::text; END IF;
  IF br.status IS DISTINCT FROM p_status THEN changed := changed || 'status'::text; END IF;
  UPDATE public.branches x SET name = p_name, city = p_city, state = p_state, status = p_status
   WHERE x.tenant_id = b.tenant_id AND x.id = br.id
  RETURNING x.* INTO br;
  details := jsonb_build_object('fields', to_jsonb(changed));
  IF old_status IS DISTINCT FROM p_status THEN
    details := details || jsonb_build_object('status_from', old_status, 'status_to', p_status);
  END IF;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'branch.updated', 'branch', br.id, details);
  RETURN NEXT br;
END
$$;
-- +goose StatementEnd

-- Audit metadata (G1-6): in a bound transaction the recorded ip is the bound session's
-- sign-in address (written only by acube_auth), whatever the inserter supplied. Unbound
-- writers (owner jobs, acube_auth flows) are unchanged. id and occurred_at keep their
-- database defaults because acube_app holds no INSERT privilege on them.
-- +goose StatementBegin
CREATE FUNCTION app.audit_bound_context() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NOT NULL THEN
    NEW.ip := (SELECT s.ip FROM public.sessions s WHERE s.id = b.session_id AND s.tenant_id = b.tenant_id);
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER a_bound_context BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION app.audit_bound_context();

-- ---------------------------------------------------------------------------
-- 12. Explicit grants (section 6 rule 2): each function to exactly one role.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.bind_session(text), app.current_tenant_id(), app.current_user_id(), app.current_binding(),
  app.current_user_has_permission(text), app.app_touch_session(), app.app_sign_out(),
  app.app_revoke_my_session(uuid), app.app_rotate_session(), app.app_change_password(text, app.assertion),
  app.app_start_totp_enrolment(bytea), app.app_confirm_totp_enrolment(app.assertion), app.app_remove_totp(app.assertion),
  app.app_regenerate_recovery_codes(), app.app_forget_trusted_device(uuid),
  app.app_link_google(text, text, app.assertion), app.admin_revoke_user_sessions(uuid),
  app.app_create_employee(text, text, text, text, text, text, date, date, text, uuid, uuid, uuid, uuid),
  app.app_update_employee(uuid, timestamptz, text, text, text, text, text, text, date, date),
  app.app_change_employee_position(uuid, date, uuid, uuid, uuid, uuid),
  app.app_update_branch(uuid, timestamptz, text, text, text, text),
  app.app_create_branch(text, text, text, text)
TO acube_app;
GRANT EXECUTE ON FUNCTION
  app.find_sign_in_account(text), app.find_external_identity(text, text), app.auth_record_sign_in_failure(uuid, text),
  app.auth_sign_in(app.assertion, boolean, text, inet, text), app.auth_two_step_context(text),
  app.auth_record_two_step_failure(text, text), app.auth_record_unauthenticated_event(text, uuid, text), app.auth_complete_two_step(text, app.assertion, boolean, inet, text),
  app.auth_complete_two_step_recovery(text, text, boolean, inet, text), app.auth_inspect_invitation(text),
  app.auth_accept_invitation(text, text, inet, text),
  app.auth_accept_invitation_google(text, text, text, app.assertion, inet, text),
  app.auth_confirm_password_reset(text, text)
TO acube_auth;
GRANT EXECUTE ON FUNCTION
  app.platform_find_account(text), app.platform_record_sign_in_failure(uuid), app.platform_sign_in(app.assertion, inet, text),
  app.platform_session(text), app.platform_sign_out(text), app.platform_start_totp_enrolment(text, text, bytea),
  app.platform_confirm_totp_enrolment(text, app.assertion), app.platform_two_step_context(text),
  app.platform_record_two_step_failure(text), app.platform_complete_two_step(text, app.assertion),
  app.platform_complete_two_step_recovery(text, text), app.platform_regenerate_recovery_codes(text),
  app.platform_list_tenants(text, text, uuid, integer), app.platform_list_audit_events(text, uuid, integer)
TO acube_platform;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production; see the header). Enforced: the
-- teardown refuses to run unless the database has an approved test name on a loopback
-- or local-socket connection, the same rule as db/scripts/test-db-guard.sh.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00008 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER a_bound_context ON audit_events;
DROP FUNCTION app.audit_bound_context();
DROP FUNCTION app.app_create_employee(text, text, text, text, text, text, date, date, text, uuid, uuid, uuid, uuid);
DROP FUNCTION app.require_active_branch(uuid, uuid);
DROP FUNCTION app.records_manage_covers(uuid);
DROP POLICY audit_application_actions ON audit_events;
DROP TABLE app.application_audit_actions;
DROP FUNCTION app.app_update_branch(uuid, timestamptz, text, text, text, text);
DROP FUNCTION app.app_create_branch(text, text, text, text);
DROP FUNCTION app.structure_manage_all();
DROP FUNCTION app.auth_record_unauthenticated_event(text, uuid, text);
DROP FUNCTION app.write_unauthenticated_audit(uuid, text, uuid, text);
-- (Test teardown only: the audit log is append-only, and a freshly migrated test database
-- holds no unauthenticated event when it is torn down.)
ALTER TABLE audit_events DROP CONSTRAINT audit_events_request_id_opaque;
ALTER TABLE audit_events DROP CONSTRAINT audit_events_unauthenticated_actions;
ALTER TABLE audit_events DROP CONSTRAINT audit_events_actor_type_check;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_actor_type_check CHECK (actor_type IN ('user', 'system', 'platform'));
DROP FUNCTION app.company_today(uuid);
GRANT INSERT, UPDATE, DELETE ON branches TO acube_app;
DROP POLICY audit_reserved_actions ON audit_events;
DROP TABLE app.database_audit_actions;
DROP FUNCTION app.app_change_employee_position(uuid, date, uuid, uuid, uuid, uuid);
DROP FUNCTION app.app_update_employee(uuid, timestamptz, text, text, text, text, text, text, date, date);
GRANT INSERT, UPDATE, DELETE ON employee_positions TO acube_app;
DROP TRIGGER zz_guard_identity ON employees;
DROP FUNCTION app.guard_employee_identity();
GRANT INSERT, UPDATE ON employee_id_sequences TO acube_app;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.next_employee_code() RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  tid      uuid := app.current_tenant_id();
  issued   integer;
  prefix   text;
BEGIN
  IF tid IS NULL THEN
    RAISE EXCEPTION 'no tenant is set' USING ERRCODE = 'P0002';
  END IF;
  UPDATE employee_id_sequences s SET next_value = s.next_value + 1
   WHERE s.tenant_id = tid
  RETURNING s.next_value - 1 INTO issued;
  IF issued IS NULL THEN
    RAISE EXCEPTION 'no employee ID sequence for this tenant' USING ERRCODE = 'P0002';
  END IF;
  SELECT t.employee_id_prefix INTO prefix FROM tenants t WHERE t.id = tid;
  RETURN prefix || '-' || lpad(issued::text, 6, '0');
END
$$;
-- +goose StatementEnd
REVOKE ALL ON oidc_sign_in_flows FROM acube_auth;
REVOKE USAGE ON SCHEMA app FROM acube_auth;
DROP FUNCTION app.reset_platform_admin_password(uuid, text);
DROP FUNCTION app.set_platform_admin_status(uuid, text);
DROP FUNCTION app.create_platform_admin(text, text, text);
DROP FUNCTION app.purge_stale_bindings();
DROP FUNCTION app.purge_consumed_assertions();
DROP FUNCTION app.retire_assertion_key(text);
DROP FUNCTION app.install_assertion_key(text, bytea);
DROP FUNCTION app.platform_list_audit_events(text, uuid, integer);
DROP FUNCTION app.platform_list_tenants(text, text, uuid, integer);
DROP FUNCTION app.platform_regenerate_recovery_codes(text);
DROP FUNCTION app.platform_complete_two_step_recovery(text, text);
DROP FUNCTION app.platform_complete_two_step(text, app.assertion);
DROP FUNCTION app.platform_record_two_step_failure(text);
DROP FUNCTION app.platform_otp_failure(uuid);
DROP FUNCTION app.platform_two_step_context(text);
DROP FUNCTION app.platform_confirm_totp_enrolment(text, app.assertion);
DROP FUNCTION app.platform_start_totp_enrolment(text, text, bytea);
DROP FUNCTION app.platform_sign_out(text);
DROP FUNCTION app.platform_session(text);
DROP FUNCTION app.platform_sign_in(app.assertion, inet, text);
DROP FUNCTION app.platform_record_sign_in_failure(uuid);
DROP FUNCTION app.platform_find_account(text);
DROP FUNCTION app.platform_new_session(uuid, timestamptz, inet, text, timestamptz);
DROP FUNCTION app.platform_check(text, boolean);
DROP FUNCTION app.auth_confirm_password_reset(text, text);
DROP FUNCTION app.auth_accept_invitation_google(text, text, text, app.assertion, inet, text);
DROP FUNCTION app.auth_accept_invitation(text, text, inet, text);
DROP FUNCTION app.auth_inspect_invitation(text);
DROP FUNCTION app.find_open_invitation(text);
DROP FUNCTION app.auth_complete_two_step_recovery(text, text, boolean, inet, text);
DROP FUNCTION app.auth_complete_two_step(text, app.assertion, boolean, inet, text);
DROP FUNCTION app.finish_challenge(public.two_step_challenges, boolean, inet, text);
DROP FUNCTION app.auth_record_two_step_failure(text, text);
DROP FUNCTION app.record_totp_failure(uuid, uuid);
DROP FUNCTION app.auth_two_step_context(text);
DROP FUNCTION app.find_challenge(text);
DROP FUNCTION app.auth_sign_in(app.assertion, boolean, text, inet, text);
DROP FUNCTION app.auth_record_sign_in_failure(uuid, text);
DROP FUNCTION app.find_external_identity(text, text);
DROP FUNCTION app.find_sign_in_account(text);
DROP FUNCTION app.admin_revoke_user_sessions(uuid);
DROP FUNCTION app.app_link_google(text, text, app.assertion);
DROP FUNCTION app.google_ctx(text, text);
DROP FUNCTION app.app_forget_trusted_device(uuid);
DROP FUNCTION app.app_regenerate_recovery_codes();
DROP FUNCTION app.app_remove_totp(app.assertion);
DROP FUNCTION app.app_confirm_totp_enrolment(app.assertion);
DROP FUNCTION app.app_start_totp_enrolment(bytea);
DROP FUNCTION app.app_change_password(text, app.assertion);
DROP FUNCTION app.valid_password_hash(text);
DROP FUNCTION app.check_reauth(app.assertion, record);
DROP FUNCTION app.app_rotate_session();
DROP FUNCTION app.app_revoke_my_session(uuid);
DROP FUNCTION app.app_sign_out();
DROP FUNCTION app.app_touch_session();

-- Restore the pre-00008 policies, privileges and lookups (vulnerable state).
DROP POLICY audit_actor ON audit_events;
DROP POLICY own_rows ON sessions;
DROP POLICY own_rows ON trusted_devices;
DROP POLICY own_rows ON external_identities;
DROP POLICY own_rows ON mfa_totp_factors;
DROP POLICY own_rows ON mfa_recovery_codes;
DROP POLICY tenant_self ON tenants;
DROP TABLE two_step_challenges;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE SECURITY INVOKER
AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
-- +goose StatementEnd
ALTER FUNCTION app.current_tenant_id() RESET search_path;
DROP FUNCTION app.current_user_has_permission(text);
DROP FUNCTION app.bind_session(text);
DROP FUNCTION app.current_binding();
DROP FUNCTION app.current_user_id();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.apply_tenant_policy(target regclass) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s TO acube_app, acube_platform '
    'USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())',
    target);
END
$$;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT schemaname, tablename FROM pg_policies WHERE policyname = 'tenant_isolation' LOOP
    EXECUTE format('DROP POLICY tenant_isolation ON %I.%I', r.schemaname, r.tablename);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I.%I TO acube_app, acube_platform '
                   'USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())',
                   r.schemaname, r.tablename);
  END LOOP;
END
$$;
-- +goose StatementEnd
ALTER FUNCTION app.apply_tenant_policy(regclass) RESET search_path;
CREATE POLICY tenant_self ON tenants FOR SELECT TO acube_app USING (id = app.current_tenant_id());
CREATE POLICY platform_all ON tenants TO acube_platform USING (true) WITH CHECK (true);

DROP TRIGGER guard_recovery_code ON mfa_recovery_codes;
DROP TRIGGER z_guard_epochs ON users;
DROP TRIGGER z_guard_epochs ON external_identities;
DROP TRIGGER a_epoch_delete ON external_identities;
DROP TRIGGER a_epoch ON external_identities;
DROP TRIGGER z_guard_epochs ON mfa_totp_factors;
DROP TRIGGER a_epoch_delete ON mfa_totp_factors;
DROP TRIGGER a_epoch ON mfa_totp_factors;
DROP TRIGGER revoke_on_password_change ON password_credentials;
DROP TRIGGER z_guard_epochs ON password_credentials;
DROP TRIGGER a_epoch_update ON password_credentials;
DROP TRIGGER a_epoch_insert ON password_credentials;
DROP TABLE platform_recovery_codes;
DROP FUNCTION app.guard_recovery_code();
DROP FUNCTION app.revoke_on_password_change();
DROP FUNCTION app.guard_epochs();
DROP FUNCTION app.epoch_on_identity();
DROP FUNCTION app.epoch_on_totp();
DROP FUNCTION app.epoch_on_password();
DROP FUNCTION app.bump_credential_epoch(uuid, uuid);
DROP FUNCTION app.new_recovery_codes();
DROP FUNCTION app.create_session(uuid, uuid, boolean, timestamptz, inet, text, timestamptz);
DROP FUNCTION app.user_is_privileged(uuid, uuid);
DROP FUNCTION app.verify_assertion(app.assertion, text, uuid, text, boolean);
DROP FUNCTION app.write_platform_audit(uuid, text, uuid, jsonb);
DROP FUNCTION app.write_audit(uuid, text, uuid, text, text, uuid, jsonb);
DROP FUNCTION app.token_hash(text);
DROP FUNCTION app.new_token();
DROP FUNCTION app.lock_company(uuid);
DROP FUNCTION app.require_parameter(text);
DROP TYPE app.assertion;

ALTER TABLE organization_settings
  DROP CONSTRAINT organization_settings_d6_lockout_threshold, DROP CONSTRAINT organization_settings_d6_lockout_window,
  DROP CONSTRAINT organization_settings_d6_lockout_duration, DROP CONSTRAINT organization_settings_d6_otp_attempts,
  DROP CONSTRAINT organization_settings_d6_otp_lock, DROP CONSTRAINT organization_settings_d6_idle_privileged,
  DROP CONSTRAINT organization_settings_d6_idle, DROP CONSTRAINT organization_settings_d6_absolute,
  DROP CONSTRAINT organization_settings_d6_keep_signed_in, DROP CONSTRAINT organization_settings_d6_trusted_device;
ALTER TABLE oidc_sign_in_flows DROP CONSTRAINT oidc_sign_in_flows_invitation_check;
ALTER TABLE oidc_sign_in_flows DROP COLUMN invitation_token_ciphertext;
ALTER TABLE oidc_sign_in_flows ADD COLUMN invitation_token_hash bytea;
ALTER TABLE oidc_sign_in_flows ADD CONSTRAINT oidc_sign_in_flows_check1 CHECK ((purpose = 'accept_invitation') = (invitation_token_hash IS NOT NULL));
ALTER TABLE platform_users
  DROP CONSTRAINT platform_users_password_format,
  DROP COLUMN enrolment_token_hash, DROP COLUMN last_totp_step, DROP COLUMN otp_locked_until,
  DROP COLUMN otp_failed_attempts, DROP COLUMN totp_confirmed_at, DROP COLUMN locked_until,
  DROP COLUMN first_failed_at, DROP COLUMN failed_attempts;
ALTER TABLE roles DROP COLUMN requires_two_step;
ALTER TABLE external_identities DROP COLUMN linked_epoch;
ALTER TABLE mfa_totp_factors DROP COLUMN last_totp_step, DROP COLUMN locked_until, DROP COLUMN failed_attempts, DROP COLUMN confirmed_epoch;
ALTER TABLE password_credentials DROP COLUMN set_epoch;
ALTER TABLE users DROP COLUMN credential_epoch;

DROP TABLE app.auth_email_outbox;
DROP TABLE app.permission_codes;
DROP TABLE app.security_parameters;
DROP TABLE app.consumed_assertions;
DROP TABLE app.assertion_keys;
DROP TABLE app.tenant_bindings;

-- +goose StatementBegin
CREATE FUNCTION app.find_sign_in_account(p_identifier text)
RETURNS TABLE (user_id uuid, tenant_id uuid, user_status text, password_hash text,
               failed_attempts integer, first_failed_at timestamptz, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.tenant_id, u.status, c.password_hash, c.failed_attempts, c.first_failed_at, c.locked_until
    FROM users u JOIN tenants t ON t.id = u.tenant_id AND t.status = 'active'
    LEFT JOIN password_credentials c ON c.user_id = u.id
   WHERE strpos(p_identifier, '@') > 0 AND lower(u.email) = lower(btrim(p_identifier))
  UNION ALL
  SELECT u.id, u.tenant_id, u.status, c.password_hash, c.failed_attempts, c.first_failed_at, c.locked_until
    FROM employees e JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
    JOIN tenants t ON t.id = u.tenant_id AND t.status = 'active'
    LEFT JOIN password_credentials c ON c.user_id = u.id
   WHERE strpos(p_identifier, '@') = 0 AND e.employee_code = upper(btrim(p_identifier))
$$;
CREATE FUNCTION app.find_session(p_token_hash bytea)
RETURNS TABLE (session_id uuid, tenant_id uuid, user_id uuid, idle_expires_at timestamptz,
               absolute_expires_at timestamptz, keep_signed_in boolean, mfa_verified_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT s.id, s.tenant_id, s.user_id, s.idle_expires_at, s.absolute_expires_at, s.keep_signed_in, s.mfa_verified_at
    FROM sessions s JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id AND u.status = 'active'
    JOIN tenants t ON t.id = s.tenant_id AND t.status = 'active'
   WHERE s.token_hash = p_token_hash AND s.revoked_at IS NULL AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
$$;
CREATE FUNCTION app.find_external_identity(p_issuer text, p_subject text)
RETURNS TABLE (tenant_id uuid, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT x.tenant_id, x.user_id FROM external_identities x
    JOIN users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.issuer = p_issuer AND x.subject = p_subject
$$;
CREATE FUNCTION app.find_invitation(p_token_hash bytea)
RETURNS TABLE (invitation_id uuid, tenant_id uuid, user_id uuid, email text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT i.id, i.tenant_id, i.user_id, u.email, i.expires_at FROM invitations i
    JOIN users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id AND u.status <> 'disabled'
    JOIN tenants t ON t.id = i.tenant_id AND t.status = 'active'
   WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
$$;
CREATE FUNCTION app.find_password_reset(p_token_hash bytea)
RETURNS TABLE (reset_id uuid, tenant_id uuid, user_id uuid, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT r.id, r.tenant_id, r.user_id, r.expires_at FROM password_reset_tokens r
    JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.user_id AND u.status = 'active'
    JOIN tenants t ON t.id = r.tenant_id AND t.status = 'active'
   WHERE r.token_hash = p_token_hash AND r.used_at IS NULL AND r.expires_at > now()
$$;
-- +goose StatementEnd

GRANT ALL ON sessions, trusted_devices, external_identities, mfa_totp_factors, mfa_recovery_codes,
             password_credentials, password_reset_tokens, invitations, oidc_sign_in_flows,
             users, roles, role_permissions, user_roles, user_role_branches, audit_events, employees TO acube_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM acube_app;
-- +goose StatementBegin
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE 'goose%' LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO acube_platform', r.tablename);
  END LOOP;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON platform_users, platform_sessions, platform_audit_events FROM acube_app;
REVOKE INSERT, UPDATE, DELETE ON tenants FROM acube_app;
REVOKE UPDATE ON audit_events, platform_audit_events FROM acube_platform;
REVOKE ALL ON oidc_sign_in_flows FROM acube_platform;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO acube_app, acube_platform, PUBLIC;
REVOKE EXECUTE ON FUNCTION app.apply_tenant_policy(regclass) FROM acube_app, acube_platform;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO acube_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO acube_platform;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT EXECUTE ON FUNCTIONS TO acube_app, acube_platform;
ALTER DEFAULT PRIVILEGES FOR ROLE acube_owner GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
DROP EXTENSION pgcrypto;
DROP SCHEMA ext;
