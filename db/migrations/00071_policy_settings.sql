-- +goose Up
-- IMP-152: the policy settings framework (owner directives of 2026-12-16: every policy value
-- editable by its owning role, versioned, audited, with its source; settings lockable). Retrofitted
-- onto the existing settings stores rather than duplicating them: each store keeps its table,
-- handler and screen; this adds:
-- 1. app.policy_setting_areas: the catalogue of setting areas (one per store), with the tables an
--    area's lock covers, its owning permission, its period kind and its default source.
-- 2. policy_setting_versions: each area's values (the store row, and the other tables it covers as arrays) as versions (append-only), with source, who
--    and when, and effective_from: null for the baseline ("from the start"), otherwise the later of
--    the company's today and the day after the area's last closed period. Written only by the
--    definer trigger app.record_policy_setting_version; a write that changes no value records nothing.
-- 3. policy_setting_locks: an org admin's lock with a reason (3-500 characters), and its unlock with
--    a reason; one open lock per area. Written only by app.lock_policy_setting and
--    app.unlock_policy_setting (all-branch organization.settings.manage), audited.
-- 4. app.policy_setting_lock_guard: refuses a bound user's write to every table an area's lock
--    covers while it is locked (SQLSTATE ACB11). Owner-level work is not refused.
-- 5. app.policy_closed_through(area): for payroll-month areas, the last day of the latest regular
--    payroll run approved or disbursed; app.policy_setting_version_on(area, day): the values in
--    force on a day (the highest version dated on or before it).

INSERT INTO app.database_audit_actions (action) VALUES ('policy_setting.locked'), ('policy_setting.unlocked');

CREATE TABLE app.policy_setting_areas (
  key              text PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{1,39}$'),
  title            text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 80),
  store_table      text NOT NULL,
  lock_tables      text[] NOT NULL CHECK (cardinality(lock_tables) >= 1 AND store_table = lock_tables[1]),
  owner_permission text NOT NULL,
  period_kind      text NOT NULL CHECK (period_kind IN ('payroll_month', 'none')),
  statutory        boolean NOT NULL DEFAULT false,
  default_source   text NOT NULL CHECK (length(btrim(default_source)) BETWEEN 1 AND 300),
  screen_path      text CHECK (screen_path ~ '^/[a-z]'),
  sort_order       smallint NOT NULL UNIQUE
);
COMMENT ON TABLE app.policy_setting_areas IS 'The policy setting areas over the existing settings stores (IMP-152): the tables an area''s lock covers, its owning permission (all branches), its period kind and its default source.';
INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('organization', 'Security and sign-in', 'organization_settings', '{organization_settings}', 'organization.settings.manage', 'none', false,
   'Approved security defaults (BR-SEC-001, ADR-007)', '/admin/settings', 1),
  ('notifications', 'Notifications', 'notification_settings', '{notification_settings}', 'organization.settings.manage', 'none', false,
   'Provisional default (IMP-135, owner directive 2026-12-13)', '/admin/settings/notifications', 2),
  ('attendance', 'Attendance rules and shifts', 'attendance_settings', '{attendance_settings,shifts}', 'attendance.manage', 'payroll_month', false,
   'Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)', '/hr/attendance?tab=shifts', 3),
  ('leave', 'Leave settings and types', 'leave_settings', '{leave_settings,leave_types}', 'leave.manage', 'payroll_month', false,
   'Owner decision 2026-12-16 (items 4, 30); provisional default (IMP-066)', '/hr/leave', 4),
  ('payroll', 'Payroll settings and salary components', 'payroll_settings', '{payroll_settings,salary_components}', 'payroll.settings.manage', 'payroll_month', true,
   'Provisional statutory default (owner decisions 2026-12-12 and 2026-12-16, items 6 to 8): CA to confirm', '/payroll/settings', 5),
  ('exits', 'Exits and notice', 'exit_settings', '{exit_settings}', 'exits.manage', 'none', false,
   'Owner decision 2026-12-16 (item 11); provisional default (IMP-124)', '/hr/exits/settings', 6),
  ('onboarding', 'Onboarding', 'onboarding_settings', '{onboarding_settings}', 'onboarding.manage', 'none', false,
   'Owner decision 2026-12-16 (item 29); provisional default (IMP-121)', '/hr/onboarding', 7),
  ('helpdesk', 'Help desk', 'helpdesk_settings', '{helpdesk_settings}', 'organization.settings.manage', 'none', false,
   'Owner decision 2026-12-16 (item 29); provisional default (IMP-117)', '/helpdesk/settings', 8),
  ('projects', 'Project dashboard and planner', 'project_settings', '{project_settings}', 'projects.master.manage', 'none', false,
   'Provisional default (IMP-131 and IMP-140, owner directive 2026-12-13)', NULL, 9);
