-- +goose Up
-- Z-32a (owner decision D-22b (1), (2); KL-93, KL-119 part):
--   1. attendance_settings gains early_leave_minutes (15 by default; 0 turns the mark off): a
--      check-out more than this before the shift ends marks the day early leave, recorded only,
--      never loss of pay; and missed_checkout_flag_days (3 by default): a day with a check-in and no
--      check-out, still uncorrected after this many working days, is flagged for HR. Both are
--      versioned with the area (record_policy_setting_version) and lockable.
--   2. The flag kind missed_check_out, decided like "Absent?": HR's confirmation makes it a full day
--      of loss of pay (payroll_unpaid_leave), a dismissal none.
ALTER TABLE attendance_settings
  ADD COLUMN early_leave_minutes integer NOT NULL DEFAULT 15 CHECK (early_leave_minutes BETWEEN 0 AND 240),
  ADD COLUMN missed_checkout_flag_days integer NOT NULL DEFAULT 3 CHECK (missed_checkout_flag_days BETWEEN 1 AND 30);
GRANT UPDATE (early_leave_minutes, missed_checkout_flag_days) ON attendance_settings TO acube_app;
ALTER TABLE attendance_flags DROP CONSTRAINT attendance_flags_kind_check,
  ADD CONSTRAINT attendance_flags_kind_check CHECK (kind IN ('half_day', 'absent', 'missed_check_out'));

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)
 RETURNS TABLE(employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.employee_id, r.id, t.name, r.start_date, r.end_date, g.ts::date,
         10 - CASE WHEN g.ts::date = r.start_date AND r.start_half = 'second_half' THEN 5 ELSE 0 END
            - CASE WHEN g.ts::date = r.end_date AND r.end_half = 'first_half' THEN 5 ELSE 0 END
    FROM public.leave_requests r
    JOIN public.leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id AND NOT t.paid
    JOIN public.employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
    CROSS JOIN LATERAL generate_series(GREATEST(r.start_date, p_from, e.joining_date)::timestamp,
                                       LEAST(r.end_date, p_to, coalesce(e.exit_date, r.end_date))::timestamp, interval '1 day') AS g(ts)
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND r.tenant_id = app.current_tenant_id() AND r.employee_id = ANY (p_employees) AND r.status = 'approved'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND NOT EXISTS (SELECT 1 FROM public.leave_settings s
                      WHERE s.tenant_id = r.tenant_id AND extract(isodow FROM g.ts)::smallint = ANY (s.weekly_off_days))
     AND NOT EXISTS (
       SELECT 1 FROM public.holidays h
         JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date = g.ts::date AND c.status = 'published'
          AND (c.branch_id IS NULL OR c.branch_id = (
               SELECT p.branch_id FROM public.employee_positions p
                WHERE p.tenant_id = r.tenant_id AND p.employee_id = r.employee_id AND p.effective_from <= g.ts::date
                  AND (p.effective_to IS NULL OR p.effective_to > g.ts::date)
                ORDER BY p.effective_from DESC LIMIT 1)))
  UNION ALL
  SELECT f.employee_id, f.id, CASE f.kind WHEN 'absent' THEN 'Absent (confirmed by HR)' WHEN 'missed_check_out' THEN 'Missed check-out (confirmed by HR)' ELSE 'Half day (confirmed by HR)' END,
         f.work_date, f.work_date, f.work_date, CASE f.kind WHEN 'half_day' THEN 5 ELSE 10 END
    FROM public.attendance_flags f
    JOIN public.employees e ON e.tenant_id = f.tenant_id AND e.id = f.employee_id
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND f.tenant_id = app.current_tenant_id() AND f.employee_id = ANY (p_employees) AND f.status = 'confirmed_lop'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND f.work_date BETWEEN p_from AND p_to
     AND f.work_date >= e.joining_date AND (e.exit_date IS NULL OR f.work_date <= e.exit_date)
     -- Codex IMP-156: a day approved leave (any type, a half day too) or approved work from home
     -- covers is not a flag's loss of pay, as such a day is never flagged; no day counts twice.
     AND NOT EXISTS (SELECT 1 FROM public.leave_requests r
                      WHERE r.tenant_id = f.tenant_id AND r.employee_id = f.employee_id AND r.status = 'approved'
                        AND f.work_date BETWEEN r.start_date AND r.end_date)
     AND NOT EXISTS (SELECT 1 FROM public.work_from_home_requests w
                      WHERE w.tenant_id = f.tenant_id AND w.employee_id = f.employee_id AND w.status = 'approved'
                        AND f.work_date BETWEEN w.start_date AND w.end_date)
$function$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00174 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)
 RETURNS TABLE(employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.employee_id, r.id, t.name, r.start_date, r.end_date, g.ts::date,
         10 - CASE WHEN g.ts::date = r.start_date AND r.start_half = 'second_half' THEN 5 ELSE 0 END
            - CASE WHEN g.ts::date = r.end_date AND r.end_half = 'first_half' THEN 5 ELSE 0 END
    FROM public.leave_requests r
    JOIN public.leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id AND NOT t.paid
    JOIN public.employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
    CROSS JOIN LATERAL generate_series(GREATEST(r.start_date, p_from, e.joining_date)::timestamp,
                                       LEAST(r.end_date, p_to, coalesce(e.exit_date, r.end_date))::timestamp, interval '1 day') AS g(ts)
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND r.tenant_id = app.current_tenant_id() AND r.employee_id = ANY (p_employees) AND r.status = 'approved'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND NOT EXISTS (SELECT 1 FROM public.leave_settings s
                      WHERE s.tenant_id = r.tenant_id AND extract(isodow FROM g.ts)::smallint = ANY (s.weekly_off_days))
     AND NOT EXISTS (
       SELECT 1 FROM public.holidays h
         JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date = g.ts::date AND c.status = 'published'
          AND (c.branch_id IS NULL OR c.branch_id = (
               SELECT p.branch_id FROM public.employee_positions p
                WHERE p.tenant_id = r.tenant_id AND p.employee_id = r.employee_id AND p.effective_from <= g.ts::date
                  AND (p.effective_to IS NULL OR p.effective_to > g.ts::date)
                ORDER BY p.effective_from DESC LIMIT 1)))
  UNION ALL
  SELECT f.employee_id, f.id, CASE f.kind WHEN 'absent' THEN 'Absent (confirmed by HR)' ELSE 'Half day (confirmed by HR)' END,
         f.work_date, f.work_date, f.work_date, CASE f.kind WHEN 'absent' THEN 10 ELSE 5 END
    FROM public.attendance_flags f
    JOIN public.employees e ON e.tenant_id = f.tenant_id AND e.id = f.employee_id
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND f.tenant_id = app.current_tenant_id() AND f.employee_id = ANY (p_employees) AND f.status = 'confirmed_lop'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND f.work_date BETWEEN p_from AND p_to
     AND f.work_date >= e.joining_date AND (e.exit_date IS NULL OR f.work_date <= e.exit_date)
     -- Codex IMP-156: a day approved leave (any type, a half day too) or approved work from home
     -- covers is not a flag's loss of pay, as such a day is never flagged; no day counts twice.
     AND NOT EXISTS (SELECT 1 FROM public.leave_requests r
                      WHERE r.tenant_id = f.tenant_id AND r.employee_id = f.employee_id AND r.status = 'approved'
                        AND f.work_date BETWEEN r.start_date AND r.end_date)
     AND NOT EXISTS (SELECT 1 FROM public.work_from_home_requests w
                      WHERE w.tenant_id = f.tenant_id AND w.employee_id = f.employee_id AND w.status = 'approved'
                        AND f.work_date BETWEEN w.start_date AND w.end_date)
$function$;
-- +goose StatementEnd
DELETE FROM attendance_flags WHERE kind = 'missed_check_out';
ALTER TABLE attendance_flags DROP CONSTRAINT attendance_flags_kind_check,
  ADD CONSTRAINT attendance_flags_kind_check CHECK (kind IN ('half_day', 'absent'));
REVOKE UPDATE (early_leave_minutes, missed_checkout_flag_days) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP COLUMN early_leave_minutes, DROP COLUMN missed_checkout_flag_days;
