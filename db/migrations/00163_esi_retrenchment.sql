-- +goose Up
-- Z-28d (KL-155; owner decisions D-10, D-14 (5); PAYROLL_STATUTORY_SOURCES section 12): ESIC's reason
-- code 10 (retrenchment) for a leaver whose termination payroll recorded as a retrenchment in the
-- settlement (Z-27c, settlements.retrenchment). app.payroll_run_esi_exits gives the separation type
-- 'retrenchment' for such an exit; every other exit is as before. Same signature, grants and callers.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_run_esi_exits(p_run uuid)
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
           (SELECT CASE WHEN c.separation_type = 'termination' AND EXISTS (SELECT 1 FROM public.settlements s
                          WHERE s.tenant_id = c.tenant_id AND s.exit_case_id = c.id AND s.retrenchment)
                        THEN 'retrenchment' ELSE c.separation_type END
              FROM public.exit_cases c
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
COMMENT ON FUNCTION app.payroll_run_esi_exits(uuid) IS 'The leavers an approved run''s ESI file reports (Z-27d): the run''s own leavers of its month, and for a regular run the exit rows of leavers outside it (paid ESI the month before, or not paid this month); the separation type of their exit, retrenchment for a termination recorded as one in its settlement (Z-28d). All-branch run managers who export filings, in the bound company.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00163 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_run_esi_exits(p_run uuid)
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
COMMENT ON FUNCTION app.payroll_run_esi_exits(uuid) IS 'The leavers an approved run''s ESI file reports (Z-27d): the run''s own leavers of its month, and for a regular run the exit rows of leavers outside it (paid ESI the month before, or not paid this month); the separation type of their exit. All-branch run managers who export filings, in the bound company.';
