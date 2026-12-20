-- Z-21d (KL-178): a payroll month is closed for the payroll settings (every area whose period is the
-- payroll month: payroll, statutory outputs and the rest) once any run of it is approved or paid, not only
-- the regular run. An approved off-cycle or settlement run charged the month's PF headroom, ESI and tax
-- on the rules then in force, so a change reaching that month would leave its runs on different rules.
-- The leave year keeps the regular run's months (unpaid leave is counted by the regular run).

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_closed_through_of(p_tenant uuid, p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE a.period_kind
           WHEN 'payroll_month' THEN
             (SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                FROM public.payroll_runs r
               WHERE r.tenant_id = p_tenant AND r.status IN ('approved', 'disbursed'))
           WHEN 'leave_year' THEN
             (SELECT max(x) FROM (
                SELECT max(make_date(c.year, 12, 31)) AS x FROM public.leave_year_closings c WHERE c.tenant_id = p_tenant
                UNION ALL
                SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                  FROM public.payroll_runs r
                 WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed')) y)
           WHEN 'timesheet_week' THEN
             app.company_today(p_tenant) - extract(isodow FROM app.company_today(p_tenant))::integer + 7
         END
    FROM app.policy_setting_areas a
   WHERE a.key = p_area
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00126 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_closed_through_of(p_tenant uuid, p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE a.period_kind
           WHEN 'payroll_month' THEN
             (SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                FROM public.payroll_runs r
               WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed'))
           WHEN 'leave_year' THEN
             (SELECT max(x) FROM (
                SELECT max(make_date(c.year, 12, 31)) AS x FROM public.leave_year_closings c WHERE c.tenant_id = p_tenant
                UNION ALL
                SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                  FROM public.payroll_runs r
                 WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed')) y)
           WHEN 'timesheet_week' THEN
             app.company_today(p_tenant) - extract(isodow FROM app.company_today(p_tenant))::integer + 7
         END
    FROM app.policy_setting_areas a
   WHERE a.key = p_area
$$;
-- +goose StatementEnd
