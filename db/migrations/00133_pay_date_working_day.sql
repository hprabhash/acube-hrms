-- Migration 00133 (Z-23a, KL-139; owner decision D-16 (7), 2026-12-20): a fixed pay day that falls on
-- a weekly off or a company-wide published holiday moves to the previous working day, by the same
-- company calendar the last-working-day rule uses (the company's working week, its published
-- company-wide holidays). A day past a shorter month's end is first that month's last day. The
-- previous working day may fall in the month before: paying early never breaches a wage deadline.
-- One pay day for the whole company (D-16 (8)): branch calendars are not consulted.
-- The privileges and the reader app.payroll_pay_date are unchanged.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_pay_date_of(p_tenant uuid, p_period date) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH m AS (SELECT date_trunc('month', p_period)::date AS first,
                    (date_trunc('month', p_period) + interval '1 month' - interval '1 day')::date AS last),
       s AS (SELECT coalesce((SELECT x.pay_date_rule FROM public.payroll_settings x WHERE x.tenant_id = p_tenant), 'last_working_day') AS rule,
                    coalesce((SELECT x.pay_day FROM public.payroll_settings x WHERE x.tenant_id = p_tenant), 1) AS day),
       w AS (SELECT coalesce((SELECT l.weekly_off_days FROM public.leave_settings l WHERE l.tenant_id = p_tenant), '{6,7}'::smallint[]) AS offs),
       -- The day the rule names before the calendar: the fixed day (a shorter month's last day), or the month's last day.
       t AS (SELECT CASE WHEN s.rule = 'fixed_day' THEN least(m.first + (s.day - 1), m.last) ELSE m.last END AS target FROM m, s)
  -- The latest working day on or before it (the company's working week, company-wide published
  -- holidays), looking back at most 31 days; the day itself when there is none.
  SELECT coalesce((
           SELECT max(g.d)::date
             FROM pg_catalog.generate_series(t.target - 31, t.target, interval '1 day') g(d)
            WHERE NOT (extract(isodow FROM g.d)::smallint = ANY (w.offs))
              AND NOT EXISTS (SELECT 1 FROM public.holidays h
                                JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                               WHERE h.tenant_id = p_tenant AND c.branch_id IS NULL AND c.status = 'published' AND h.holiday_date = g.d::date)
            -- The last-working-day rule stays within the month, as before.
              AND (s.rule = 'fixed_day' OR g.d >= m.first)), t.target)
    FROM m, s, w, t
   WHERE p_tenant IS NOT NULL AND p_period IS NOT NULL
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.payroll_pay_date_of(uuid, date) IS 'The pay date the company''s rule gives for the month of a date (IMP-162, D-16 (7)): the last working day (company working week, company-wide published holidays), or the fixed day (a shorter month''s last day) moved to the previous working day when it falls on a weekly off or holiday. Owner only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00133 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_pay_date_of(p_tenant uuid, p_period date) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH m AS (SELECT date_trunc('month', p_period)::date AS first,
                    (date_trunc('month', p_period) + interval '1 month' - interval '1 day')::date AS last),
       s AS (SELECT coalesce((SELECT x.pay_date_rule FROM public.payroll_settings x WHERE x.tenant_id = p_tenant), 'last_working_day') AS rule,
                    coalesce((SELECT x.pay_day FROM public.payroll_settings x WHERE x.tenant_id = p_tenant), 1) AS day)
  SELECT CASE
           WHEN s.rule = 'fixed_day' THEN least(m.first + (s.day - 1), m.last)
           -- A month with no working day at all (not possible with a working week) pays on its last day.
           ELSE coalesce((
             SELECT max(g.d)::date
               FROM pg_catalog.generate_series(m.first, m.last, interval '1 day') g(d)
              WHERE NOT (extract(isodow FROM g.d)::smallint = ANY (coalesce((SELECT l.weekly_off_days FROM public.leave_settings l WHERE l.tenant_id = p_tenant), '{6,7}'::smallint[])))
                AND NOT EXISTS (SELECT 1 FROM public.holidays h
                                  JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                                 WHERE h.tenant_id = p_tenant AND c.branch_id IS NULL AND c.status = 'published' AND h.holiday_date = g.d::date)), m.last)
         END
    FROM m, s
   WHERE p_tenant IS NOT NULL AND p_period IS NOT NULL
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.payroll_pay_date_of(uuid, date) IS 'The pay date the company''s rule gives for the month of a date (IMP-162): the last working day (company working week, company-wide published holidays) or the fixed day. Owner only.';
