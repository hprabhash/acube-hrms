-- Identity and access: tenant users, credentials, Google identities, sessions,
-- two-step verification, invitations, recovery, roles and permissions
-- (AUTH, RBAC, ADR-007, ADR-008). A user belongs to one tenant (BR-AUTH-002).

-- +goose Up
CREATE TABLE users (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  email        text NOT NULL CHECK (email LIKE '%_@_%' AND length(email) <= 320),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 200),
  status       text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
  disabled_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((status = 'disabled') = (disabled_at IS NOT NULL))
);
COMMENT ON TABLE users IS 'Tenant user accounts. Email is unique across the platform, case-insensitively (BR-AUTH-004).';
CREATE UNIQUE INDEX users_email_key ON users (lower(email));
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('users');

CREATE TABLE password_credentials (
  user_id         uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  password_hash   text NOT NULL CHECK (password_hash LIKE '$argon2id$%'),
  changed_at      timestamptz NOT NULL DEFAULT now(),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  first_failed_at timestamptz,
  locked_until    timestamptz,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE password_credentials IS 'Argon2id password hashes and lockout counters (ADR-007, BR-SEC-001).';
SELECT app.apply_tenant_policy('password_credentials');

-- Google (and later other OIDC) identities, keyed by issuer and subject, never by email.
CREATE TABLE external_identities (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  user_id       uuid NOT NULL,
  issuer        text NOT NULL CHECK (issuer LIKE 'https://%'),
  subject       text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
  email_at_link text CHECK (length(email_at_link) <= 320),
  linked_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (issuer, subject),
  UNIQUE (tenant_id, user_id, issuer),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
SELECT app.apply_tenant_policy('external_identities');

CREATE TABLE sessions (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  user_id             uuid NOT NULL,
  token_hash          bytea NOT NULL UNIQUE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  idle_expires_at     timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  keep_signed_in      boolean NOT NULL DEFAULT false,
  mfa_verified_at     timestamptz,
  revoked_at          timestamptz,
  ip                  inet,
  user_agent          text CHECK (length(user_agent) <= 512),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  CHECK (absolute_expires_at > created_at)
);
COMMENT ON TABLE sessions IS 'Server-side sessions. Only a hash of the cookie token is stored (ADR-007).';
CREATE INDEX sessions_user_idx ON sessions (tenant_id, user_id) WHERE revoked_at IS NULL;
SELECT app.apply_tenant_policy('sessions');

CREATE TABLE mfa_totp_factors (
  user_id           uuid PRIMARY KEY,
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  secret_ciphertext bytea NOT NULL,
  confirmed_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
SELECT app.apply_tenant_policy('mfa_totp_factors');

CREATE TABLE mfa_recovery_codes (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  user_id    uuid NOT NULL,
  code_hash  bytea NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (user_id, code_hash),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
SELECT app.apply_tenant_policy('mfa_recovery_codes');

CREATE TABLE trusted_devices (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  user_id    uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  CHECK (expires_at > created_at)
);
CREATE INDEX trusted_devices_user_idx ON trusted_devices (tenant_id, user_id);
SELECT app.apply_tenant_policy('trusted_devices');

CREATE TABLE invitations (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  user_id            uuid NOT NULL,
  token_hash         bytea NOT NULL UNIQUE,
  invited_by_user_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL,
  accepted_at        timestamptz,
  revoked_at         timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, invited_by_user_id) REFERENCES users (tenant_id, id),
  CHECK (expires_at > created_at),
  CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);
COMMENT ON TABLE invitations IS 'Invitation links for provisioned users (BR-AUTH-001, BR-AUTH-003).';
CREATE INDEX invitations_user_idx ON invitations (tenant_id, user_id);
SELECT app.apply_tenant_policy('invitations');

CREATE TABLE password_reset_tokens (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  user_id    uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  CHECK (expires_at > created_at)
);
CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens (tenant_id, user_id);
SELECT app.apply_tenant_policy('password_reset_tokens');

-- Short-lived Google sign-in state, created before any tenant is known.
-- Holds no personal data; the tenant is decided only after the callback is verified.
CREATE TABLE oidc_sign_in_flows (
  id                       uuid PRIMARY KEY DEFAULT uuidv7(),
  state_hash               bytea NOT NULL UNIQUE,
  nonce_hash               bytea NOT NULL,
  pkce_verifier_ciphertext bytea NOT NULL,
  purpose                  text NOT NULL CHECK (purpose IN ('sign_in', 'accept_invitation', 'link_identity')),
  invitation_token_hash    bytea,
  linking_session_id       uuid,
  created_at               timestamptz NOT NULL DEFAULT now(),
  expires_at               timestamptz NOT NULL,
  CHECK (expires_at > created_at),
  CHECK ((purpose = 'accept_invitation') = (invitation_token_hash IS NOT NULL)),
  CHECK ((purpose = 'link_identity') = (linking_session_id IS NOT NULL))
);
CREATE INDEX oidc_sign_in_flows_expiry_idx ON oidc_sign_in_flows (expires_at);
REVOKE ALL ON oidc_sign_in_flows FROM acube_platform;

-- Roles and permissions. Permission codes are defined in application code.
CREATE TABLE roles (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  key        text NOT NULL CHECK (key ~ '^[a-z][a-z_]{1,49}$'),
  name       text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  is_system  boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, key)
);
CREATE TRIGGER roles_updated_at BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('roles');

CREATE TABLE role_permissions (
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  role_id         uuid NOT NULL,
  permission_code text NOT NULL CHECK (permission_code ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  PRIMARY KEY (role_id, permission_code),
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX role_permissions_tenant_role_idx ON role_permissions (tenant_id, role_id);
SELECT app.apply_tenant_policy('role_permissions');

CREATE TABLE user_roles (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  user_id      uuid NOT NULL,
  role_id      uuid NOT NULL,
  all_branches boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, user_id, role_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id)
);
COMMENT ON TABLE user_roles IS 'Role assignments. Branch access is explicit: all_branches or rows in user_role_branches (ORG-008).';
CREATE INDEX user_roles_role_idx ON user_roles (tenant_id, role_id);
SELECT app.apply_tenant_policy('user_roles');

CREATE TABLE user_role_branches (
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  user_role_id uuid NOT NULL,
  branch_id    uuid NOT NULL,
  PRIMARY KEY (user_role_id, branch_id),
  FOREIGN KEY (tenant_id, user_role_id) REFERENCES user_roles (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id)
);
CREATE INDEX user_role_branches_tenant_role_idx ON user_role_branches (tenant_id, user_role_id);
CREATE INDEX user_role_branches_branch_idx ON user_role_branches (tenant_id, branch_id);
SELECT app.apply_tenant_policy('user_role_branches');

-- Lookups that must work before the tenant is known. They run as the owner,
-- so they bypass row-level security, and return only the minimum needed.
-- +goose StatementBegin
CREATE FUNCTION app.find_session(p_token_hash bytea)
RETURNS TABLE (session_id uuid, tenant_id uuid, user_id uuid, idle_expires_at timestamptz,
               absolute_expires_at timestamptz, keep_signed_in boolean, mfa_verified_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.id, s.tenant_id, s.user_id, s.idle_expires_at, s.absolute_expires_at, s.keep_signed_in, s.mfa_verified_at
    FROM sessions s
    JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id AND u.status = 'active'
    JOIN tenants t ON t.id = s.tenant_id AND t.status = 'active'
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL
     AND s.idle_expires_at > now()
     AND s.absolute_expires_at > now()
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.find_external_identity(p_issuer text, p_subject text)
RETURNS TABLE (tenant_id uuid, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT x.tenant_id, x.user_id
    FROM external_identities x
    JOIN users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.issuer = p_issuer AND x.subject = p_subject
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.find_invitation(p_token_hash bytea)
RETURNS TABLE (invitation_id uuid, tenant_id uuid, user_id uuid, email text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT i.id, i.tenant_id, i.user_id, u.email, i.expires_at
    FROM invitations i
    JOIN users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id AND u.status <> 'disabled'
    JOIN tenants t ON t.id = i.tenant_id AND t.status = 'active'
   WHERE i.token_hash = p_token_hash
     AND i.accepted_at IS NULL AND i.revoked_at IS NULL
     AND i.expires_at > now()
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.find_password_reset(p_token_hash bytea)
RETURNS TABLE (reset_id uuid, tenant_id uuid, user_id uuid, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT r.id, r.tenant_id, r.user_id, r.expires_at
    FROM password_reset_tokens r
    JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.user_id AND u.status = 'active'
    JOIN tenants t ON t.id = r.tenant_id AND t.status = 'active'
   WHERE r.token_hash = p_token_hash
     AND r.used_at IS NULL
     AND r.expires_at > now()
$$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION app.find_password_reset(bytea);
DROP FUNCTION app.find_invitation(bytea);
DROP FUNCTION app.find_external_identity(text, text);
DROP FUNCTION app.find_session(bytea);
DROP TABLE user_role_branches;
DROP TABLE user_roles;
DROP TABLE role_permissions;
DROP TABLE roles;
DROP TABLE oidc_sign_in_flows;
DROP TABLE password_reset_tokens;
DROP TABLE invitations;
DROP TABLE trusted_devices;
DROP TABLE mfa_recovery_codes;
DROP TABLE mfa_totp_factors;
DROP TABLE sessions;
DROP TABLE external_identities;
DROP TABLE password_credentials;
DROP TABLE users;
