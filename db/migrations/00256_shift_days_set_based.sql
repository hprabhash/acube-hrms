-- NFR-004, the 75 ms target (docs/quality/performance/BASELINE_2026-12-25.md, follow-ups 2 and 4):
-- GET /attendance/flags spends most of its time in app.employee_shift_days, which the flag list calls
-- once for each employee and month. Measured on a scratch copy, one call for a 31-day month cost
-- about 4.3 ms, and a call for a single day still about 1.7 ms. Two things made it so:
--
-- 1. Work for every day. Each day ran three lookups of its own (the roster, the assignment, the
--    position with its branch), read the bound company again for each of them, and called
--    app.employee_state_rules, which looks the position up a second time.
-- 2. A new plan for every call. The plan cache compares a plan made for the call's own values with
--    one made for any values. For the old body the second kind was estimated at 1,000 days, each
--    with its own lookups (a cost of 382,239 against 7,701 on the test fixtures), so the cache never
--    kept a plan and the whole statement was planned again on every call: about half of the time.
--
-- The body is now one statement over the days, joined to the employee's rosters, assignments and
-- positions, each read once for the call, with the state settings joined from the position's branch
-- (what app.employee_state_rules answers: the settings of the branch's state on that day, else the
-- '*' row). The bound company is read once, as (SELECT app.current_tenant_id()), the way the
-- policies read it. The days are the same series as before, bounded by LIMIT 63: the function
-- answers nothing for more than 63 days, so the limit never drops a day, and it tells the planner
-- how many rows to expect at most, so that the plan cache keeps one plan after the first five calls
-- (a cost of 76 for any values, no more than a plan made for one call's).
--
-- No caller's result changes. The signature, the result columns and their order, STABLE, SECURITY
-- DEFINER, the search path, the owner, the grants and the comment are as they were, and the WHERE
-- clause (the 63-day bound, the bound session, and "an employee the caller may read") is the same
-- text. A day's roster, assignment and position are still the one row in force on that day: the
-- three exclusion constraints (00005, 00068, 00182) allow no second one, which is why a join
-- answers what "the first row found" did. db test 267 holds a copy of the body of 00182 and
-- compares the two row by row, in order, for every kind of reader and range.
--
-- app.employee_state_rules is not changed and is still what the assignment and roster guards and
-- app.employee_night_rule call. Its rule is repeated here as a join; whoever changes it must change
-- this function too (db test 267 pins its text and compares against a copy that calls it).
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00256 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- The body of 00182.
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
