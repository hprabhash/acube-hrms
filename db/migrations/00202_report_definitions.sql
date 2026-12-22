-- +goose Up
-- Z-40a (owner decision D-24 (2), (3); KL-96): the report definitions' database helpers.
-- 1. app.report_voluntary_leavers(from, to): the leavers in a period, among the employees the caller
--    covers with reports.view, whose latest exit case (not withdrawn or cancelled) is a resignation.
--    Every other leaver is involuntary (D-24 (2)), including one who left without an exit case.
--    Report readers need not read exit cases; this gives them only who resigned, as ids.
-- 2. app.report_leave_days_inside(request, from, to): an approved or pending request's leave days
--    inside a period (D-24 (3)): the whole request when it lies inside, otherwise its working days
--    inside counted as the request was (app.leave_halves, 00170), its half days only at its own ends,
--    never more than the request's days. Null for a request outside the period or the caller's cover.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose StatementBegin
CREATE FUNCTION app.report_voluntary_leavers(p_from date, p_to date) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id FROM public.employees e
   WHERE e.tenant_id = app.current_tenant_id() AND e.exit_date BETWEEN p_from AND p_to
     AND app.bound_user_covers_employee('reports.view', e.id)
     AND (SELECT x.separation_type FROM public.exit_cases x
           WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id AND x.status NOT IN ('withdrawn', 'cancelled')
           ORDER BY x.created_at DESC, x.id DESC LIMIT 1) = 'resignation'
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_voluntary_leavers(date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_voluntary_leavers(date, date) TO acube_app;
COMMENT ON FUNCTION app.report_voluntary_leavers(date, date) IS 'Z-40a (D-24 (2)): the leavers of a period the caller covers with reports.view who resigned; every other leaver is involuntary.';

-- +goose StatementBegin
CREATE FUNCTION app.report_leave_days_inside(p_request uuid, p_from date, p_to date) RETURNS numeric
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
REVOKE EXECUTE ON FUNCTION app.report_leave_days_inside(uuid, date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_leave_days_inside(uuid, date, date) TO acube_app;
COMMENT ON FUNCTION app.report_leave_days_inside(uuid, date, date) IS 'Z-40a (D-24 (3)): a leave request''s days inside a period, for reports; null outside it or the caller''s reports.view cover.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00202 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.report_leave_days_inside(uuid, date, date);
DROP FUNCTION app.report_voluntary_leavers(date, date);
