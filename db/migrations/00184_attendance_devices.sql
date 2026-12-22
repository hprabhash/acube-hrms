-- Z-33b (owner decision D-22, 2026-12-20): a vendor-neutral biometric device base, switched off by
-- default per company (attendance_settings.devices_enabled, versioned and lockable with the attendance
-- rules). A registry of devices, each with a branch and a secret (only its SHA-256 is kept); device
-- user IDs mapped to employees; pushes (the eSSL and ZKTeco push protocol) recorded as device punches
-- by a definer function on the unbound auth pool; a device is offline after 15 minutes without a push.
-- Testing with a real device is an external step for later.

-- +goose Up
ALTER TABLE attendance_settings ADD COLUMN devices_enabled boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN attendance_settings.devices_enabled IS 'Z-33b (D-22): whether biometric devices may push punches; off by default.';
GRANT UPDATE (devices_enabled) ON attendance_settings TO acube_app;

CREATE TABLE attendance_devices (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  branch_id    uuid NOT NULL,
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  serial       text NOT NULL CHECK (serial ~ '^[A-Za-z0-9_-]{4,40}$'),
  key_hash     bytea NOT NULL UNIQUE CHECK (length(key_hash) = 32),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  last_push_at timestamptz,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  retired_at   timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  CHECK ((status = 'retired') = (retired_at IS NOT NULL))
);
COMMENT ON TABLE attendance_devices IS 'Z-33b (D-22): a company''s biometric devices: branch, serial and the hash of the secret in its push address; retired, never deleted. last_push_at is set only by app.device_push.';
CREATE UNIQUE INDEX attendance_devices_serial_idx ON attendance_devices (tenant_id, serial) WHERE status = 'active';
SELECT app.apply_tenant_policy('attendance_devices');
REVOKE ALL ON attendance_devices FROM acube_app, acube_platform;
GRANT SELECT (id, tenant_id, branch_id, name, serial, status, last_push_at, created_by, created_at, retired_at) ON attendance_devices TO acube_app;
GRANT INSERT (id, tenant_id, branch_id, name, serial, key_hash), UPDATE (name, branch_id, status) ON attendance_devices TO acube_app;
CREATE POLICY attendance_devices_insert ON attendance_devices AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage')));
CREATE POLICY attendance_devices_update ON attendance_devices AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_all_scope('attendance.manage')))
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage')));
-- Stamps who registered it; a retired device stays retired, stamped once.
-- +goose StatementBegin
CREATE FUNCTION app.attendance_device_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := app.current_user_id();
    NEW.created_at := now();
    NEW.status := 'active';
    NEW.retired_at := NULL;
    NEW.last_push_at := NULL;
    RETURN NEW;
  END IF;
  IF OLD.status = 'retired' AND (NEW.status, NEW.name, NEW.branch_id) IS DISTINCT FROM (OLD.status, OLD.name, OLD.branch_id) THEN
    RAISE EXCEPTION 'a retired device does not change' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'retired' AND OLD.status = 'active' THEN
    NEW.retired_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_device_guard() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.attendance_device_guard() TO acube_app;
CREATE TRIGGER attendance_devices_guard BEFORE INSERT OR UPDATE ON attendance_devices FOR EACH ROW EXECUTE FUNCTION app.attendance_device_guard();
CREATE TRIGGER attendance_devices_no_delete BEFORE DELETE ON attendance_devices FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER attendance_devices_no_truncate BEFORE TRUNCATE ON attendance_devices FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