REVOKE ALL ON app.policy_setting_areas FROM PUBLIC;
GRANT SELECT ON app.policy_setting_areas TO acube_app;

CREATE TABLE policy_setting_versions (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  area           text NOT NULL REFERENCES app.policy_setting_areas (key),
  version        integer NOT NULL CHECK (version >= 1),
  value          jsonb NOT NULL CHECK (jsonb_typeof(value) = 'object'),
  effective_from date,
  source         text NOT NULL CHECK (length(btrim(source)) BETWEEN 1 AND 300),
  changed_by     uuid,
  changed_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, area, version),
  FOREIGN KEY (tenant_id, changed_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE policy_setting_versions IS 'Each version of a company''s policy settings area (IMP-152): the values, from when they apply (null: from the start), the source and who changed them. Append-only, written by app.record_policy_setting_version.';
SELECT app.apply_tenant_policy('policy_setting_versions');
CREATE TRIGGER policy_setting_versions_append_only BEFORE UPDATE OR DELETE ON policy_setting_versions FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER policy_setting_versions_no_truncate BEFORE TRUNCATE ON policy_setting_versions FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON policy_setting_versions FROM acube_app, acube_platform;
GRANT SELECT ON policy_setting_versions TO acube_app;

CREATE TABLE policy_setting_locks (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  area          text NOT NULL REFERENCES app.policy_setting_areas (key),
  reason        text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  locked_by     uuid NOT NULL,
  locked_at     timestamptz NOT NULL DEFAULT now(),
  unlocked_by   uuid,
  unlocked_at   timestamptz,
  unlock_reason text CHECK (length(btrim(unlock_reason)) BETWEEN 3 AND 500),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, locked_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, unlocked_by) REFERENCES users (tenant_id, id),
  CHECK ((unlocked_at IS NULL) = (unlocked_by IS NULL) AND (unlocked_at IS NULL) = (unlock_reason IS NULL))
);
COMMENT ON TABLE policy_setting_locks IS 'An org admin''s lock on a policy settings area, with the reason, and its unlock with a reason (IMP-152). One open lock per area; never deleted.';
CREATE UNIQUE INDEX policy_setting_locks_one_open ON policy_setting_locks (tenant_id, area) WHERE unlocked_at IS NULL;
SELECT app.apply_tenant_policy('policy_setting_locks');
REVOKE ALL ON policy_setting_locks FROM acube_app, acube_platform;
GRANT SELECT ON policy_setting_locks TO acube_app;

-- A lock is closed once, by its unlock; nothing else changes.
-- +goose StatementBegin
CREATE FUNCTION app.policy_setting_lock_row_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.unlocked_at IS NOT NULL OR NEW.tenant_id <> OLD.tenant_id OR NEW.area <> OLD.area OR NEW.reason <> OLD.reason
     OR NEW.locked_by <> OLD.locked_by OR NEW.locked_at <> OLD.locked_at THEN
    RAISE EXCEPTION 'a policy setting lock only closes once';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_lock_row_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER policy_setting_locks_close_once BEFORE UPDATE ON policy_setting_locks FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_row_guard();
