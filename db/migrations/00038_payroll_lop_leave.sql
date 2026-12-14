-- Migration 00038 (IMP-095, PAY-005): loss of pay from unpaid leave. Provisional default under
-- the owner's 2026-12-13 decision to go with recommended defaults (BUSINESS_RULE_DECISIONS.md,
-- "Loss of pay from leave"). Each line keeps the unpaid-leave days it charged, within its
-- loss-of-pay days, so approval can refuse a run whose unpaid leave changed since computing.

-- +goose Up
ALTER TABLE payroll_run_lines ADD COLUMN lop_leave_days numeric(3, 1) NOT NULL DEFAULT 0;
ALTER TABLE payroll_run_lines ADD CONSTRAINT payroll_run_lines_lop_leave_days_check
  CHECK (lop_leave_days >= 0 AND lop_leave_days <= lop_days);
GRANT INSERT (lop_leave_days) ON payroll_run_lines TO acube_app;
COMMENT ON COLUMN payroll_run_lines.lop_leave_days IS 'Loss-of-pay days from approved unpaid leave, included in lop_days (IMP-095).';

-- Each salary part keeps the unpaid-leave days within its dates, which weighted its share.
ALTER TABLE payroll_run_line_salaries ADD COLUMN lop_leave_days numeric(3, 1) NOT NULL DEFAULT 0;
ALTER TABLE payroll_run_line_salaries ADD CONSTRAINT payroll_run_line_salaries_lop_leave_days_check
  CHECK (lop_leave_days >= 0 AND lop_leave_days <= to_date - from_date + 1);
GRANT INSERT (lop_leave_days) ON payroll_run_line_salaries TO acube_app;

-- The approved leave of unpaid types of the given employees on each working day from p_from to
-- p_to that they were employed, in tenths of a day: weekly off days and the holidays published
-- for the employee on the day (company-wide or on their branch's calendar) are left out, and a
-- request's half first or last day counts 5, as the leave module counts (leave/requests.go).
-- Payroll readers do not otherwise see others' leave (leave_requests_select), so this reads it
-- for them, gated by the run permissions and the bound tenant, over at most two months.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)
RETURNS TABLE (employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_unpaid_leave(uuid[], date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_unpaid_leave(uuid[], date, date) TO acube_app;

-- A leave decision into or out of approved takes the company's payroll-leave lock until it
-- commits; approving a payroll run takes the same lock before re-counting unpaid leave, so a
-- run is never approved on a count a concurrent decision is about to change.
-- +goose StatementBegin
CREATE FUNCTION app.leave_payroll_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'approved'
     OR TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND 'approved' IN (NEW.status, OLD.status) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-leave:' || NEW.tenant_id::text, 0));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_payroll_lock() FROM PUBLIC;
CREATE TRIGGER leave_requests_payroll_lock AFTER INSERT OR UPDATE OF status ON leave_requests
  FOR EACH ROW EXECUTE FUNCTION app.leave_payroll_lock();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00038 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER leave_requests_payroll_lock ON leave_requests;
DROP FUNCTION app.leave_payroll_lock();
DROP FUNCTION app.payroll_unpaid_leave(uuid[], date, date);
ALTER TABLE payroll_run_line_salaries DROP CONSTRAINT payroll_run_line_salaries_lop_leave_days_check;
ALTER TABLE payroll_run_line_salaries DROP COLUMN lop_leave_days;
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_lop_leave_days_check;
ALTER TABLE payroll_run_lines DROP COLUMN lop_leave_days;