-- Platform zone: tenants, platform administrators and their sessions and audit,
-- per-tenant settings and the employee ID sequence (PLAT, BR-AUTH-004, BR-SEC-001, BR-HR-001).

-- +goose Up
CREATE TABLE tenants (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  name               text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  legal_name         text CHECK (length(btrim(legal_name)) BETWEEN 1 AND 300),
  slug               text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 63),
  employee_id_prefix text NOT NULL UNIQUE CHECK (employee_id_prefix ~ '^[A-Z][A-Z0-9]{1,9}$'),
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  timezone           text NOT NULL CHECK (length(timezone) BETWEEN 1 AND 64),
  suspended_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'suspended') = (suspended_at IS NOT NULL))
);
COMMENT ON TABLE tenants IS 'Customer organizations. employee_id_prefix is unique across the platform (BR-AUTH-004).';
CREATE TRIGGER tenants_updated_at BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON tenants FOR SELECT TO acube_app USING (id = app.current_tenant_id());
CREATE POLICY platform_all ON tenants TO acube_platform USING (true) WITH CHECK (true);
REVOKE INSERT, UPDATE, DELETE ON tenants FROM acube_app;

CREATE TABLE platform_users (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  email                 text NOT NULL CHECK (email LIKE '%_@_%' AND length(email) <= 320),
  display_name          text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 200),
  password_hash         text,
  totp_secret_ciphertext bytea,
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_users IS 'Platform administrators. Separate from tenant users (X-14).';
CREATE UNIQUE INDEX platform_users_email_key ON platform_users (lower(email));
CREATE TRIGGER platform_users_updated_at BEFORE UPDATE ON platform_users FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE platform_sessions (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  platform_user_id    uuid NOT NULL REFERENCES platform_users (id) ON DELETE CASCADE,
  token_hash          bytea NOT NULL UNIQUE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  idle_expires_at     timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  mfa_verified_at     timestamptz,
  revoked_at          timestamptz,
  ip                  inet,
  user_agent          text CHECK (length(user_agent) <= 512)
);
CREATE INDEX platform_sessions_user_idx ON platform_sessions (platform_user_id);

CREATE TABLE platform_audit_events (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  occurred_at      timestamptz NOT NULL DEFAULT now(),
  platform_user_id uuid REFERENCES platform_users (id),
  action           text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  target_tenant_id uuid REFERENCES tenants (id),
  request_id       text CHECK (length(request_id) <= 100),
  ip               inet,
  details          jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX platform_audit_events_time_idx ON platform_audit_events (occurred_at DESC);
CREATE INDEX platform_audit_events_tenant_idx ON platform_audit_events (target_tenant_id, occurred_at DESC);
CREATE TRIGGER platform_audit_events_append_only BEFORE UPDATE OR DELETE ON platform_audit_events FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER platform_audit_events_no_truncate BEFORE TRUNCATE ON platform_audit_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE UPDATE ON platform_audit_events FROM acube_platform;

REVOKE ALL ON platform_users, platform_sessions, platform_audit_events FROM acube_app;

-- Security settings per organization. Defaults are the values approved under
-- BR-SEC-001 on 2026-12-05. Platform minimums are to be added in Prompt 06.
CREATE TABLE organization_settings (
  tenant_id                       uuid PRIMARY KEY REFERENCES tenants (id),
  password_min_length             integer NOT NULL DEFAULT 12 CHECK (password_min_length BETWEEN 12 AND 128),
  lockout_threshold               integer NOT NULL DEFAULT 5 CHECK (lockout_threshold > 0),
  lockout_window_minutes          integer NOT NULL DEFAULT 15 CHECK (lockout_window_minutes > 0),
  lockout_duration_minutes        integer NOT NULL DEFAULT 15 CHECK (lockout_duration_minutes > 0),
  otp_max_attempts                integer NOT NULL DEFAULT 3 CHECK (otp_max_attempts > 0),
  otp_lock_minutes                integer NOT NULL DEFAULT 15 CHECK (otp_lock_minutes > 0),
  idle_timeout_privileged_minutes integer NOT NULL DEFAULT 30 CHECK (idle_timeout_privileged_minutes > 0),
  idle_timeout_minutes            integer NOT NULL DEFAULT 480 CHECK (idle_timeout_minutes > 0),
  absolute_session_hours          integer NOT NULL DEFAULT 12 CHECK (absolute_session_hours > 0),
  keep_signed_in_days             integer NOT NULL DEFAULT 30 CHECK (keep_signed_in_days >= 0),
  trusted_device_days             integer NOT NULL DEFAULT 30 CHECK (trusted_device_days >= 0),
  updated_at                      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE organization_settings IS 'Per-organization security settings; defaults approved under BR-SEC-001.';
CREATE TRIGGER organization_settings_updated_at BEFORE UPDATE ON organization_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('organization_settings');

-- Next employee number per tenant. Format approved under BR-HR-001: PREFIX-000001.
-- Numbers above 999999 are refused until the owner decides what happens then.
CREATE TABLE employee_id_sequences (
  tenant_id  uuid PRIMARY KEY REFERENCES tenants (id),
  next_value integer NOT NULL DEFAULT 1 CHECK (next_value BETWEEN 1 AND 1000000)
);
SELECT app.apply_tenant_policy('employee_id_sequences');
REVOKE DELETE ON employee_id_sequences FROM acube_app;

-- Issues the next employee ID for the current tenant. Concurrency-safe: the
-- UPDATE takes a row lock, so parallel calls are serialised and never repeat.
-- +goose StatementBegin
CREATE FUNCTION app.next_employee_code() RETURNS text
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

-- +goose Down
DROP FUNCTION app.next_employee_code();
DROP TABLE employee_id_sequences;
DROP TABLE organization_settings;
DROP TABLE platform_audit_events;
DROP TABLE platform_sessions;
DROP TABLE platform_users;
DROP TABLE tenants;
