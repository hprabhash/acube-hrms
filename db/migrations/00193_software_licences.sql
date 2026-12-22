-- +goose Up
-- Z-37b (owner decision D-27 (6); KL-95 part): software licences with seats, assignments and an
-- expiry warning.
--   1. software_licences: a name (unique in the company, whatever the case), a publisher, a number of
--      seats, an optional expiry date and an optional branch. Kept like an asset (Z-37a): assets.view
--      reads and assets.manage writes, in the branches a grant covers; without a branch, all-branch
--      grants only. A holder of a seat reads the licence.
--   2. licence_seats: a seat given to one employee, released once on or after it was given. Never
--      more open seats than the licence has, and its seats never cut below those in use
--      (app.guard_licence_seat and app.guard_licence_seats, definers that lock the licence).
--   3. asset_settings.licence_warning_days (30, a provisional operational default the company edits
--      in the assets settings, versioned with them): app.licence_expiry_run (the worker, hourly) tells
--      the asset managers covering the licence's branch once when its expiry is that close; a new
--      expiry date warns again (licence.expiring).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 3 (the setting first, as the run reads it).
ALTER TABLE asset_settings ADD COLUMN licence_warning_days smallint NOT NULL DEFAULT 30
  CONSTRAINT asset_settings_licence_warning_days_check CHECK (licence_warning_days BETWEEN 1 AND 365);
COMMENT ON COLUMN asset_settings.licence_warning_days IS 'Z-37b (D-27 (6)): how many days before a licence expires its managers are warned; a provisional operational default.';
GRANT UPDATE (licence_warning_days) ON asset_settings TO acube_app;
-- Branch IT reads no assets settings (all-branch grants only, 00027), yet sees the warning days on
-- its licences list.
-- +goose StatementBegin
CREATE FUNCTION app.licence_warning_days() RETURNS smallint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.licence_warning_days FROM public.asset_settings s WHERE s.tenant_id = app.current_tenant_id()
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.licence_warning_days() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.licence_warning_days() TO acube_app;
COMMENT ON FUNCTION app.licence_warning_days() IS 'The caller''s company''s licence warning days (Z-37b), for branch IT, which reads no assets settings.';

-- 1.
CREATE TABLE software_licences (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  branch_id         uuid,
  name              text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  publisher         text CHECK (length(btrim(publisher)) BETWEEN 1 AND 120),
  seats             integer NOT NULL CHECK (seats BETWEEN 1 AND 100000),
  expires_on        date,
  notes             text CHECK (length(notes) <= 1000),
  expiry_warned_on  date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id)
);
COMMENT ON TABLE software_licences IS 'Z-37b (D-27 (6)): a software licence with seats; kept by a branch or by all-branch IT.';
COMMENT ON COLUMN software_licences.expiry_warned_on IS 'When app.licence_expiry_run warned about the present expiry date; cleared when the date changes.';
CREATE UNIQUE INDEX software_licences_name_key ON software_licences (tenant_id, lower(btrim(name)));
CREATE INDEX software_licences_branch_idx ON software_licences (tenant_id, branch_id);
CREATE TRIGGER software_licences_updated_at BEFORE UPDATE ON software_licences FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('software_licences');
REVOKE ALL ON software_licences FROM acube_app, acube_platform;
GRANT SELECT ON software_licences TO acube_app;
GRANT INSERT (id, tenant_id, branch_id, name, publisher, seats, expires_on, notes),
      UPDATE (branch_id, name, publisher, seats, expires_on, notes) ON software_licences TO acube_app;

-- 2.
CREATE TABLE licence_seats (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  licence_id   uuid NOT NULL,
  employee_id  uuid NOT NULL,
  assigned_on  date NOT NULL,
  released_on  date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (released_on IS NULL OR released_on >= assigned_on),
  FOREIGN KEY (tenant_id, licence_id) REFERENCES software_licences (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE licence_seats IS 'Z-37b (D-27 (6)): a licence seat given to an employee, released once.';
CREATE UNIQUE INDEX licence_seats_open_key ON licence_seats (tenant_id, licence_id, employee_id) WHERE released_on IS NULL;
CREATE INDEX licence_seats_employee_idx ON licence_seats (tenant_id, employee_id) WHERE released_on IS NULL;
CREATE TRIGGER licence_seats_updated_at BEFORE UPDATE ON licence_seats FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('licence_seats');
REVOKE ALL ON licence_seats FROM acube_app, acube_platform;
GRANT SELECT ON licence_seats TO acube_app;
GRANT INSERT (id, tenant_id, licence_id, employee_id, assigned_on), UPDATE (released_on) ON licence_seats TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.licence_branch(p_licence uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.branch_id FROM public.software_licences l WHERE l.tenant_id = app.current_tenant_id() AND l.id = p_licence
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.licence_branch(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.licence_branch(uuid) TO acube_app;
COMMENT ON FUNCTION app.licence_branch(uuid) IS 'A licence''s branch for the seat policies (Z-37b), read past row security; the caller''s company only.';

CREATE POLICY software_licences_select ON software_licences AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_branch('assets.view', branch_id) OR app.bound_user_covers_branch('assets.manage', branch_id)
         OR EXISTS (SELECT 1 FROM public.licence_seats s WHERE s.tenant_id = software_licences.tenant_id AND s.licence_id = software_licences.id
                       AND s.released_on IS NULL AND app.bound_user_is_employee(s.employee_id)));
CREATE POLICY software_licences_insert ON software_licences AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_branch('assets.manage', branch_id));
CREATE POLICY software_licences_update ON software_licences AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_branch('assets.manage', branch_id)) WITH CHECK (app.bound_user_covers_branch('assets.manage', branch_id));
CREATE POLICY licence_seats_select ON licence_seats AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_branch('assets.view', app.licence_branch(licence_id)) OR app.bound_user_covers_branch('assets.manage', app.licence_branch(licence_id))
         OR app.bound_user_is_employee(employee_id));
