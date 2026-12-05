-- Notification intent and delivery state (NOTIF, Prompt 17) and the append-only
-- tenant audit log (AUD, ADR-008).

-- +goose Up
CREATE TABLE notifications (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  recipient_user_id uuid NOT NULL,
  notification_type text NOT NULL CHECK (notification_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  title             text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  body              text CHECK (length(body) <= 2000),
  link_path         text CHECK (link_path LIKE '/%' AND length(link_path) <= 500),
  dedupe_key        text CHECK (length(dedupe_key) <= 200),
  created_at        timestamptz NOT NULL DEFAULT now(),
  read_at           timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE notifications IS 'Notification intent and in-app inbox. Content must not include salary, bank or identity numbers.';
CREATE INDEX notifications_inbox_idx ON notifications (tenant_id, recipient_user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (tenant_id, recipient_user_id) WHERE read_at IS NULL;
CREATE UNIQUE INDEX notifications_dedupe_key ON notifications (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
SELECT app.apply_tenant_policy('notifications');

CREATE TABLE notification_deliveries (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  notification_id     uuid NOT NULL,
  channel             text NOT NULL CHECK (channel IN ('email')),
  status              text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'accepted', 'delivered', 'bounced', 'failed', 'suppressed')),
  provider            text CHECK (provider IN ('ses', 'resend', 'fake')),
  provider_message_id text CHECK (length(provider_message_id) <= 255),
  attempt_count       integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error          text CHECK (length(last_error) <= 1000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (notification_id, channel),
  FOREIGN KEY (tenant_id, notification_id) REFERENCES notifications (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX notification_deliveries_provider_msg_idx ON notification_deliveries (provider, provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE TRIGGER notification_deliveries_updated_at BEFORE UPDATE ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('notification_deliveries');

CREATE TABLE audit_events (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  actor_type    text NOT NULL CHECK (actor_type IN ('user', 'system', 'platform')),
  actor_user_id uuid,
  action        text NOT NULL CHECK (action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  entity_type   text NOT NULL CHECK (entity_type ~ '^[a-z][a-z_]{1,49}$'),
  entity_id     uuid,
  request_id    text CHECK (length(request_id) <= 100),
  ip            inet,
  details       jsonb NOT NULL DEFAULT '{}',
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users (tenant_id, id),
  CHECK ((actor_type = 'user') = (actor_user_id IS NOT NULL))
);
COMMENT ON TABLE audit_events IS 'Append-only tenant audit log. Written in the same transaction as the action. No secrets or sensitive values in details.';
CREATE INDEX audit_events_time_idx ON audit_events (tenant_id, occurred_at DESC);
CREATE INDEX audit_events_entity_idx ON audit_events (tenant_id, entity_type, entity_id, occurred_at DESC);
CREATE INDEX audit_events_actor_idx ON audit_events (tenant_id, actor_user_id, occurred_at DESC) WHERE actor_user_id IS NOT NULL;
CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('audit_events');
REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM acube_app;
REVOKE UPDATE ON audit_events FROM acube_platform;

-- +goose Down
DROP TABLE audit_events;
DROP TABLE notification_deliveries;
DROP TABLE notifications;
