-- +goose Up
-- Z-27d (owner decision D-14 (5); PAYROLL_STATUTORY_SOURCES section 12): the leavers an approved run's
-- ESI file reports. ESIC's monthly contribution template takes the last working day and a reason code
-- only on a row of zero days and wages, so a leaver paid in their last month has an ordinary row and
-- their exit row is in the next month's file. app.payroll_run_esi_exits(run) gives:
--   - each person with a line in the run who left in its month (exit_row false: their own row carries
--     the exit when nothing was paid);
--   - for a regular run, leavers without a line in it whose exit row belongs in this month's file
--     (exit_row true): those who left the month before and were paid ESI in an approved run of that
--     month, and those who left this month and have no ESI-paid line in an approved run of it.
-- The separation type is that of their latest exit not withdrawn or cancelled. For all-branch run
-- managers who export filings, in the bound company; the caller maps the type to ESIC's code.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_esi_exits(p_run uuid)
RETURNS TABLE (employee_id uuid, exit_date date, separation_type text, exit_row boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH run AS (
    SELECT r.tenant_id, r.id, r.period, r.kind FROM public.payroll_runs r
     WHERE r.id = p_run AND r.approved_at IS NOT NULL
       AND r.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
       AND app.bound_user_all_scope('payroll.runs.manage') AND app.bound_user_all_scope('payroll.filings.export')
  ), leavers AS (
    SELECT e.tenant_id, e.id, e.exit_date,
           (SELECT c.separation_type FROM public.exit_cases c
             WHERE c.tenant_id = e.tenant_id AND c.employee_id = e.id AND c.status NOT IN ('withdrawn', 'cancelled')
             ORDER BY c.id DESC LIMIT 1) AS separation_type,
           EXISTS (SELECT 1 FROM public.payroll_run_lines l
                    WHERE l.tenant_id = e.tenant_id AND l.run_id = run.id AND l.employee_id = e.id) AS in_run,
           EXISTS (SELECT 1 FROM public.payroll_run_lines l
                     JOIN public.payroll_runs pr ON pr.tenant_id = l.tenant_id AND pr.id = l.run_id
                    WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id AND pr.approved_at IS NOT NULL
                      AND pr.period = date_trunc('month', e.exit_date)::date
                      AND (l.esi_employee > 0 OR l.esi_employer > 0)) AS paid_esi,
           e.exit_date >= run.period AS this_month,
           run.kind
      FROM run JOIN public.employees e ON e.tenant_id = run.tenant_id
     WHERE e.exit_date >= (run.period - interval '1 month')::date AND e.exit_date < (run.period + interval '1 month')::date
  )
  SELECT l.id, l.exit_date, l.separation_type, false FROM leavers l WHERE l.in_run AND l.this_month
  UNION ALL
  SELECT l.id, l.exit_date, l.separation_type, true FROM leavers l
   WHERE l.kind = 'regular' AND NOT l.in_run
     AND ((NOT l.this_month AND l.paid_esi) OR (l.this_month AND NOT l.paid_esi))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_esi_exits(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_run_esi_exits(uuid) TO acube_app;
COMMENT ON FUNCTION app.payroll_run_esi_exits(uuid) IS 'The leavers an approved run''s ESI file reports (Z-27d): the run''s own leavers of its month, and for a regular run the exit rows of leavers outside it (paid ESI the month before, or not paid this month); the separation type of their exit. All-branch run managers who export filings, in the bound company.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00152 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payroll_run_esi_exits(uuid);