CREATE TRIGGER policy_setting_locks_no_delete BEFORE DELETE ON policy_setting_locks FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER policy_setting_locks_no_truncate BEFORE TRUNCATE ON policy_setting_locks FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- The last day of an area's closed periods in a company (owner only; used by the version trigger).
-- +goose StatementBegin
CREATE FUNCTION app.policy_closed_through_of(p_tenant uuid, p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE a.period_kind
           WHEN 'payroll_month' THEN
             (SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                FROM public.payroll_runs r
               WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed'))
         END
    FROM app.policy_setting_areas a
   WHERE a.key = p_area
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_closed_through_of(uuid, text) FROM PUBLIC, acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.policy_closed_through(p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.policy_closed_through_of(app.current_tenant_id(), p_area) WHERE app.current_tenant_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_closed_through(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.policy_closed_through(text) TO acube_app;
COMMENT ON FUNCTION app.policy_closed_through(text) IS 'The last day of an area''s closed periods in the bound company (IMP-152): for payroll-month areas, the last day of the latest regular payroll run approved or disbursed; otherwise null.';

-- +goose StatementBegin
CREATE FUNCTION app.policy_setting_version_on(p_area text, p_day date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT v.value
    FROM public.policy_setting_versions v
   WHERE v.tenant_id = app.current_tenant_id() AND v.area = p_area
     AND (v.effective_from IS NULL OR v.effective_from <= p_day)
   ORDER BY v.version DESC
   LIMIT 1
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_version_on(text, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.policy_setting_version_on(text, date) TO acube_app;
COMMENT ON FUNCTION app.policy_setting_version_on(text, date) IS 'The values of a policy settings area in force on a day in the bound company (IMP-152): the highest version dated on or before it, or the baseline.';

-- An area's values in a company (owner only): the store row's values, and each other table the
-- area covers as an array of its rows' values under the table's name (Codex, IMP-152: a shift,
-- leave type or salary component change is a policy change too). Null when the company has none.
-- +goose StatementBegin
CREATE FUNCTION app.policy_setting_snapshot(p_tenant uuid, p_area text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_store text;
  v_tables text[];
  v_drop text[] := ARRAY['tenant_id', 'updated_at', 'updated_by', 'version', 'created_at', 'created_by'];
  v_value jsonb;
  v_rows jsonb;
  v_any boolean;
  t text;
BEGIN
  SELECT a.store_table, a.lock_tables[2:] INTO v_store, v_tables FROM app.policy_setting_areas a WHERE a.key = p_area;
  EXECUTE format('SELECT pg_catalog.to_jsonb(s) - $2 FROM public.%I s WHERE s.tenant_id = $1', v_store) INTO v_value USING p_tenant, v_drop;
  v_any := v_value IS NOT NULL;
  v_value := coalesce(v_value, '{}'::jsonb);
  FOREACH t IN ARRAY coalesce(v_tables, '{}'::text[]) LOOP
    EXECUTE format('SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) - $2 ORDER BY c.id), ''[]''::jsonb) FROM public.%I c WHERE c.tenant_id = $1', t)
      INTO v_rows USING p_tenant, v_drop;
    v_any := v_any OR pg_catalog.jsonb_array_length(v_rows) > 0;
    v_value := v_value || pg_catalog.jsonb_build_object(t, v_rows);
  END LOOP;
  IF NOT v_any THEN
    RETURN NULL;
  END IF;
  RETURN v_value;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_snapshot(uuid, text) FROM PUBLIC, acube_app, acube_platform;

-- Records an area's values as a new version when they changed: a deferred constraint trigger on
-- every table the area covers, so one transaction (a company's defaults, a save of several rows)
-- is one version, of the values as committed.
-- +goose StatementBegin
CREATE FUNCTION app.record_policy_setting_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_area text := TG_ARGV[0];
  v_user uuid := app.current_user_id();
  v_tenant uuid;
  v_value jsonb;
  v_last_version integer;
  v_last_value jsonb;
  v_from date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
  ELSE
    v_tenant := NEW.tenant_id;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('policy_setting_versions:' || v_tenant::text || ':' || v_area, 0));
  v_value := app.policy_setting_snapshot(v_tenant, v_area);
  IF v_value IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT v.version, v.value INTO v_last_version, v_last_value
    FROM public.policy_setting_versions v
   WHERE v.tenant_id = v_tenant AND v.area = v_area
   ORDER BY v.version DESC LIMIT 1;
  IF v_last_version IS NOT NULL AND v_last_value = v_value THEN
    RETURN NULL;
  END IF;
  IF v_last_version IS NULL AND v_user IS NULL THEN
    v_from := NULL;
  ELSE
    v_from := greatest(app.company_today(v_tenant), app.policy_closed_through_of(v_tenant, v_area) + 1);
  END IF;
  INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
  VALUES (v_tenant, v_area, coalesce(v_last_version, 0) + 1, v_value, v_from,
          CASE WHEN v_user IS NULL THEN (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = v_area)
               ELSE 'Company setting' END,
          v_user);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.record_policy_setting_version() FROM PUBLIC, acube_app, acube_platform;

-- Refuses a bound user's write to a covered table while the area is locked (BEFORE, per row).
-- +goose StatementBegin
CREATE FUNCTION app.policy_setting_lock_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
  ELSE
    v_tenant := NEW.tenant_id;
  END IF;
  IF app.current_user_id() IS NOT NULL THEN
    -- Shared with other writes, exclusive with app.lock_policy_setting (Codex, IMP-152): a lock
    -- waits for the writes in flight, and a write that starts while it is taken waits and then
    -- sees it (each statement of this function reads afresh under READ COMMITTED).
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('policy_setting_lock:' || v_tenant::text || ':' || TG_ARGV[0], 0));
    IF EXISTS (SELECT 1 FROM public.policy_setting_locks l
                WHERE l.tenant_id = v_tenant AND l.area = TG_ARGV[0] AND l.unlocked_at IS NULL) THEN
      RAISE EXCEPTION 'the % settings are locked', TG_ARGV[0] USING ERRCODE = 'ACB11';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_lock_guard() FROM PUBLIC, acube_app, acube_platform;

-- Baselines of the existing rows, then the triggers on every store and covered table.
-- +goose StatementBegin
DO $$
DECLARE a record; t text;
BEGIN
  FOR a IN SELECT * FROM app.policy_setting_areas ORDER BY sort_order LOOP
    INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
    SELECT x.id, a.key, 1, x.value, NULL, a.default_source, NULL
      FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, a.key) AS value FROM public.tenants tn) x
     WHERE x.value IS NOT NULL;
    FOREACH t IN ARRAY a.lock_tables LOOP
      EXECUTE format('CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON public.%I '
                     'DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version(%L)', t, a.key);
      EXECUTE format('CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard(%L)',
                     t, a.key);
    END LOOP;
  END LOOP;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.lock_policy_setting(p_area text, p_reason text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_reason text := btrim(p_reason);
  v_id uuid;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.policy_setting_areas a WHERE a.key = p_area) THEN
    RAISE EXCEPTION 'unknown policy settings area' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'give a reason of 3 to 500 characters' USING ERRCODE = '22023';
  END IF;
  -- Exclusive with the lock guard's shared lock (Codex, IMP-152): wait for the writes in flight.
  PERFORM pg_advisory_xact_lock(hashtextextended('policy_setting_lock:' || v_tenant::text || ':' || p_area, 0));
  INSERT INTO public.policy_setting_locks (tenant_id, area, reason, locked_by)
  VALUES (v_tenant, p_area, v_reason, v_user)
  ON CONFLICT (tenant_id, area) WHERE unlocked_at IS NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN 'already_locked';
  END IF;
  PERFORM app.write_audit(v_tenant, 'user', v_user, 'policy_setting.locked', 'policy_setting', v_id,
                          pg_catalog.jsonb_build_object('area', p_area, 'reason', v_reason));
  RETURN 'locked';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.lock_policy_setting(text, text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.lock_policy_setting(text, text) TO acube_app;
COMMENT ON FUNCTION app.lock_policy_setting(text, text) IS 'Locks a policy settings area of the bound company with a reason (IMP-152): locked or already_locked; audited policy_setting.locked. All-branch organization.settings.manage.';

-- +goose StatementBegin
CREATE FUNCTION app.unlock_policy_setting(p_area text, p_reason text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_reason text := btrim(p_reason);
  v_id uuid;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.policy_setting_areas a WHERE a.key = p_area) THEN
    RAISE EXCEPTION 'unknown policy settings area' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'give a reason of 3 to 500 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE public.policy_setting_locks l
     SET unlocked_by = v_user, unlocked_at = now(), unlock_reason = v_reason
   WHERE l.tenant_id = v_tenant AND l.area = p_area AND l.unlocked_at IS NULL
  RETURNING l.id INTO v_id;
  IF v_id IS NULL THEN
    RETURN 'not_locked';
  END IF;
  PERFORM app.write_audit(v_tenant, 'user', v_user, 'policy_setting.unlocked', 'policy_setting', v_id,
                          pg_catalog.jsonb_build_object('area', p_area, 'reason', v_reason));
  RETURN 'unlocked';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.unlock_policy_setting(text, text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.unlock_policy_setting(text, text) TO acube_app;
COMMENT ON FUNCTION app.unlock_policy_setting(text, text) IS 'Unlocks a policy settings area of the bound company with a reason (IMP-152): unlocked or not_locked; audited policy_setting.unlocked. All-branch organization.settings.manage.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00071 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
DO $$
DECLARE a record; t text;
BEGIN
  FOR a IN SELECT * FROM app.policy_setting_areas LOOP
    FOREACH t IN ARRAY a.lock_tables LOOP
      EXECUTE format('DROP TRIGGER zz_policy_setting_version ON public.%I', t);
      EXECUTE format('DROP TRIGGER a_policy_setting_lock ON public.%I', t);
    END LOOP;
  END LOOP;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.unlock_policy_setting(text, text);
DROP FUNCTION app.lock_policy_setting(text, text);
DROP FUNCTION app.policy_setting_lock_guard();
DROP FUNCTION app.record_policy_setting_version();
DROP FUNCTION app.policy_setting_snapshot(uuid, text);
DROP FUNCTION app.policy_setting_version_on(text, date);
DROP FUNCTION app.policy_closed_through(text);
DROP FUNCTION app.policy_closed_through_of(uuid, text);
DROP TABLE policy_setting_locks;
DROP FUNCTION app.policy_setting_lock_row_guard();
DROP TABLE policy_setting_versions;
DROP TABLE app.policy_setting_areas;
DELETE FROM audit_events WHERE action IN ('policy_setting.locked', 'policy_setting.unlocked');
DELETE FROM app.database_audit_actions WHERE action IN ('policy_setting.locked', 'policy_setting.unlocked');
