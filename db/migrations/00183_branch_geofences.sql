-- Z-33a (owner decision D-22, 2026-12-20): an optional geofence per branch, off by default. HR sets
-- the office location and a radius (200 m by default). Location is read only at check-in and
-- check-out, and only where the branch's geofence is on; a punch keeps only inside or outside and
-- the distance in metres, never coordinates. A refused location counts as outside (no distance).
-- The geofence is part of the attendance policy area: locked by its lock and versioned with it.

-- +goose Up
CREATE TABLE branch_geofences (
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  branch_id     uuid NOT NULL,
  enabled       boolean NOT NULL DEFAULT false,
  latitude      numeric(8, 6) CHECK (latitude BETWEEN -90 AND 90),
  longitude     numeric(9, 6) CHECK (longitude BETWEEN -180 AND 180),
  radius_metres integer NOT NULL DEFAULT 200 CHECK (radius_metres BETWEEN 50 AND 2000),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid,
  PRIMARY KEY (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (NOT enabled OR latitude IS NOT NULL)
);
COMMENT ON TABLE branch_geofences IS 'Z-33a (D-22): a branch''s office location and radius (provisional default 200 m), off by default. A branch without a row has no geofence. Locked and versioned with the attendance policy area.';
SELECT app.apply_tenant_policy('branch_geofences');
REVOKE ALL ON branch_geofences FROM acube_app, acube_platform;
GRANT SELECT ON branch_geofences TO acube_app;
GRANT INSERT (tenant_id, branch_id, enabled, latitude, longitude, radius_metres), UPDATE (enabled, latitude, longitude, radius_metres) ON branch_geofences TO acube_app;
CREATE POLICY branch_geofences_insert ON branch_geofences AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage')));
CREATE POLICY branch_geofences_update ON branch_geofences AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_all_scope('attendance.manage')))
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage')));
-- +goose StatementBegin
CREATE FUNCTION app.branch_geofence_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := app.current_user_id();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.branch_geofence_stamp() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.branch_geofence_stamp() TO acube_app;
CREATE TRIGGER branch_geofences_stamp BEFORE INSERT OR UPDATE ON branch_geofences FOR EACH ROW EXECUTE FUNCTION app.branch_geofence_stamp();
CREATE TRIGGER branch_geofences_no_delete BEFORE DELETE ON branch_geofences FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER branch_geofences_no_truncate BEFORE TRUNCATE ON branch_geofences FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
UPDATE app.policy_setting_areas SET lock_tables = '{attendance_settings,shifts,branch_geofences}' WHERE key = 'attendance';
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON branch_geofences
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('attendance');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON branch_geofences
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('attendance');

-- A punch where the geofence is on: inside or outside, and the distance from the office (none
-- when the location was refused). Off, both are null.
ALTER TABLE attendance_punches
  ADD COLUMN location text CHECK (location IN ('inside', 'outside')),
  ADD COLUMN distance_metres integer CHECK (distance_metres BETWEEN 0 AND 20100000),
  ADD CONSTRAINT attendance_punches_distance_located CHECK (location IS NOT NULL OR distance_metres IS NULL);
COMMENT ON COLUMN attendance_punches.location IS 'Z-33a (D-22): inside or outside the branch geofence at the punch; null where it is off. Never coordinates.';
COMMENT ON COLUMN attendance_punches.distance_metres IS 'Z-33a (D-22): metres from the office; null when off or the location was refused.';
GRANT INSERT (location, distance_metres) ON attendance_punches TO acube_app;

-- The caller's own branch geofence today, when it is on: the API needs it to place a punch, and
-- an employee cannot read their position history.
-- +goose StatementBegin
CREATE FUNCTION app.my_geofence() RETURNS TABLE (latitude numeric, longitude numeric, radius_metres integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT g.latitude, g.longitude, g.radius_metres
    FROM public.employees e
    JOIN public.tenants t ON t.id = e.tenant_id
    JOIN LATERAL (SELECT p.branch_id FROM public.employee_positions p
                   WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
                     AND p.effective_from <= (now() AT TIME ZONE t.timezone)::date
                     AND (p.effective_to IS NULL OR p.effective_to > (now() AT TIME ZONE t.timezone)::date)
                   ORDER BY p.effective_from DESC LIMIT 1) p ON true
    JOIN public.branch_geofences g ON g.tenant_id = e.tenant_id AND g.branch_id = p.branch_id AND g.enabled
   WHERE e.tenant_id = app.current_tenant_id() AND e.user_id = app.current_user_id()
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.my_geofence() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.my_geofence() TO acube_app;
COMMENT ON FUNCTION app.my_geofence() IS 'Z-33a (D-22): the bound user''s own branch geofence today, only when it is on.';

INSERT INTO app.application_audit_actions (action) VALUES ('attendance.geofence_set');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008; added 2026-12-22,
-- when db/scripts/check-down-guards.sh found it missing.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00183 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'attendance.geofence_set';
DROP FUNCTION app.my_geofence();
REVOKE INSERT (location, distance_metres) ON attendance_punches FROM acube_app;
ALTER TABLE attendance_punches DROP CONSTRAINT attendance_punches_distance_located, DROP COLUMN distance_metres, DROP COLUMN location;
DELETE FROM policy_setting_versions WHERE area = 'attendance' AND value ? 'branch_geofences';
UPDATE app.policy_setting_areas SET lock_tables = '{attendance_settings,shifts}' WHERE key = 'attendance';
DROP TABLE branch_geofences;
DROP FUNCTION app.branch_geofence_stamp();
