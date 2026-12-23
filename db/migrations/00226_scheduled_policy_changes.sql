-- Migration 00226 (Z-52a; KL-121; IMP-361): a policy settings change chosen to apply from a later
-- date.
--
-- 1. app.policy_setting_areas.schedulable marks the areas whose settings can be dated ahead: those
--    tied to a period (payroll month, leave year, timesheet week), whose owning screen saves one
--    settings row. Lists such as leave types, shifts or salary components still change from today.
-- 2. policy_setting_schedules: each scheduled change, as the columns of the settings row it changes
--    and their new values. Written only by the functions below.
-- 3. app.policy_setting_capture(area): the area's settings now, for a bound owner of the area. The
--    API takes it before and after running the screen's own save (every rule of that save applies),
--    rolls the save back, and passes both to
--    app.schedule_policy_setting_change(area, apply_on, before, after). That function checks:
--    - the owner's permission for all branches, and that the area is not locked (ACB11);
--    - a date after today and after the area's closed period, at most 366 days ahead (22023);
--    - that only the settings row changed (22023, constraint policy_schedule_store_only);
--    - that the company has its settings row (22023, policy_schedule_first_save);
--    - that the values fit the table (applied and rolled back in a subtransaction).
--    It keeps only the columns that differ, at most one pending change per area and date (23505),
--    and is audited (policy_setting.change_scheduled).
-- 4. app.cancel_policy_setting_change(id): the area's owner cancels a pending change (ACB04 when it
--    is not theirs to cancel, 22023 when it is not pending); audited.
-- 5. app.apply_policy_setting_changes(today), for the worker: each pending change due by then is
--    written to the settings row. Its version is recorded from the later of the chosen date and the
--    day after the closed period, as 'Scheduled change', changed by the person who scheduled it.
--    A change to a locked area, or one whose values no longer fit, is blocked, not applied.
--    Both outcomes are audited (policy_setting.change_applied, policy_setting.change_blocked).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
-- 1.
ALTER TABLE app.policy_setting_areas ADD COLUMN schedulable boolean NOT NULL DEFAULT false;
UPDATE app.policy_setting_areas SET schedulable = true
 WHERE key IN ('attendance', 'claims', 'leave', 'leave_policy', 'payroll', 'statutory_outputs', 'timesheets');

-- 2.
CREATE TABLE policy_setting_schedules (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  area         text NOT NULL REFERENCES app.policy_setting_areas (key),
  apply_on     date NOT NULL,
  changes      jsonb NOT NULL CHECK (jsonb_typeof(changes) = 'object' AND changes <> '{}'::jsonb),
  state        text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'applied', 'cancelled', 'blocked')),
  outcome      text CHECK (length(outcome) <= 300),
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_by   uuid,
  decided_at   timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK ((state = 'pending') = (decided_at IS NULL))
);
COMMENT ON TABLE policy_setting_schedules IS 'Z-52a (KL-121): a policy settings change chosen to apply from a later date: the settings row''s columns and their new values. Written only by app.schedule_policy_setting_change, app.cancel_policy_setting_change and app.apply_policy_setting_changes.';
CREATE UNIQUE INDEX policy_setting_schedules_one_pending ON policy_setting_schedules (tenant_id, area, apply_on) WHERE state = 'pending';
CREATE INDEX policy_setting_schedules_due ON policy_setting_schedules (apply_on) WHERE state = 'pending';
SELECT app.apply_tenant_policy('policy_setting_schedules');
CREATE TRIGGER policy_setting_schedules_no_delete BEFORE DELETE ON policy_setting_schedules FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER policy_setting_schedules_no_truncate BEFORE TRUNCATE ON policy_setting_schedules FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON policy_setting_schedules FROM acube_app, acube_platform;
GRANT SELECT ON policy_setting_schedules TO acube_app;

INSERT INTO app.database_audit_actions (action) VALUES
  ('policy_setting.change_scheduled'), ('policy_setting.change_cancelled'),
  ('policy_setting.change_applied'), ('policy_setting.change_blocked');

