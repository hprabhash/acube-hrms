-- Owner decision D-76 (2026-12-26): app.employee_shift_days loses a day where the clocks go forward
-- at midnight. Its days were a series of timestamps, generate_series(p_from, p_to, interval '1 day'),
-- made in the session's time zone: in such a zone (America/Havana on 8 March 2026, for example) the
-- day after the change starts at 01:00, every later step stays an hour late, and the last step falls
-- past p_to at midnight, so the range ends one day short. No Indian zone changes its clocks; this was
-- so before 00256 too.
--
-- The days are now the start date plus 0, 1, 2 ... days: date arithmetic, with no time zone in it.
-- Nothing else changes: the body is that of 00256 but for this one line (still bounded by LIMIT 63,
-- for the planner, as 00256 explains), and the signature, result, STABLE, SECURITY DEFINER, search
-- path, owner, grants, comment and access check are as they were. In a zone without such a change
-- both series give the same dates. db test 267 compares the result with the body of 00182 in six
-- kinds of session and now checks that Havana keeps the last day.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- Replacing a function's body takes no lock on the tables it reads; the timeout is the same guard 00255 has.
SET LOCAL lock_timeout = '3s';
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
    FROM (SELECT p_from + i AS d FROM generate_series(0, p_to - p_from) i LIMIT 63) d
    LEFT JOIN public.employee_rosters ro ON ro.tenant_id = (SELECT app.current_tenant_id()) AND ro.employee_id = p_employee
     AND ro.starts_on <= d.d AND (ro.ends_on IS NULL OR ro.ends_on >= d.d)
    LEFT JOIN public.employee_shift_assignments a ON a.tenant_id = (SELECT app.current_tenant_id()) AND a.employee_id = p_employee
     AND a.effective_from <= d.d AND (a.effective_to IS NULL OR a.effective_to > d.d)
    LEFT JOIN (public.employee_positions p JOIN public.branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id)
      ON p.tenant_id = (SELECT app.current_tenant_id()) AND p.employee_id = p_employee
     AND p.effective_from <= d.d AND (p.effective_to IS NULL OR p.effective_to > d.d)
    LEFT JOIN public.shifts s ON s.tenant_id = (SELECT app.current_tenant_id())
     AND s.id = CASE WHEN ro.id IS NOT NULL
                     THEN ((ro.weeks -> (((d.d - ro.starts_on) / 7) % jsonb_array_length(ro.weeks)) -> (extract(isodow FROM d.d)::int - 1)) #>> '{}')::uuid
                     ELSE coalesce(a.shift_id, b.default_shift_id) END
    LEFT JOIN app.attendance_state_rules x ON x.state_code = b.state_code
    LEFT JOIN app.attendance_state_rules r ON r.state_code = coalesce(x.state_code, '*')
   WHERE p_to - p_from BETWEEN 0 AND 62
     AND app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee)
          OR app.bound_user_covers_employee('attendance.manage', p_employee))
   ORDER BY d.d
$function$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00257 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- The body of 00256.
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
    FROM (SELECT g::date AS d FROM generate_series(p_from, p_to, interval '1 day') g LIMIT 63) d
    LEFT JOIN public.employee_rosters ro ON ro.tenant_id = (SELECT app.current_tenant_id()) AND ro.employee_id = p_employee
     AND ro.starts_on <= d.d AND (ro.ends_on IS NULL OR ro.ends_on >= d.d)
    LEFT JOIN public.employee_shift_assignments a ON a.tenant_id = (SELECT app.current_tenant_id()) AND a.employee_id = p_employee
     AND a.effective_from <= d.d AND (a.effective_to IS NULL OR a.effective_to > d.d)
    LEFT JOIN (public.employee_positions p JOIN public.branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id)
      ON p.tenant_id = (SELECT app.current_tenant_id()) AND p.employee_id = p_employee
     AND p.effective_from <= d.d AND (p.effective_to IS NULL OR p.effective_to > d.d)
    LEFT JOIN public.shifts s ON s.tenant_id = (SELECT app.current_tenant_id())
     AND s.id = CASE WHEN ro.id IS NOT NULL
                     THEN ((ro.weeks -> (((d.d - ro.starts_on) / 7) % jsonb_array_length(ro.weeks)) -> (extract(isodow FROM d.d)::int - 1)) #>> '{}')::uuid
                     ELSE coalesce(a.shift_id, b.default_shift_id) END
    LEFT JOIN app.attendance_state_rules x ON x.state_code = b.state_code
    LEFT JOIN app.attendance_state_rules r ON r.state_code = coalesce(x.state_code, '*')
   WHERE p_to - p_from BETWEEN 0 AND 62
     AND app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee)
          OR app.bound_user_covers_employee('attendance.manage', p_employee))
   ORDER BY d.d
$function$;
-- +goose StatementEnd
