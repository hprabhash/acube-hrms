-- +goose Up
-- Checkpoint cp13 found two breaches of standing schema rules in migrations 00184 and 00185.
--   1. attendance_device_users (00184, Z-33b) lacked the unique (tenant_id, id) key every tenant
--      table carries for tenant-scoped foreign keys (db test 01).
--   2. The notice timesheet.withdrawn (00185, Z-34a) was made in-app only; every notification type
--      can be emailed, the company and the person choosing (IMP-135; db test 168).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE attendance_device_users ADD CONSTRAINT attendance_device_users_tenant_id_id_key UNIQUE (tenant_id, id);
-- 2.
UPDATE app.notification_types SET email = true WHERE notification_type = 'timesheet.withdrawn';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00188 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
UPDATE app.notification_types SET email = false WHERE notification_type = 'timesheet.withdrawn';
ALTER TABLE attendance_device_users DROP CONSTRAINT attendance_device_users_tenant_id_id_key;
