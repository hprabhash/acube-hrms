-- +goose Up
-- Z-40c1 (owner decision D-24 (6); KL-96): managers get team versions of the leave, attendance and
-- timesheet reports for their current direct reports. The leave report counts leave by its days
-- inside the period (D-24 (3)) through app.report_leave_days_inside, which answered reports.view
-- holders only; it now also answers a manager for their current direct reports
-- (app.bound_user_reports, 00102), and still nobody else.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.report_leave_days_inside(p_request uuid, p_from date, p_to date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN l.start_date >= p_from AND l.end_date <= p_to THEN l.days
              ELSE least(l.days, app.leave_halves(l.tenant_id, l.employee_id, greatest(l.start_date, p_from), least(l.end_date, p_to),
                     CASE WHEN l.start_date >= p_from THEN l.start_half ELSE 'full' END,
                     CASE WHEN l.end_date <= p_to THEN l.end_half ELSE 'full' END) / 2.0) END::numeric(4,1)
    FROM public.leave_requests l
   WHERE l.tenant_id = app.current_tenant_id() AND l.id = p_request
     AND l.start_date <= p_to AND l.end_date >= p_from
     AND (app.bound_user_covers_employee('reports.view', l.employee_id)
          OR l.employee_id IN (SELECT app.bound_user_reports()))
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.report_leave_days_inside(uuid, date, date) IS 'Z-40a (D-24 (3)), Z-40c1 (D-24 (6)): a leave request''s days inside a period, for reports; null outside it, or outside the caller''s reports.view cover and current direct reports.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00205 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.report_leave_days_inside(p_request uuid, p_from date, p_to date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN l.start_date >= p_from AND l.end_date <= p_to THEN l.days
              ELSE least(l.days, app.leave_halves(l.tenant_id, l.employee_id, greatest(l.start_date, p_from), least(l.end_date, p_to),
                     CASE WHEN l.start_date >= p_from THEN l.start_half ELSE 'full' END,
                     CASE WHEN l.end_date <= p_to THEN l.end_half ELSE 'full' END) / 2.0) END::numeric(4,1)
    FROM public.leave_requests l
   WHERE l.tenant_id = app.current_tenant_id() AND l.id = p_request
     AND l.start_date <= p_to AND l.end_date >= p_from
     AND app.bound_user_covers_employee('reports.view', l.employee_id)
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.report_leave_days_inside(uuid, date, date) IS 'Z-40a (D-24 (3)): a leave request''s days inside a period, for reports; null outside it or the caller''s reports.view cover.';
