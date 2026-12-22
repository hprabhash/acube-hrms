-- +goose Up
-- Z-32h (owner decision D-22b (6)): weekly rotating rosters per employee. A roster is one to four
-- weekly patterns, Monday to Sunday, each day a shift or a rest day, repeating from its first
-- Monday; week n of the roster is used in the n-th week, round and round. While in force it decides
-- each day's shift, before the employee's shift assignment and the branch default; a rest day has no
-- shift (no late marks, no flags). A new roster ends the one in force the day before it starts.
-- Starting with less than 21 days' notice is allowed with a warning (the API's), never blocked.
CREATE TABLE employee_rosters (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  employee_id        uuid NOT NULL,
  starts_on          date NOT NULL CHECK (extract(isodow FROM starts_on) = 1),
  ends_on            date CHECK (ends_on IS NULL OR ends_on >= starts_on),
  weeks              jsonb NOT NULL CHECK (jsonb_typeof(weeks) = 'array' AND jsonb_array_length(weeks) BETWEEN 1 AND 4),
  created_by_user_id uuid,
  ended_by_user_id   uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, ended_by_user_id) REFERENCES users (tenant_id, id),
  EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(starts_on, ends_on, '[]') WITH &&)
);
CREATE INDEX employee_rosters_employee_idx ON employee_rosters (tenant_id, employee_id, starts_on);
COMMENT ON TABLE employee_rosters IS 'Z-32h (D-22b (6)): an employee''s weekly rotating roster: weeks is an array of 1 to 4 weeks, each 7 shift ids (Monday first) or null for a rest day, repeating from starts_on (a Monday) to ends_on. Never deleted; ended instead. No two overlap.';
COMMENT ON COLUMN employee_rosters.weeks IS 'An array of 1 to 4 arrays of 7: a shift id (text) or null (rest day), Monday to Sunday.';
CREATE TRIGGER employee_rosters_no_delete BEFORE DELETE ON employee_rosters FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER employee_rosters_no_truncate BEFORE TRUNCATE ON employee_rosters FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('employee_rosters');
REVOKE ALL ON employee_rosters FROM acube_app, acube_platform;
GRANT SELECT ON employee_rosters TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, starts_on, weeks), UPDATE (ends_on) ON employee_rosters TO acube_app;
CREATE POLICY employee_rosters_select ON employee_rosters AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.bound_user_covers_employee('attendance.view', employee_id) OR app.bound_user_covers_employee('attendance.manage', employee_id));
CREATE POLICY employee_rosters_insert ON employee_rosters AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('attendance.manage', employee_id));
CREATE POLICY employee_rosters_update ON employee_rosters AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('attendance.manage', employee_id))
  WITH CHECK (app.bound_user_covers_employee('attendance.manage', employee_id));
