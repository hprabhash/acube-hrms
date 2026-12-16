-- +goose Up
-- IMP-146 (ATT-004, ATT-003 marks; BR-ATT-001 provisional defaults, decisions L196): shifts,
-- their assignment, the state rules that bound them, the company's attendance settings, and
-- women's night-shift consent and safeguards.
--
-- 1. app.attendance_state_rules: the platform's versioned, read-only state settings (daily cap,
--    the women's night window), each with its source (research 2026-12-15 items 3 and 17). The
--    '*' row is the company value for a branch whose state is not set.
-- 2. shifts: a company's fixed or flexi shifts; inactive, never deleted. Each new company gets
--    "General" 09:00-18:00 with a 60-minute break, Monday to Friday (provisional default).
-- 3. branches.state_code selects the state settings; branches.default_shift_id is the branch's
--    shift. employee_shift_assignments: an employee's shift from a date, without overlap.
-- 4. attendance_settings: the grace minutes and the night safeguards checklist (who and when).
--    night_consents: an employee's written consent to night work, revocable.
-- 5. The assignment guard refuses a shift that crosses a woman's state night window unless
--    the safeguards are confirmed and her consent is in force (SQLSTATE ACB10). Gender is read
--    by the definer guard only; the answer never carries it.
-- Writes need attendance.manage: all-branch for shifts, settings, safeguards and a branch's
-- shift; covering the employee for assignments and consent.

INSERT INTO app.application_audit_actions (action) VALUES
  ('shift.created'), ('shift.updated'), ('shift.assigned'), ('branch.default_shift_set'),
  ('attendance.settings_updated'), ('attendance.night_safeguards_confirmed'),
  ('attendance.night_consent_recorded'), ('attendance.night_consent_revoked');

CREATE TABLE app.attendance_state_rules (
  state_code        text PRIMARY KEY CHECK (state_code = '*' OR state_code ~ '^[A-Z]{2}-[A-Z0-9]{1,3}$'),
  name              text NOT NULL,
  daily_cap_minutes integer NOT NULL CHECK (daily_cap_minutes BETWEEN 60 AND 1440),
  night_start       time NOT NULL,
  night_end         time NOT NULL,
  version           integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  source            text NOT NULL
);
COMMENT ON TABLE app.attendance_state_rules IS 'Provisional state settings for shifts (IMP-146, BR-ATT-001): the daily cap and the women''s night window, with their source. Changed by the owner through a new version (a migration), never by a company.';
INSERT INTO app.attendance_state_rules (state_code, name, daily_cap_minutes, night_start, night_end, source) VALUES
  ('IN-TN', 'Tamil Nadu', 480, '20:00', '06:00', 'Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17, TN Shops and Establishments Act'),
  ('IN-KA', 'Karnataka', 540, '19:00', '06:00', 'Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17, KA Shops and Establishments Act, OSH Code s.43'),
  ('IN-MH', 'Maharashtra', 600, '21:30', '07:00', 'Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17, MH Shops and Establishments Act (Ord. VIII/2025)'),
  ('IN-TG', 'Telangana', 600, '20:30', '06:00', 'Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17, TG Shops and Establishments Act, G.O.282'),
  ('*', 'State not set', 480, '19:00', '07:00', 'Provisional default (BR-ATT-001): the strictest daily cap of the four states (research item 3) and the company night window (item 17)');
REVOKE ALL ON app.attendance_state_rules FROM PUBLIC;
GRANT SELECT ON app.attendance_state_rules TO acube_app;

