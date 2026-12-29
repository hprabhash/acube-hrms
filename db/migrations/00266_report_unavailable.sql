-- +goose Up
-- UX-A-033 (HRDashboard.dc.html KPI "Active": working employees, excluding notice period and long
-- leave; owner decision D-78 (8), 2026-12-27): the headcount report's Active count leaves out the
-- people on notice or on long leave on the day. Exit cases and leave requests are read under their
-- own modules' policies, so a reporter without them would count wrongly: this definer function
-- gives the report the people only, to a holder of reports.view, in the bound company.
--   notice: an exit case neither withdrawn nor cancelled, submitted by the day, whose last working
--           day (final, else the policy's) is the day or later;
--   long_leave: the day is inside a stretch of approved leave of leave settings' long_leave_days
--           calendar days or more; requests one after another join one stretch, also across days
--           between them that are all weekly offs.
-- A person in both is named once, as notice.
-- +goose StatementBegin
CREATE FUNCTION app.report_unavailable_employees(p_on date) RETURNS TABLE (employee_id uuid, reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH t AS (SELECT app.current_tenant_id() AS id WHERE app.current_user_has_permission('reports.view')),
  s AS (SELECT ls.weekly_off_days AS offs, ls.long_leave_days AS n FROM public.leave_settings ls WHERE ls.tenant_id = (SELECT id FROM t)),
  notice AS (
    SELECT DISTINCT x.employee_id FROM public.exit_cases x
     WHERE x.tenant_id = (SELECT id FROM t) AND x.status NOT IN ('withdrawn', 'cancelled')
       AND x.submitted_on <= p_on AND coalesce(x.final_lwd, x.policy_lwd) >= p_on),
  r AS (
    SELECT l.employee_id, l.start_date, l.end_date,
           max(l.end_date) OVER (PARTITION BY l.employee_id ORDER BY l.start_date, l.end_date
                                 ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS prev_end
      FROM public.leave_requests l
     WHERE l.tenant_id = (SELECT id FROM t) AND l.status = 'approved'
       AND l.start_date <= p_on + 400 AND l.end_date >= p_on - 400),
  g AS (
    SELECT r.*, CASE WHEN r.prev_end IS NULL THEN 1
                     WHEN r.start_date <= r.prev_end + 1 THEN 0
                     WHEN NOT EXISTS (SELECT 1 FROM generate_series(r.prev_end + 1, r.start_date - 1, interval '1 day') d
                                       WHERE NOT extract(isodow FROM d)::smallint = ANY (coalesce((SELECT offs FROM s), '{}'::smallint[]))) THEN 0
                     ELSE 1 END AS brk
      FROM r),
  i AS (SELECT g.employee_id, g.start_date, g.end_date, sum(g.brk) OVER (PARTITION BY g.employee_id ORDER BY g.start_date, g.end_date) AS isl FROM g),
  stretch AS (SELECT i.employee_id, min(i.start_date) AS a, max(i.end_date) AS b FROM i GROUP BY i.employee_id, i.isl)
  SELECT n.employee_id, 'notice' FROM notice n
  UNION ALL
  SELECT DISTINCT st.employee_id, 'long_leave' FROM stretch st
   WHERE st.a <= p_on AND st.b >= p_on AND st.b - st.a + 1 >= (SELECT n FROM s)
     AND st.employee_id NOT IN (SELECT notice.employee_id FROM notice)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_unavailable_employees(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.report_unavailable_employees(date) TO acube_app;
COMMENT ON FUNCTION app.report_unavailable_employees(date) IS 'UX-A-033 (D-78 (8)): the bound company''s people on notice or on long leave on the day, once each, for the headcount report''s Active count; to a holder of reports.view only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00266 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.report_unavailable_employees(date);
