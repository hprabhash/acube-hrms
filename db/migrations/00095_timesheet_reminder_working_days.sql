-- +goose Up
-- IMP-210 (KL-136): the timesheet reminder skips a person with no working day left in the week:
-- every day a weekly off (leave settings), a published holiday of their branch (as the leave
-- calendar reads it) or approved full-day leave. A half day of leave still counts as working.
-- Only the eligibility changes; the function's signature, grants and owner stay.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.timesheet_remind(p_tenant uuid, p_week date, p_kind text, p_now timestamptz) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_n integer;
BEGIN
  WITH due AS (
    SELECT e.id AS employee_id, e.user_id
      FROM public.employees e
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = p_tenant AND e.status <> 'exited'
       AND EXISTS (SELECT 1 FROM public.project_assignments a
                     JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.status <> 'closed'
                    WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id
                      AND a.start_date <= p_week + 6 AND (a.end_date IS NULL OR a.end_date >= p_week))
       -- KL-136: a working day is left for them this week (not a weekly off, a published holiday
       -- of their branch or approved full-day leave; a half day counts as working).
       AND EXISTS (SELECT 1 FROM generate_series(p_week, p_week + 6, interval '1 day') g(d)
                    WHERE NOT extract(isodow FROM g.d)::smallint = ANY (coalesce(
                            (SELECT ls.weekly_off_days FROM public.leave_settings ls WHERE ls.tenant_id = e.tenant_id), '{}'::smallint[]))
                      AND NOT EXISTS (SELECT 1 FROM public.holidays h
                            JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                           WHERE h.tenant_id = e.tenant_id AND c.status = 'published' AND h.holiday_date = g.d::date
                             AND (c.branch_id IS NULL OR c.branch_id = (
                                  SELECT p.branch_id FROM public.employee_positions p
                                   WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
                                     AND p.effective_from <= g.d::date AND (p.effective_to IS NULL OR p.effective_to > g.d::date)
                                   ORDER BY p.effective_from DESC LIMIT 1)))
                      AND NOT EXISTS (SELECT 1 FROM public.leave_requests l
                           WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id AND l.status = 'approved'
                             AND l.start_date <= g.d::date AND l.end_date >= g.d::date
                             AND NOT (l.start_date = g.d::date AND l.start_half = 'second_half')
                             AND NOT (l.end_date = g.d::date AND l.end_half = 'first_half')))
       AND NOT EXISTS (SELECT 1 FROM public.timesheet_weeks w
                        WHERE w.tenant_id = e.tenant_id AND w.employee_id = e.id AND w.week_start = p_week AND w.status IN ('submitted', 'approved'))
  ), ins AS (
    INSERT INTO public.timesheet_reminders (tenant_id, employee_id, week_start, kind, user_id, created_at)
    SELECT p_tenant, d.employee_id, p_week, p_kind, d.user_id, p_now FROM due d
    ON CONFLICT (tenant_id, employee_id, week_start, kind) DO NOTHING
    RETURNING user_id
  ), note AS (
    INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
    SELECT p_tenant, i.user_id, nt.notification_type, nt.category, replace(nt.title, '{date}', to_char(p_week, 'FMDD Mon YYYY')), nt.link_path,
           nt.notification_type || ':' || p_week::text
      FROM ins i, app.notification_types nt
     WHERE nt.notification_type = 'timesheet.reminder_' || p_kind
    ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_n FROM ins, (SELECT count(*) FROM note) x;
  RETURN v_n;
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
    RAISE EXCEPTION '00095 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.timesheet_remind(p_tenant uuid, p_week date, p_kind text, p_now timestamptz) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_n integer;
BEGIN
  WITH due AS (
    SELECT e.id AS employee_id, e.user_id
      FROM public.employees e
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = p_tenant AND e.status <> 'exited'
       AND EXISTS (SELECT 1 FROM public.project_assignments a
                     JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.status <> 'closed'
                    WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id
                      AND a.start_date <= p_week + 6 AND (a.end_date IS NULL OR a.end_date >= p_week))
       AND NOT EXISTS (SELECT 1 FROM public.timesheet_weeks w
                        WHERE w.tenant_id = e.tenant_id AND w.employee_id = e.id AND w.week_start = p_week AND w.status IN ('submitted', 'approved'))
  ), ins AS (
    INSERT INTO public.timesheet_reminders (tenant_id, employee_id, week_start, kind, user_id, created_at)
    SELECT p_tenant, d.employee_id, p_week, p_kind, d.user_id, p_now FROM due d
    ON CONFLICT (tenant_id, employee_id, week_start, kind) DO NOTHING
    RETURNING user_id
  ), note AS (
    INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
    SELECT p_tenant, i.user_id, nt.notification_type, nt.category, replace(nt.title, '{date}', to_char(p_week, 'FMDD Mon YYYY')), nt.link_path,
           nt.notification_type || ':' || p_week::text
      FROM ins i, app.notification_types nt
     WHERE nt.notification_type = 'timesheet.reminder_' || p_kind
    ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_n FROM ins, (SELECT count(*) FROM note) x;
  RETURN v_n;
END
$$;
-- +goose StatementEnd