-- Rule 2: shifts.
CREATE TABLE shifts (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  name          text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 60),
  kind          text NOT NULL CHECK (kind IN ('fixed', 'flexi')),
  start_time    time NOT NULL,
  end_time      time NOT NULL CHECK (end_time <> start_time),
  break_minutes integer NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 240),
  weekdays      smallint[] NOT NULL CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  core_start    time,
  core_end      time,
  net_minutes   integer CHECK (net_minutes BETWEEN 30 AND 1440),
  active        boolean NOT NULL DEFAULT true,
  source        text CHECK (source IS NULL OR length(source) BETWEEN 1 AND 200),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((kind = 'flexi') = (core_start IS NOT NULL AND core_end IS NOT NULL AND net_minutes IS NOT NULL)),
  CHECK (kind = 'fixed' OR core_start <> core_end)
);
CREATE UNIQUE INDEX shifts_name_key ON shifts (tenant_id, lower(name));
COMMENT ON TABLE shifts IS 'A company''s shifts (IMP-146, ATT-004): fixed (start to end less the break) or flexi (core hours and net hours); an end before the start crosses midnight. Inactive, never deleted.';
COMMENT ON COLUMN shifts.weekdays IS 'ISO weekdays the shift works (1 Monday to 7 Sunday).';
COMMENT ON COLUMN shifts.source IS 'Where a provided shift comes from, such as "Provisional default (BR-ATT-001)"; null for a company''s own.';
CREATE TRIGGER shifts_updated_at BEFORE UPDATE ON shifts FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER shifts_no_delete BEFORE DELETE ON shifts FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER shifts_no_truncate BEFORE TRUNCATE ON shifts FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('shifts');
REVOKE ALL ON shifts FROM acube_app;
GRANT SELECT ON shifts TO acube_app;
GRANT INSERT (id, tenant_id, name, kind, start_time, end_time, break_minutes, weekdays, core_start, core_end, net_minutes),
      UPDATE (name, kind, start_time, end_time, break_minutes, weekdays, core_start, core_end, net_minutes, active) ON shifts TO acube_app;
CREATE POLICY write_permission_insert ON shifts AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage')));
CREATE POLICY write_permission_update ON shifts AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_all_scope('attendance.manage')))
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage')));
INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays, source)
SELECT id, 'General', 'fixed', '09:00', '18:00', 60, '{1,2,3,4,5}', 'Provisional default (BR-ATT-001)' FROM tenants;

-- Rule 4: settings.
CREATE TABLE attendance_settings (
  tenant_id               uuid PRIMARY KEY REFERENCES tenants (id),
  grace_minutes           integer NOT NULL DEFAULT 15 CHECK (grace_minutes BETWEEN 0 AND 120),
  safeguards              text[] NOT NULL DEFAULT '{}'
                          CHECK (safeguards <@ ARRAY['transport', 'gps', 'verified_drivers', 'guards', 'cctv', 'lighting', 'emergency_numbers', 'icc']),
  safeguards_confirmed_at timestamptz,
  safeguards_confirmed_by uuid,
  updated_at              timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, safeguards_confirmed_by) REFERENCES users (tenant_id, id),
  CHECK ((safeguards_confirmed_at IS NULL) = (safeguards_confirmed_by IS NULL))
);
COMMENT ON TABLE attendance_settings IS 'Per company (IMP-146): the late grace minutes (provisional default 15, BR-ATT-001) and the women''s night-shift safeguards in place (research 2026-12-15 item 18), with who confirmed them and when.';
INSERT INTO attendance_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER attendance_settings_updated_at BEFORE UPDATE ON attendance_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER attendance_settings_no_delete BEFORE DELETE ON attendance_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('attendance_settings');
REVOKE ALL ON attendance_settings FROM acube_app;
GRANT SELECT ON attendance_settings TO acube_app;
GRANT UPDATE (grace_minutes, safeguards, safeguards_confirmed_at, safeguards_confirmed_by) ON attendance_settings TO acube_app;
CREATE POLICY write_permission_update ON attendance_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_all_scope('attendance.manage')))
  WITH CHECK ((SELECT app.bound_user_all_scope('attendance.manage'))
              AND (safeguards_confirmed_by IS NULL OR safeguards_confirmed_by = app.current_user_id()));

-- +goose StatementBegin
CREATE FUNCTION app.add_attendance_defaults() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays, source)
  VALUES (NEW.id, 'General', 'fixed', '09:00', '18:00', 60, '{1,2,3,4,5}', 'Provisional default (BR-ATT-001)');
  INSERT INTO public.attendance_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_attendance_defaults() FROM PUBLIC;
CREATE TRIGGER tenants_attendance_defaults AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_attendance_defaults();