-- The settings row's part of a snapshot: the child tables' keys removed.
-- +goose StatementBegin
CREATE FUNCTION app.policy_setting_row_part(p_area text, p_snapshot jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_snapshot - coalesce((SELECT a.lock_tables[2:] FROM app.policy_setting_areas a WHERE a.key = p_area), '{}'::text[])
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_row_part(text, jsonb) FROM PUBLIC, acube_app, acube_platform;

-- Writes the given columns of the area's settings row (definer callers only).
-- +goose StatementBegin
CREATE FUNCTION app.policy_setting_write_row(p_tenant uuid, p_area text, p_changes jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_store text;
  v_cols text;
  v_bad text;
  v_rows integer;
BEGIN
  SELECT a.store_table INTO v_store FROM app.policy_setting_areas a WHERE a.key = p_area;
  SELECT k INTO v_bad FROM jsonb_object_keys(p_changes) k
   WHERE k IN ('tenant_id', 'updated_at', 'updated_by', 'version', 'created_at', 'created_by')
      OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                      WHERE a.attrelid = format('public.%I', v_store)::regclass AND a.attname = k AND a.attnum > 0 AND NOT a.attisdropped)
   LIMIT 1;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'not a setting of %: %', p_area, v_bad USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(format('%I', k), ', ' ORDER BY k) INTO v_cols FROM jsonb_object_keys(p_changes) k;
  EXECUTE format('UPDATE public.%I s SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)) WHERE s.tenant_id = $2',
                 v_store, v_cols, v_cols, v_store)
    USING p_changes, p_tenant;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'the company has no % settings row', p_area USING ERRCODE = '22023';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_write_row(uuid, text, jsonb) FROM PUBLIC, acube_app, acube_platform;

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.policy_setting_capture(p_area text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM app.policy_setting_areas x WHERE x.key = p_area;
  IF NOT FOUND OR NOT a.schedulable OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope(a.owner_permission) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN coalesce(app.policy_setting_snapshot(app.current_tenant_id(), p_area), '{}'::jsonb);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_capture(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.policy_setting_capture(text) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.schedule_policy_setting_change(p_area text, p_apply_on date, p_before jsonb, p_after jsonb) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  a record;
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_today date;
  v_now jsonb;
  v_changes jsonb;
  v_id uuid;
BEGIN
  SELECT * INTO a FROM app.policy_setting_areas x WHERE x.key = p_area;
  IF NOT FOUND OR NOT a.schedulable OR v_user IS NULL OR NOT app.bound_user_all_scope(a.owner_permission) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('policy_setting_lock:' || v_tenant::text || ':' || p_area, 0));
  IF EXISTS (SELECT 1 FROM public.policy_setting_locks l WHERE l.tenant_id = v_tenant AND l.area = p_area AND l.unlocked_at IS NULL) THEN
    RAISE EXCEPTION 'the % settings are locked', p_area USING ERRCODE = 'ACB11';
  END IF;
  v_today := app.company_today(v_tenant);
  IF p_apply_on IS NULL OR p_apply_on <= v_today OR p_apply_on > v_today + 366
     OR p_apply_on <= coalesce(app.policy_closed_through_of(v_tenant, p_area), v_today) THEN
    RAISE EXCEPTION 'choose a day after today and after the closed period, at most a year ahead' USING ERRCODE = '22023', CONSTRAINT = 'policy_schedule_date';
  END IF;
  v_now := coalesce(app.policy_setting_snapshot(v_tenant, p_area), '{}'::jsonb);
  -- A company still on the built-in defaults with no settings row yet: a change dated ahead would
  -- have no row to write on its day.
  IF app.policy_setting_row_part(p_area, v_now) = '{}'::jsonb THEN
    RAISE EXCEPTION 'save the settings once first' USING ERRCODE = '22023', CONSTRAINT = 'policy_schedule_first_save';
  END IF;
  IF p_before IS DISTINCT FROM v_now THEN
    RAISE EXCEPTION 'the settings changed meanwhile' USING ERRCODE = 'ACB06';
  END IF;
  IF (p_before - ARRAY(SELECT jsonb_object_keys(app.policy_setting_row_part(p_area, p_before))))
     IS DISTINCT FROM (p_after - ARRAY(SELECT jsonb_object_keys(app.policy_setting_row_part(p_area, p_after)))) THEN
    RAISE EXCEPTION 'only the settings themselves can be dated ahead' USING ERRCODE = '22023', CONSTRAINT = 'policy_schedule_store_only';
  END IF;
  SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb) INTO v_changes
    FROM jsonb_each(app.policy_setting_row_part(p_area, p_after)) AS e(k, v)
   WHERE (p_before -> k) IS DISTINCT FROM v;
  IF v_changes = '{}'::jsonb THEN
    RAISE EXCEPTION 'nothing changes' USING ERRCODE = '22023', CONSTRAINT = 'policy_schedule_nothing';
  END IF;
  -- The values must fit the table: written and undone in a subtransaction.
  BEGIN
    PERFORM app.policy_setting_write_row(v_tenant, p_area, v_changes);
    RAISE EXCEPTION 'fits' USING ERRCODE = 'ACBF0';
  EXCEPTION WHEN SQLSTATE 'ACBF0' THEN
    NULL;
  END;
  INSERT INTO public.policy_setting_schedules (tenant_id, area, apply_on, changes, created_by)
  VALUES (v_tenant, p_area, p_apply_on, v_changes, v_user)
  RETURNING id INTO v_id;
  PERFORM app.write_audit(v_tenant, 'user', v_user, 'policy_setting.change_scheduled', 'policy_setting_schedule', v_id,
    jsonb_build_object('area', p_area, 'applyOn', p_apply_on, 'settings', (SELECT jsonb_agg(k ORDER BY k) FROM jsonb_object_keys(v_changes) k)));
  RETURN v_id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.schedule_policy_setting_change(text, date, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.schedule_policy_setting_change(text, date, jsonb, jsonb) TO acube_app;

-- 4.
-- +goose StatementBegin
CREATE FUNCTION app.cancel_policy_setting_change(p_id uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s record;
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
BEGIN
  SELECT x.*, a.owner_permission INTO s
    FROM public.policy_setting_schedules x JOIN app.policy_setting_areas a ON a.key = x.area
   WHERE x.tenant_id = v_tenant AND x.id = p_id FOR UPDATE OF x;
  IF NOT FOUND OR v_user IS NULL OR NOT app.bound_user_all_scope(s.owner_permission) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF s.state <> 'pending' THEN
    RAISE EXCEPTION 'the change is %', s.state USING ERRCODE = '22023', CONSTRAINT = 'policy_schedule_not_pending';
  END IF;
  UPDATE public.policy_setting_schedules SET state = 'cancelled', decided_by = v_user, decided_at = now()
   WHERE tenant_id = v_tenant AND id = p_id;
  PERFORM app.write_audit(v_tenant, 'user', v_user, 'policy_setting.change_cancelled', 'policy_setting_schedule', p_id,
    jsonb_build_object('area', s.area, 'applyOn', s.apply_on));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.cancel_policy_setting_change(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.cancel_policy_setting_change(uuid) TO acube_app;

-- 5.
-- +goose StatementBegin
CREATE FUNCTION app.apply_policy_setting_changes(p_today date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r record;
  v_done integer := 0;
  v_value jsonb;
  v_last integer;
  v_last_value jsonb;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT s.* FROM public.policy_setting_schedules s
      JOIN public.tenants t ON t.id = s.tenant_id AND t.status = 'active'
     WHERE s.state = 'pending' AND s.apply_on <= p_today
     ORDER BY s.tenant_id, s.area, s.apply_on, s.id
     FOR UPDATE OF s SKIP LOCKED
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('policy_setting_lock:' || r.tenant_id::text || ':' || r.area, 0));
    IF EXISTS (SELECT 1 FROM public.policy_setting_locks l WHERE l.tenant_id = r.tenant_id AND l.area = r.area AND l.unlocked_at IS NULL) THEN
      UPDATE public.policy_setting_schedules SET state = 'blocked', decided_at = now(),
             outcome = 'The settings were locked on the day. Unlock them and make the change again.'
       WHERE tenant_id = r.tenant_id AND id = r.id;
      PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'policy_setting.change_blocked', 'policy_setting_schedule', r.id,
        jsonb_build_object('area', r.area, 'applyOn', r.apply_on, 'why', 'locked'));
      CONTINUE;
    END IF;
    BEGIN
      PERFORM app.policy_setting_write_row(r.tenant_id, r.area, r.changes);
      PERFORM pg_advisory_xact_lock(hashtextextended('policy_setting_versions:' || r.tenant_id::text || ':' || r.area, 0));
      v_value := app.policy_setting_snapshot(r.tenant_id, r.area);
      SELECT v.version, v.value INTO v_last, v_last_value
        FROM public.policy_setting_versions v WHERE v.tenant_id = r.tenant_id AND v.area = r.area
       ORDER BY v.version DESC LIMIT 1;
      IF v_last IS NULL OR v_last_value IS DISTINCT FROM v_value THEN
        INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
        VALUES (r.tenant_id, r.area, coalesce(v_last, 0) + 1, v_value,
                greatest(r.apply_on, coalesce(app.policy_closed_through_of(r.tenant_id, r.area) + 1, r.apply_on)),
                'Scheduled change', r.created_by);
      END IF;
      UPDATE public.policy_setting_schedules SET state = 'applied', decided_at = now()
       WHERE tenant_id = r.tenant_id AND id = r.id;
      PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'policy_setting.change_applied', 'policy_setting_schedule', r.id,
        jsonb_build_object('area', r.area, 'applyOn', r.apply_on));
      v_done := v_done + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.policy_setting_schedules SET state = 'blocked', decided_at = now(),
             outcome = 'The saved values no longer fit the settings. Make the change again.'
       WHERE tenant_id = r.tenant_id AND id = r.id;
      PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'policy_setting.change_blocked', 'policy_setting_schedule', r.id,
        jsonb_build_object('area', r.area, 'applyOn', r.apply_on, 'why', 'values'));
    END;
  END LOOP;
  RETURN v_done;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.apply_policy_setting_changes(date) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.apply_policy_setting_changes(date) TO acube_worker;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00226 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.apply_policy_setting_changes(date);
DROP FUNCTION app.cancel_policy_setting_change(uuid);
DROP FUNCTION app.schedule_policy_setting_change(text, date, jsonb, jsonb);
DROP FUNCTION app.policy_setting_capture(text);
DROP FUNCTION app.policy_setting_write_row(uuid, text, jsonb);
DROP FUNCTION app.policy_setting_row_part(text, jsonb);
DELETE FROM audit_events WHERE action LIKE 'policy_setting.change_%';
DELETE FROM app.database_audit_actions WHERE action LIKE 'policy_setting.change_%';
DROP TABLE policy_setting_schedules;
ALTER TABLE app.policy_setting_areas DROP COLUMN schedulable;