CREATE POLICY licence_seats_insert ON licence_seats AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_branch('assets.manage', app.licence_branch(licence_id)));
CREATE POLICY licence_seats_update ON licence_seats AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_branch('assets.manage', app.licence_branch(licence_id)))
  WITH CHECK (app.bound_user_covers_branch('assets.manage', app.licence_branch(licence_id)));

-- The seat count, under the licence's lock: seats are given only while one is free, and the licence
-- never has fewer seats than are in use. A seat changes only by its release, once.
-- +goose StatementBegin
CREATE FUNCTION app.guard_licence_seat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_seats integer; v_branch uuid; v_used integer;
BEGIN
  SELECT l.seats, l.branch_id INTO v_seats, v_branch FROM public.software_licences l
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.licence_id FOR UPDATE;
  IF app.current_user_id() IS NOT NULL AND NOT app.bound_user_covers_branch('assets.manage', v_branch) THEN
    RAISE EXCEPTION 'licence % is not in your reach', NEW.licence_id USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.released_on IS NOT NULL THEN
      RAISE EXCEPTION 'a seat is given open' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO v_used FROM public.licence_seats s
     WHERE s.tenant_id = NEW.tenant_id AND s.licence_id = NEW.licence_id AND s.released_on IS NULL;
    IF v_used >= v_seats THEN
      RAISE EXCEPTION 'licence % has no free seat', NEW.licence_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.licence_id <> OLD.licence_id OR NEW.employee_id <> OLD.employee_id OR NEW.assigned_on <> OLD.assigned_on THEN
    RAISE EXCEPTION 'seat % keeps its licence, holder and date', OLD.id USING ERRCODE = '23514';
  END IF;
  IF OLD.released_on IS NOT NULL AND NEW.released_on IS DISTINCT FROM OLD.released_on THEN
    RAISE EXCEPTION 'seat % is already released', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER licence_seats_guard BEFORE INSERT OR UPDATE ON licence_seats FOR EACH ROW EXECUTE FUNCTION app.guard_licence_seat();

-- +goose StatementBegin
CREATE FUNCTION app.guard_licence_seats() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.seats < OLD.seats AND NEW.seats < (SELECT count(*) FROM public.licence_seats s
                                              WHERE s.tenant_id = NEW.tenant_id AND s.licence_id = NEW.id AND s.released_on IS NULL) THEN
    RAISE EXCEPTION 'licence % has more seats in use than %', NEW.id, NEW.seats USING ERRCODE = '23514';
  END IF;
  IF NEW.expires_on IS DISTINCT FROM OLD.expires_on THEN
    NEW.expiry_warned_on := NULL;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER software_licences_guard BEFORE UPDATE ON software_licences FOR EACH ROW EXECUTE FUNCTION app.guard_licence_seats();

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.licence_expiry_run(p_today date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r record; v_users uuid[]; v_sent integer := 0;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT l.tenant_id, l.id, l.branch_id, l.name, l.expires_on
      FROM public.software_licences l
      JOIN public.tenants t ON t.id = l.tenant_id AND t.status = 'active'
      JOIN public.asset_settings s ON s.tenant_id = l.tenant_id
     WHERE l.expires_on IS NOT NULL AND l.expiry_warned_on IS NULL AND l.expires_on - s.licence_warning_days <= p_today
     ORDER BY l.tenant_id, l.expires_on, l.id
     FOR UPDATE OF l SKIP LOCKED
  LOOP
    v_users := ARRAY(
      SELECT DISTINCT ur.user_id
        FROM public.user_roles ur
        JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
         AND rp.grant_kind = 'use' AND rp.permission_code = 'assets.manage'
        JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
       WHERE ur.tenant_id = r.tenant_id
         AND (ur.all_branches OR (r.branch_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_role_branches urb
                                          WHERE urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id AND urb.branch_id = r.branch_id)))
       ORDER BY ur.user_id);
    PERFORM app.notify_in(r.tenant_id, 'licence.expiring', v_users, NULL,
      jsonb_build_object('date', to_char(r.expires_on, 'FMDD Mon YYYY')), true);
    UPDATE public.software_licences SET expiry_warned_on = p_today WHERE tenant_id = r.tenant_id AND id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.licence_expiry_run(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.licence_expiry_run(date) TO acube_worker;

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (89, 'licence.expiring', 'system', 'A software licence expires on {date}', '/assets/licences', true, false, 'Assets & help desk', 'Licence expiring',
     'To the asset managers of the licence''s branch when its expiry is within the warning days of the assets settings', 'A software licence expires soon', 'Hi {first_name}, a software licence at {company} expires soon. Renew it or plan for its end.');
INSERT INTO app.application_audit_actions (action) VALUES ('licence.created'), ('licence.updated'), ('licence.seat_assigned'), ('licence.seat_released');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00193 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('licence.created', 'licence.updated', 'licence.seat_assigned', 'licence.seat_released');
DELETE FROM app.notification_types WHERE notification_type = 'licence.expiring';
DROP FUNCTION app.licence_expiry_run(date);
DROP POLICY software_licences_select ON software_licences;
DROP TABLE licence_seats;
DROP TABLE software_licences;
DROP FUNCTION app.guard_licence_seat();
DROP FUNCTION app.guard_licence_seats();
DROP FUNCTION app.licence_branch(uuid);
DROP FUNCTION app.licence_warning_days();
ALTER TABLE asset_settings DROP COLUMN licence_warning_days;