-- Rule 4: consent.
CREATE TABLE night_consents (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  given_on            date NOT NULL,
  revoked_on          date CHECK (revoked_on IS NULL OR revoked_on >= given_on),
  recorded_by_user_id uuid,
  revoked_by_user_id  uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, recorded_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, revoked_by_user_id) REFERENCES users (tenant_id, id)
);
CREATE UNIQUE INDEX night_consents_open ON night_consents (tenant_id, employee_id) WHERE revoked_on IS NULL;
COMMENT ON TABLE night_consents IS 'An employee''s written consent to night work (IMP-146, research item 18): the date given and the date revoked, recorded by HR (who is stamped), never deleted. One open consent per employee.';
CREATE TRIGGER night_consents_no_delete BEFORE DELETE ON night_consents FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER night_consents_no_truncate BEFORE TRUNCATE ON night_consents FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('night_consents');
REVOKE ALL ON night_consents FROM acube_app;
GRANT SELECT ON night_consents TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, given_on), UPDATE (revoked_on) ON night_consents TO acube_app;
CREATE POLICY write_permission_insert ON night_consents AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_covers_employee('attendance.manage', employee_id)));
CREATE POLICY write_permission_update ON night_consents AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_covers_employee('attendance.manage', employee_id)))
  WITH CHECK ((SELECT app.bound_user_covers_employee('attendance.manage', employee_id)));
-- +goose StatementBegin
CREATE FUNCTION app.night_consent_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.recorded_by_user_id := app.current_user_id();
    NEW.revoked_on := NULL;
    NEW.revoked_by_user_id := NULL;
    RETURN NEW;
  END IF;
  IF OLD.revoked_on IS NOT NULL THEN
    RAISE EXCEPTION 'a revoked consent stays revoked' USING ERRCODE = '42501';
  END IF;
  NEW.revoked_by_user_id := CASE WHEN NEW.revoked_on IS NULL THEN NULL ELSE app.current_user_id() END;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.night_consent_stamp() FROM PUBLIC;
CREATE TRIGGER night_consents_stamp BEFORE INSERT OR UPDATE ON night_consents FOR EACH ROW EXECUTE FUNCTION app.night_consent_stamp();

-- Rule 3: branch state and shift; assignments.
ALTER TABLE branches ADD COLUMN state_code text GENERATED ALWAYS AS (
    CASE lower(btrim(state)) WHEN 'tamil nadu' THEN 'IN-TN' WHEN 'karnataka' THEN 'IN-KA'
                             WHEN 'maharashtra' THEN 'IN-MH' WHEN 'telangana' THEN 'IN-TG' END) STORED,
  ADD COLUMN default_shift_id uuid,
  ADD CONSTRAINT branches_default_shift_fkey FOREIGN KEY (tenant_id, default_shift_id) REFERENCES shifts (tenant_id, id);
COMMENT ON COLUMN branches.state_code IS 'The ISO 3166-2 code of the branch''s state (IMP-146), derived from its state for the four states with settings (IN-TN, IN-KA, IN-MH, IN-TG); null uses the company values ("State not set").';
COMMENT ON COLUMN branches.default_shift_id IS 'The shift of the branch''s people who have no assignment of their own (IMP-146); set through app.app_set_branch_shift.';
CREATE TABLE employee_shift_assignments (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  employee_id        uuid NOT NULL,
  shift_id           uuid NOT NULL,
  effective_from     date NOT NULL,
  effective_to       date CHECK (effective_to IS NULL OR effective_to > effective_from),
  created_by_user_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users (tenant_id, id),
  EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(effective_from, effective_to, '[)') WITH &&)
);
COMMENT ON TABLE employee_shift_assignments IS 'An employee''s shift from a date (IMP-146), the end exclusive; periods never overlap. Without one, the branch''s default shift applies.';
CREATE TRIGGER employee_shift_assignments_no_delete BEFORE DELETE ON employee_shift_assignments FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER employee_shift_assignments_no_truncate BEFORE TRUNCATE ON employee_shift_assignments FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('employee_shift_assignments');
REVOKE ALL ON employee_shift_assignments FROM acube_app;
GRANT SELECT ON employee_shift_assignments TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, shift_id, effective_from, effective_to), UPDATE (effective_to) ON employee_shift_assignments TO acube_app;
CREATE POLICY write_permission_insert ON employee_shift_assignments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_covers_employee('attendance.manage', employee_id)));
CREATE POLICY write_permission_update ON employee_shift_assignments AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_covers_employee('attendance.manage', employee_id)))
  WITH CHECK ((SELECT app.bound_user_covers_employee('attendance.manage', employee_id)));