-- The roster guard: stamps; each week is 7 days of a shift id or null; every shift is the
-- company's and active; and a shift crossing a woman's state night window needs the safeguards and
-- her consent by the start (ACB10), as an assignment does (00068). Definer, to read gender, consent
-- and settings; the error names what is missing, never gender. Only the end changes later, and
-- only earlier.
-- +goose StatementBegin
CREATE FUNCTION app.employee_roster_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  w jsonb; v_id uuid; v_shift record; v_gender text; v_rule record; v_safe boolean; v_consent boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.employee_id, NEW.starts_on, NEW.weeks, NEW.created_by_user_id, NEW.created_at)
       IS DISTINCT FROM (OLD.employee_id, OLD.starts_on, OLD.weeks, OLD.created_by_user_id, OLD.created_at) THEN
      RAISE EXCEPTION 'only the end of a roster changes' USING ERRCODE = '42501';
    END IF;
    IF OLD.ends_on IS NOT NULL AND (NEW.ends_on IS NULL OR NEW.ends_on > OLD.ends_on) THEN
      RAISE EXCEPTION 'an ended roster is not extended' USING ERRCODE = '23514';
    END IF;
    NEW.ended_by_user_id := app.current_user_id();
    RETURN NEW;
  END IF;
  NEW.created_by_user_id := app.current_user_id();
  NEW.created_at := now();
  NEW.ends_on := NULL; NEW.ended_by_user_id := NULL;
  FOR w IN SELECT * FROM jsonb_array_elements(NEW.weeks) LOOP
    IF jsonb_typeof(w) <> 'array' OR jsonb_array_length(w) <> 7
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(w) x WHERE jsonb_typeof(x) NOT IN ('string', 'null')) THEN
      RAISE EXCEPTION 'a roster week is 7 days, each a shift id or null' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  SELECT e.gender INTO v_gender FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id;
  SELECT * INTO v_rule FROM app.employee_state_rules(NEW.tenant_id, NEW.employee_id, NEW.starts_on);
  FOR v_id IN SELECT DISTINCT (x #>> '{}')::uuid FROM jsonb_array_elements(NEW.weeks) w2, jsonb_array_elements(w2) x WHERE jsonb_typeof(x) = 'string' LOOP
    SELECT s.start_time, s.end_time, s.active INTO v_shift FROM public.shifts s WHERE s.tenant_id = NEW.tenant_id AND s.id = v_id;
    IF NOT FOUND OR NOT v_shift.active THEN
      RAISE EXCEPTION 'a roster names only the company''s active shifts' USING ERRCODE = '23514';
    END IF;
    IF v_gender = 'female' AND app.shift_crosses_window(v_shift.start_time, v_shift.end_time, v_rule.night_start, v_rule.night_end) THEN
      SELECT s.safeguards_confirmed_at IS NOT NULL
             AND s.safeguards @> ARRAY['transport', 'gps', 'verified_drivers', 'guards', 'cctv', 'lighting', 'emergency_numbers', 'icc']
        INTO v_safe FROM public.attendance_settings s WHERE s.tenant_id = NEW.tenant_id;
      SELECT EXISTS (SELECT 1 FROM public.night_consents c WHERE c.tenant_id = NEW.tenant_id AND c.employee_id = NEW.employee_id
                        AND c.revoked_on IS NULL AND c.given_on <= NEW.starts_on) INTO v_consent;
      IF NOT coalesce(v_safe, false) OR NOT v_consent THEN
        RAISE EXCEPTION 'night shift safeguards or consent missing' USING ERRCODE = 'ACB10',
          DETAIL = concat_ws(',', CASE WHEN NOT coalesce(v_safe, false) THEN 'safeguards' END, CASE WHEN NOT v_consent THEN 'consent' END);
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_roster_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employee_rosters_guard BEFORE INSERT OR UPDATE ON employee_rosters FOR EACH ROW EXECUTE FUNCTION app.employee_roster_guard();

-- Each day's shift: the roster in force first (a rest day has none), then the assignment, then the
-- branch default. A rostered day works on its own weekday, whatever the shift's usual days.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.employee_shift_days(p_employee uuid, p_from date, p_to date)
 RETURNS TABLE(work_date date, shift_id uuid, name text, kind text, start_time time without time zone, end_time time without time zone, break_minutes integer, weekdays smallint[], core_start time without time zone, core_end time without time zone, net_minutes integer, from_assignment boolean, state_code text, daily_cap_minutes integer, cap_source text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT d.d, s.id, s.name, s.kind, s.start_time, s.end_time, s.break_minutes,
         CASE WHEN ro.id IS NOT NULL THEN ARRAY[extract(isodow FROM d.d)::smallint] ELSE s.weekdays END,
         s.core_start, s.core_end, s.net_minutes, ro.id IS NOT NULL OR a.shift_id IS NOT NULL, r.state_code, r.daily_cap_minutes, r.source
    FROM (SELECT g::date AS d FROM generate_series(p_from, p_to, interval '1 day') g) d
    LEFT JOIN LATERAL (SELECT x.id, (x.weeks -> (((d.d - x.starts_on) / 7) % jsonb_array_length(x.weeks)) -> (extract(isodow FROM d.d)::int - 1)) AS day
                         FROM public.employee_rosters x
                        WHERE x.tenant_id = app.current_tenant_id() AND x.employee_id = p_employee AND x.starts_on <= d.d
                          AND (x.ends_on IS NULL OR x.ends_on >= d.d) LIMIT 1) ro ON true
    LEFT JOIN LATERAL (SELECT x.shift_id FROM public.employee_shift_assignments x
                        WHERE x.tenant_id = app.current_tenant_id() AND x.employee_id = p_employee AND x.effective_from <= d.d
                          AND (x.effective_to IS NULL OR x.effective_to > d.d) LIMIT 1) a ON true
    LEFT JOIN LATERAL (SELECT b.default_shift_id FROM public.employee_positions p
                         JOIN public.branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id
                        WHERE p.tenant_id = app.current_tenant_id() AND p.employee_id = p_employee AND p.effective_from <= d.d
                          AND (p.effective_to IS NULL OR p.effective_to > d.d)
                        ORDER BY p.effective_from DESC LIMIT 1) br ON true
    LEFT JOIN public.shifts s ON s.tenant_id = app.current_tenant_id()
     AND s.id = CASE WHEN ro.id IS NOT NULL THEN (ro.day #>> '{}')::uuid ELSE coalesce(a.shift_id, br.default_shift_id) END
    LEFT JOIN LATERAL app.employee_state_rules(app.current_tenant_id(), p_employee, d.d) r ON true
   WHERE p_to - p_from BETWEEN 0 AND 62
     AND app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee)
          OR app.bound_user_covers_employee('attendance.manage', p_employee))
   ORDER BY d.d
$function$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.employee_shift_days(uuid, date, date) IS 'Each day''s shift of an employee the caller may read (IMP-146): the roster in force (Z-32h; a rest day has none), else the assignment, else the branch default, with the state''s daily cap; at most 63 days.';

INSERT INTO app.application_audit_actions (action) VALUES ('attendance.roster_set'), ('attendance.roster_ended');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00182 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('attendance.roster_set', 'attendance.roster_ended');
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.employee_shift_days(p_employee uuid, p_from date, p_to date)
 RETURNS TABLE(work_date date, shift_id uuid, name text, kind text, start_time time without time zone, end_time time without time zone, break_minutes integer, weekdays smallint[], core_start time without time zone, core_end time without time zone, net_minutes integer, from_assignment boolean, state_code text, daily_cap_minutes integer, cap_source text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
$function$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.employee_shift_days(uuid, date, date) IS 'Each day''s shift of an employee the caller may read (IMP-146): the assignment, else the branch default, with the state''s daily cap; at most 63 days.';
DROP TABLE employee_rosters;
DROP FUNCTION app.employee_roster_guard();
