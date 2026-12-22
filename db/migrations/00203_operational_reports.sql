-- +goose Up
-- Z-40b1 (owner decision D-24 (5); KL-96): three more reports may be saved, shared and scheduled:
-- timesheet utilisation (utilisation), assets held and returned (assets) and help desk volumes and
-- times (helpdesk).
-- app.report_leave_days(from, to): each covered person's approved leave days inside a period
-- (D-24 (3)), for the utilisation report's available hours. Its readers need timesheet and project
-- codes, not leave.view: they get a number of days a person, never the requests or their types.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.
ALTER TABLE saved_reports DROP CONSTRAINT saved_reports_report_key_check;
ALTER TABLE saved_reports ADD CONSTRAINT saved_reports_report_key_check
  CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets', 'billable_expenses', 'utilisation', 'assets', 'helpdesk'));

-- +goose StatementBegin
CREATE FUNCTION app.report_leave_days(p_from date, p_to date) RETURNS TABLE (employee_id uuid, days numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.employee_id,
         sum(CASE WHEN l.start_date >= p_from AND l.end_date <= p_to THEN l.days
                  ELSE least(l.days, app.leave_halves(l.tenant_id, l.employee_id, greatest(l.start_date, p_from), least(l.end_date, p_to),
                         CASE WHEN l.start_date >= p_from THEN l.start_half ELSE 'full' END,
                         CASE WHEN l.end_date <= p_to THEN l.end_half ELSE 'full' END) / 2.0) END)::numeric(6,1)
    FROM public.leave_requests l
   WHERE l.tenant_id = app.current_tenant_id() AND l.status = 'approved'
     AND l.start_date <= p_to AND l.end_date >= p_from
     AND ((SELECT app.bound_user_all_scope('reports.view')) OR l.employee_id IN (SELECT app.bound_user_covered_employees('reports.view')))
   GROUP BY l.employee_id
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_leave_days(date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_leave_days(date, date) TO acube_app;
COMMENT ON FUNCTION app.report_leave_days(date, date) IS 'Z-40b1 (D-24 (3), (5)): approved leave days inside a period, a person the caller covers with reports.view; for available hours.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00203 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.report_leave_days(date, date);
DELETE FROM saved_reports WHERE report_key IN ('utilisation', 'assets', 'helpdesk');
ALTER TABLE saved_reports DROP CONSTRAINT saved_reports_report_key_check;
ALTER TABLE saved_reports ADD CONSTRAINT saved_reports_report_key_check
  CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets', 'billable_expenses'));