-- Rule 5: whether a shift overlaps a daily window (each may cross midnight), on a 48-hour clock.
-- +goose StatementBegin
CREATE FUNCTION app.shift_crosses_window(p_start time, p_end time, p_from time, p_to time) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT bool_or(s.a < w.b + o.k AND w.a + o.k < s.b)
    FROM (SELECT extract(epoch FROM p_start) / 60 AS a,
                 extract(epoch FROM p_end) / 60 + CASE WHEN p_end <= p_start THEN 1440 ELSE 0 END AS b) s,
         (SELECT extract(epoch FROM p_from) / 60 AS a,
                 extract(epoch FROM p_to) / 60 + CASE WHEN p_to <= p_from THEN 1440 ELSE 0 END AS b) w,
         (VALUES (-1440), (0), (1440)) o (k)
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.shift_crosses_window(time, time, time, time) IS 'Whether a shift overlaps a daily window, either crossing midnight (IMP-146).';
REVOKE EXECUTE ON FUNCTION app.shift_crosses_window(time, time, time, time) FROM PUBLIC;

-- The state settings of an employee's branch on a date: the '*' row when the state has none.
-- +goose StatementBegin
CREATE FUNCTION app.employee_state_rules(p_tenant uuid, p_employee uuid, p_on date)
RETURNS TABLE (state_code text, daily_cap_minutes integer, night_start time, night_end time, source text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.state_code, r.daily_cap_minutes, r.night_start, r.night_end, r.source
    FROM app.attendance_state_rules r
   WHERE r.state_code = coalesce((SELECT x.state_code FROM app.attendance_state_rules x
                                   WHERE x.state_code = (SELECT br.state_code FROM public.employee_positions p
                                                           JOIN public.branches br ON br.tenant_id = p.tenant_id AND br.id = p.branch_id
                                                          WHERE p.tenant_id = p_tenant AND p.employee_id = p_employee
                                                            AND p.effective_from <= p_on AND (p.effective_to IS NULL OR p.effective_to > p_on)
                                                          ORDER BY p.effective_from DESC LIMIT 1)), '*')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_state_rules(uuid, uuid, date) FROM PUBLIC;

-- The assignment guard: only the end changes later; stamps; an inactive shift is not assigned;
-- and a shift crossing a woman's state night window needs the safeguards and her consent (ACB10).
-- Definer, to read gender, consent and settings; the error names what is missing, never gender.
-- +goose StatementBegin
CREATE FUNCTION app.shift_assignment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_gender text; v_shift record; v_rule record; v_safe boolean; v_consent boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.employee_id, NEW.shift_id, NEW.effective_from, NEW.created_by_user_id, NEW.created_at)
       IS DISTINCT FROM (OLD.employee_id, OLD.shift_id, OLD.effective_from, OLD.created_by_user_id, OLD.created_at) THEN
      RAISE EXCEPTION 'only the end of an assignment changes' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF app.current_user_id() IS NOT NULL THEN
    NEW.created_by_user_id := app.current_user_id();
    NEW.created_at := now();
  END IF;
  SELECT s.start_time, s.end_time, s.active INTO v_shift FROM public.shifts s WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.shift_id;
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key refuses it
  END IF;
  IF NOT v_shift.active THEN
    RAISE EXCEPTION 'an inactive shift is not assigned' USING ERRCODE = '23514';
  END IF;
  SELECT e.gender INTO v_gender FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id;
  IF v_gender IS DISTINCT FROM 'female' THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_rule FROM app.employee_state_rules(NEW.tenant_id, NEW.employee_id, NEW.effective_from);
  IF NOT app.shift_crosses_window(v_shift.start_time, v_shift.end_time, v_rule.night_start, v_rule.night_end) THEN
    RETURN NEW;
  END IF;
  SELECT s.safeguards_confirmed_at IS NOT NULL
         AND s.safeguards @> ARRAY['transport', 'gps', 'verified_drivers', 'guards', 'cctv', 'lighting', 'emergency_numbers', 'icc']
    INTO v_safe FROM public.attendance_settings s WHERE s.tenant_id = NEW.tenant_id;
  SELECT EXISTS (SELECT 1 FROM public.night_consents c WHERE c.tenant_id = NEW.tenant_id AND c.employee_id = NEW.employee_id
                    AND c.revoked_on IS NULL AND c.given_on <= NEW.effective_from) INTO v_consent;
  IF NOT coalesce(v_safe, false) OR NOT v_consent THEN
    RAISE EXCEPTION 'night shift safeguards or consent missing' USING ERRCODE = 'ACB10',
      DETAIL = concat_ws(',', CASE WHEN NOT coalesce(v_safe, false) THEN 'safeguards' END, CASE WHEN NOT v_consent THEN 'consent' END);
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.shift_assignment_guard() FROM PUBLIC;
CREATE TRIGGER employee_shift_assignments_guard BEFORE INSERT OR UPDATE ON employee_shift_assignments
  FOR EACH ROW EXECUTE FUNCTION app.shift_assignment_guard();