CREATE TABLE attendance_device_users (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  device_id      uuid NOT NULL,
  device_user_id text NOT NULL CHECK (device_user_id ~ '^[0-9A-Za-z]{1,24}$'),
  employee_id    uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (device_id, device_user_id),
  UNIQUE (device_id, employee_id),
  FOREIGN KEY (tenant_id, device_id) REFERENCES attendance_devices (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE attendance_device_users IS 'Z-33b (D-22): which employee a device''s user ID is; one ID and one employee per device. Removed to unmap.';
SELECT app.apply_tenant_policy('attendance_device_users');
REVOKE ALL ON attendance_device_users FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON attendance_device_users TO acube_app;
GRANT INSERT (tenant_id, device_id, device_user_id, employee_id) ON attendance_device_users TO acube_app;
CREATE POLICY attendance_device_users_insert ON attendance_device_users AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage')));
CREATE POLICY attendance_device_users_delete ON attendance_device_users AS RESTRICTIVE FOR DELETE TO acube_app
  USING ((SELECT app.bound_user_all_scope('attendance.manage')));

-- Device punches.
ALTER TABLE attendance_punches DROP CONSTRAINT attendance_punches_source_check;
ALTER TABLE attendance_punches
  ADD CONSTRAINT attendance_punches_source_check CHECK (source IN ('web', 'device')),
  ADD COLUMN device_id uuid,
  ADD CONSTRAINT attendance_punches_device_fk FOREIGN KEY (tenant_id, device_id) REFERENCES attendance_devices (tenant_id, id),
  ADD CONSTRAINT attendance_punches_device_source CHECK ((source = 'device') = (device_id IS NOT NULL));
COMMENT ON COLUMN attendance_punches.device_id IS 'Z-33b (D-22): the device a device punch came from.';

-- A push: the device is found by its secret's hash and its serial, active, in an active company
-- with devices switched on; it is marked seen. Each record ({"user": device user ID, "at": the
-- device's local time "YYYY-MM-DD HH:MM:SS"}) of a mapped user becomes a punch at that time in the
-- company's time zone, the opposite of the day's last punch. A record at or before the day's last
-- punch (a repeat or out of order), in the future, or in an approved payroll month is ignored; an
-- unmapped user is counted. Returns the outcome: ok, unknown or disabled.
-- +goose StatementBegin
CREATE FUNCTION app.device_push(p_key_hash bytea, p_serial text, p_records jsonb)
RETURNS TABLE (outcome text, accepted integer, ignored integer, unknown_users integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  d record; r jsonb; emp uuid; at timestamptz; wd date; closed date; last record;
  acc integer := 0; ign integer := 0; unk integer := 0;
BEGIN
  SELECT dv.id, dv.tenant_id, t.timezone, s.devices_enabled INTO d
    FROM public.attendance_devices dv
    JOIN public.tenants t ON t.id = dv.tenant_id AND t.status = 'active'
    JOIN public.attendance_settings s ON s.tenant_id = dv.tenant_id
   WHERE dv.key_hash = p_key_hash AND dv.serial = p_serial AND dv.status = 'active';
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'unknown'::text, 0, 0, 0;
    RETURN;
  END IF;
  IF NOT d.devices_enabled THEN
    RETURN QUERY SELECT 'disabled'::text, 0, 0, 0;
    RETURN;
  END IF;
  UPDATE public.attendance_devices SET last_push_at = now() WHERE id = d.id;
  IF jsonb_typeof(p_records) IS DISTINCT FROM 'array' OR jsonb_array_length(p_records) > 1000 THEN
    RAISE EXCEPTION 'records must be an array of at most 1000' USING ERRCODE = '22023';
  END IF;
  closed := app.policy_closed_through_of(d.tenant_id, 'attendance');
  FOR r IN SELECT x FROM jsonb_array_elements(p_records) x ORDER BY x ->> 'at', x ->> 'user' LOOP
    BEGIN
      at := ((r ->> 'at')::timestamp) AT TIME ZONE d.timezone;
    EXCEPTION WHEN others THEN
      ign := ign + 1;
      CONTINUE;
    END;
    SELECT m.employee_id INTO emp FROM public.attendance_device_users m WHERE m.device_id = d.id AND m.device_user_id = r ->> 'user';
    IF emp IS NULL THEN
      unk := unk + 1;
      CONTINUE;
    END IF;
    wd := (at AT TIME ZONE d.timezone)::date;
    IF at > now() + interval '5 minutes' OR (closed IS NOT NULL AND wd <= closed) THEN
      ign := ign + 1;
      CONTINUE;
    END IF;
    SELECT p.direction, p.punched_at INTO last FROM public.attendance_punches p
     WHERE p.tenant_id = d.tenant_id AND p.employee_id = emp AND p.work_date = wd
     ORDER BY p.punched_at DESC, p.id DESC LIMIT 1;
    IF last.punched_at IS NOT NULL AND at <= last.punched_at THEN
      ign := ign + 1;
      CONTINUE;
    END IF;
    INSERT INTO public.attendance_punches (tenant_id, employee_id, direction, punched_at, source, device_id)
    VALUES (d.tenant_id, emp, CASE WHEN coalesce(last.direction, 'out') = 'out' THEN 'in' ELSE 'out' END, at, 'device', d.id);
    acc := acc + 1;
  END LOOP;
  IF acc + ign + unk > 0 THEN
    PERFORM app.write_audit(d.tenant_id, 'system', NULL, 'attendance.device_punches_received', 'attendance_device', d.id,
      jsonb_build_object('accepted', acc, 'ignored', ign, 'unknownUsers', unk));
  END IF;
  RETURN QUERY SELECT 'ok'::text, acc, ign, unk;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.device_push(bytea, text, jsonb) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.device_push(bytea, text, jsonb) TO acube_auth;
COMMENT ON FUNCTION app.device_push(bytea, text, jsonb) IS 'Z-33b (D-22): records a biometric device''s push as device punches; auth pool only.';

INSERT INTO app.application_audit_actions (action) VALUES
  ('attendance.device_registered'), ('attendance.device_retired'), ('attendance.device_user_mapped'), ('attendance.device_user_unmapped');
INSERT INTO app.database_audit_actions (action) VALUES ('attendance.device_punches_received');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008; added 2026-12-22,
-- when db/scripts/check-down-guards.sh found it missing.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00184 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.database_audit_actions WHERE action = 'attendance.device_punches_received';
DELETE FROM app.application_audit_actions WHERE action IN
  ('attendance.device_registered', 'attendance.device_retired', 'attendance.device_user_mapped', 'attendance.device_user_unmapped');
DROP FUNCTION app.device_push(bytea, text, jsonb);
DELETE FROM attendance_punches WHERE source = 'device';
ALTER TABLE attendance_punches DROP CONSTRAINT attendance_punches_device_source, DROP CONSTRAINT attendance_punches_device_fk,
  DROP COLUMN device_id, DROP CONSTRAINT attendance_punches_source_check;
ALTER TABLE attendance_punches ADD CONSTRAINT attendance_punches_source_check CHECK (source IN ('web'));
DROP TABLE attendance_device_users;
DROP TABLE attendance_devices;
DROP FUNCTION app.attendance_device_guard();
REVOKE UPDATE (devices_enabled) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP COLUMN devices_enabled;
