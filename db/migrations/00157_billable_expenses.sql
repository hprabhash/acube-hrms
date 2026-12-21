-- Migration 00157 (Z-26e; owner decision D-18 (6), 2026-12-20; KL-106): the billable-expenses report.
-- A claim marked billable to a client project (reimbursement_claims.project_id, IMP-111) is counted
-- in a report of billable expenses by client and project; there is no invoicing.
--   1. app.billable_expense_claims(from, to): the project-linked claims with an expense date in the
--      period that are verified by payroll (paid or to be paid with salary) or still waiting (with
--      the approver, or for payroll), with their employee, project, status and amount. Only for a
--      bound user with all-branch projects.billing.view, the code that reads project income
--      (D-26 (8)): billing viewers read no claim otherwise. The API counts only the employees the
--      caller's reports.view covers, as every report does.
--   2. A saved report may be the billable-expenses report (report_key billable_expenses).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.billable_expense_claims(p_from date, p_to date)
RETURNS TABLE (employee_id uuid, project_id uuid, status text, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.employee_id, c.project_id, c.status, c.amount
    FROM public.reimbursement_claims c
   WHERE c.tenant_id = app.current_tenant_id() AND c.project_id IS NOT NULL
     AND c.expense_date BETWEEN p_from AND p_to
     AND c.status IN ('submitted', 'approved', 'verified')
     AND app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('projects.billing.view')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.billable_expense_claims(date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.billable_expense_claims(date, date) TO acube_app;
COMMENT ON FUNCTION app.billable_expense_claims(date, date) IS 'Claims billable to a client project with an expense date in the period, verified or still waiting (Z-26e, D-18 (6)): employee, project, status and amount. To all-branch projects.billing.view holders; no invoicing.';

ALTER TABLE saved_reports DROP CONSTRAINT saved_reports_report_key_check;
ALTER TABLE saved_reports ADD CONSTRAINT saved_reports_report_key_check
  CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets', 'billable_expenses'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00157 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM saved_reports WHERE report_key = 'billable_expenses';
ALTER TABLE saved_reports DROP CONSTRAINT saved_reports_report_key_check;
ALTER TABLE saved_reports ADD CONSTRAINT saved_reports_report_key_check
  CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets'));
DROP FUNCTION app.billable_expense_claims(date, date);