-- A branch's shift: all-branch attendance managers only; an inactive shift is not set anew.
-- +goose StatementBegin
CREATE FUNCTION app.branch_shift_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_active boolean;
BEGIN
  IF NEW.default_shift_id IS NOT DISTINCT FROM OLD.default_shift_id THEN
    RETURN NEW;
  END IF;
  IF app.current_user_id() IS NOT NULL AND NOT app.bound_user_all_scope('attendance.manage') THEN
    RAISE EXCEPTION 'only an all-branch attendance manager sets a branch''s shift' USING ERRCODE = '42501';
  END IF;
  IF NEW.default_shift_id IS NOT NULL THEN
    SELECT s.active INTO v_active FROM public.shifts s WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.default_shift_id;
    IF v_active IS FALSE THEN
      RAISE EXCEPTION 'an inactive shift is not set anew' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.branch_shift_guard() FROM PUBLIC;
CREATE TRIGGER branches_shift_guard BEFORE UPDATE ON branches FOR EACH ROW EXECUTE FUNCTION app.branch_shift_guard();

-- A branch's shift, for an all-branch attendance manager (the branch's other columns stay with
-- organization.structure.manage). Definer: the branches write policy needs the structure code.
-- +goose StatementBegin
CREATE FUNCTION app.app_set_branch_shift(p_branch uuid, p_shift uuid) RETURNS SETOF public.branches
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id();
BEGIN
  IF t IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('attendance.manage') THEN
    RAISE EXCEPTION 'setting a branch''s shift needs attendance.manage for all branches' USING ERRCODE = 'ACB04';
  END IF;
  IF p_shift IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.shifts s WHERE s.tenant_id = t AND s.id = p_shift) THEN
    RAISE EXCEPTION 'no such shift' USING ERRCODE = '23503';
  END IF;
  RETURN QUERY UPDATE public.branches b SET default_shift_id = p_shift WHERE b.tenant_id = t AND b.id = p_branch RETURNING b.*;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_set_branch_shift(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_branch_shift(uuid, uuid) TO acube_app;

-- Each day's shift for an employee the caller may read (themselves, their manager, or a holder
-- of attendance.view or attendance.manage covering them): the assignment, else the branch's
-- default, with the state settings of the branch on that day. Definer, so an employee reads
-- their own shift without reading positions or branches.
-- +goose StatementBegin
CREATE FUNCTION app.employee_shift_days(p_employee uuid, p_from date, p_to date)
RETURNS TABLE (work_date date, shift_id uuid, name text, kind text, start_time time, end_time time, break_minutes integer,
               weekdays smallint[], core_start time, core_end time, net_minutes integer, from_assignment boolean,
               state_code text, daily_cap_minutes integer, cap_source text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT d.d, s.id, s.name, s.kind, s.start_time, s.end_time, s.break_minutes, s.weekdays, s.core_start, s.core_end,
         s.net_minutes, a.shift_id IS NOT NULL, r.state_code, r.daily_cap_minutes, r.source
    FROM (SELECT g::date AS d FROM generate_series(p_from, p_to, interval '1 day') g) d
    LEFT JOIN LATERAL (SELECT x.shift_id FROM public.employee_shift_assignments x
                        WHERE x.tenant_id = app.current_tenant_id() AND x.employee_id = p_employee AND x.effective_from <= d.d
                          AND (x.effective_to IS NULL OR x.effective_to > d.d) LIMIT 1) a ON true
    LEFT JOIN LATERAL (SELECT b.default_shift_id FROM public.employee_positions p
                         JOIN public.branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id
                        WHERE p.tenant_id = app.current_tenant_id() AND p.employee_id = p_employee AND p.effective_from <= d.d
                          AND (p.effective_to IS NULL OR p.effective_to > d.d)
                        ORDER BY p.effective_from DESC LIMIT 1) br ON true
    LEFT JOIN public.shifts s ON s.tenant_id = app.current_tenant_id() AND s.id = coalesce(a.shift_id, br.default_shift_id)
    LEFT JOIN LATERAL app.employee_state_rules(app.current_tenant_id(), p_employee, d.d) r ON true
   WHERE p_to - p_from BETWEEN 0 AND 62
     AND app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee)
          OR app.bound_user_covers_employee('attendance.manage', p_employee))
   ORDER BY d.d
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_shift_days(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.employee_shift_days(uuid, date, date) TO acube_app;
COMMENT ON FUNCTION app.employee_shift_days(uuid, date, date) IS 'Each day''s shift of an employee the caller may read (IMP-146): the assignment, else the branch default, with the state''s daily cap; at most 63 days.';

-- The night window and the state of an employee today, for the assignment form: no gender.
-- +goose StatementBegin
CREATE FUNCTION app.employee_night_rule(p_employee uuid, p_on date)
RETURNS TABLE (state_code text, night_start time, night_end time, source text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.state_code, r.night_start, r.night_end, r.source FROM app.employee_state_rules(app.current_tenant_id(), p_employee, p_on) r
   WHERE app.current_user_id() IS NOT NULL
     AND (app.bound_user_covers_employee('attendance.view', p_employee) OR app.bound_user_covers_employee('attendance.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_night_rule(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.employee_night_rule(uuid, date) TO acube_app;

-- 6. A punch's work date is its attendance day (spec item 5; research item 23): the company
--    date, or the day before when the previous day's shift crosses midnight and the punch falls
--    before that shift's cutoff, the middle of the gap between its end and its next start. So a
--    night shift's punches after midnight stay on its start date, and check-in and check-out
--    alternate across midnight. Definer, to resolve the shift past the readers' policies:
--    attendance_day_of (owner only, for the stamp) and attendance_day (the bound company, for the
--    employee or those who may read their attendance).
-- +goose StatementBegin
CREATE FUNCTION app.attendance_day_of(p_tenant uuid, p_employee uuid, p_at timestamptz) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH l AS (SELECT (p_at AT TIME ZONE t.timezone) AS ts FROM public.tenants t WHERE t.id = p_tenant),
  prev AS (SELECT s.start_time, s.end_time FROM l
             LEFT JOIN LATERAL (SELECT x.shift_id FROM public.employee_shift_assignments x
                                 WHERE x.tenant_id = p_tenant AND x.employee_id = p_employee AND x.effective_from <= l.ts::date - 1
                                   AND (x.effective_to IS NULL OR x.effective_to > l.ts::date - 1) LIMIT 1) a ON true
             LEFT JOIN LATERAL (SELECT b.default_shift_id FROM public.employee_positions ep
                                  JOIN public.branches b ON b.tenant_id = ep.tenant_id AND b.id = ep.branch_id
                                 WHERE ep.tenant_id = p_tenant AND ep.employee_id = p_employee AND ep.effective_from <= l.ts::date - 1
                                   AND (ep.effective_to IS NULL OR ep.effective_to > l.ts::date - 1)
                                 ORDER BY ep.effective_from DESC LIMIT 1) br ON true
             JOIN public.shifts s ON s.tenant_id = p_tenant AND s.id = coalesce(a.shift_id, br.default_shift_id))
  SELECT CASE WHEN EXISTS (SELECT 1 FROM prev WHERE prev.end_time <= prev.start_time
                             AND extract(epoch FROM l.ts::time) / 60 <
                                 extract(epoch FROM prev.end_time) / 60
                                 + (1440 - (extract(epoch FROM prev.end_time - prev.start_time) / 60 + 1440)::numeric % 1440) / 2)
              THEN l.ts::date - 1 ELSE l.ts::date END
    FROM l
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_day_of(uuid, uuid, timestamptz) FROM PUBLIC;
COMMENT ON FUNCTION app.attendance_day_of(uuid, uuid, timestamptz) IS 'The attendance day of an instant for an employee of a company (IMP-146), for the punch stamp; owner only.';

-- For the app: the bound company only, for the employee or those who may read their attendance
-- (Codex IMP-146 High: never a company named by the caller, never unbound).
-- +goose StatementBegin
CREATE FUNCTION app.attendance_day(p_employee uuid, p_at timestamptz) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.attendance_day_of(app.current_tenant_id(), p_employee, p_at)
   WHERE app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = app.current_tenant_id() AND e.id = p_employee)
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee) OR app.bound_user_covers_employee('attendance.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_day(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attendance_day(uuid, timestamptz) TO acube_app;
COMMENT ON FUNCTION app.attendance_day(uuid, timestamptz) IS 'The attendance day of an instant for an employee the caller may read (IMP-146): a night shift''s hours after midnight belong to its start date.';

-- The punch stamp now uses the attendance day; definer, as the app cannot read every shift.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.stamp_attendance_punch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  last text;
BEGIN
  NEW.work_date := app.attendance_day_of(NEW.tenant_id, NEW.employee_id, NEW.punched_at);
  SELECT p.direction INTO last FROM public.attendance_punches p
   WHERE p.tenant_id = NEW.tenant_id AND p.employee_id = NEW.employee_id AND p.work_date = NEW.work_date
   ORDER BY p.punched_at DESC, p.id DESC LIMIT 1;
  IF NEW.direction = coalesce(last, 'out') THEN
    RAISE EXCEPTION 'punch % repeats the last punch of the day', NEW.direction USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00068 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.stamp_attendance_punch() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  last text;
BEGIN
  SELECT (NEW.punched_at AT TIME ZONE t.timezone)::date INTO NEW.work_date FROM public.tenants t WHERE t.id = NEW.tenant_id;
  SELECT p.direction INTO last FROM public.attendance_punches p
   WHERE p.tenant_id = NEW.tenant_id AND p.employee_id = NEW.employee_id AND p.work_date = NEW.work_date
   ORDER BY p.punched_at DESC, p.id DESC LIMIT 1;
  IF NEW.direction = coalesce(last, 'out') THEN
    RAISE EXCEPTION 'punch % repeats the last punch of the day', NEW.direction USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.attendance_day(uuid, timestamptz);
DROP FUNCTION app.attendance_day_of(uuid, uuid, timestamptz);
DROP FUNCTION app.employee_night_rule(uuid, date);
DROP FUNCTION app.employee_shift_days(uuid, date, date);
DROP FUNCTION app.app_set_branch_shift(uuid, uuid);
DROP TRIGGER branches_shift_guard ON branches;
DROP FUNCTION app.branch_shift_guard();
DROP TABLE employee_shift_assignments;
DROP FUNCTION app.shift_assignment_guard();
DROP FUNCTION app.employee_state_rules(uuid, uuid, date);
DROP FUNCTION app.shift_crosses_window(time, time, time, time);
ALTER TABLE branches DROP COLUMN default_shift_id, DROP COLUMN state_code;
DROP TABLE night_consents;
DROP FUNCTION app.night_consent_stamp();
DROP TRIGGER tenants_attendance_defaults ON tenants;
DROP FUNCTION app.add_attendance_defaults();
DROP TABLE attendance_settings;
DROP TABLE shifts;
DROP TABLE app.attendance_state_rules;
DELETE FROM app.application_audit_actions WHERE action IN ('shift.created', 'shift.updated', 'shift.assigned', 'branch.default_shift_set',
  'attendance.settings_updated', 'attendance.night_safeguards_confirmed', 'attendance.night_consent_recorded', 'attendance.night_consent_revoked');
