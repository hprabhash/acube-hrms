-- NFR-004 (NFR-04b, IMP-225): HR lists over employee records took 0.8 to 7.5 s at the 95th
-- percentile at production-like volume (apps/api/internal/perf: 3,000 leave requests, 3,000
-- attendance corrections, 20,000 timesheet weeks), because each select policy called its per-row
-- scope functions for every row before a page's LIMIT applied.
--
-- No access changes:
-- - Each select policy below whose cover checks are top-level OR disjuncts gains, first, a
--   row-independent check per code, wrapped in a scalar subquery so it is evaluated once per
--   statement: app.bound_user_all_scope(code). An all-branch holder of a code already passes
--   app.bound_user_covers_employee(code, e) for every employee e of the company, and every row's
--   employee is in the company (composite foreign key, checked by test 124), so the added disjunct
--   implies an existing one and grants nothing new. exit_cases gains only exits.manage (its other
--   cover checks sit under confirmed_at IS NOT NULL); exit_clearance_items and exit_interviews nest
--   theirs inside EXISTS and are left unchanged.
-- - app.bound_user_reports() returns the bound user's current direct reports with exactly the
--   conditions of app.bound_user_manages_employee, app.bound_user_employees() the bound user's own
--   employee record (app.bound_user_is_employee), and app.bound_user_covered_employees(code) the
--   employees app.bound_user_covers_employee(code, e) is true for, each as a set evaluated once
--   (hashed) instead of a function call per row. In the same policies each per-row call
--   is replaced by membership in the equal set; this holds wherever the call sits. Test 124 proves
--   each equality for every employee and several kinds of user. A branch-scoped holder measured
--   0.96 to 4.95 s before this replacement.
-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_reports() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.employee_id FROM public.employee_positions p JOIN public.employees m ON m.id = p.reporting_manager_id
   WHERE app.current_user_id() IS NOT NULL
     AND p.tenant_id = app.current_tenant_id() AND m.user_id = app.current_user_id()
     AND p.effective_from <= app.company_today(app.current_tenant_id())
     AND (p.effective_to IS NULL OR p.effective_to > app.company_today(app.current_tenant_id()))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_reports() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_reports() TO acube_app;
COMMENT ON FUNCTION app.bound_user_reports() IS 'The bound user''s current direct reports (employee ids), with exactly the conditions of app.bound_user_manages_employee, as a set for team filters evaluated once (IMP-225, NFR-004).';

-- +goose StatementBegin
CREATE FUNCTION app.bound_user_covered_employees(p_code text) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  -- app.current_user_covers_employee(p_code, e) as a set: the caller holds p_code (two-step rule
  -- included), and either holds it for all branches or for the branch of e's current position.
  WITH me AS (SELECT app.current_user_id() AS u, app.current_tenant_id() AS t),
       g AS (SELECT ur.all_branches, urb.branch_id
               FROM public.user_roles ur
               JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
               LEFT JOIN public.user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
               JOIN me ON ur.tenant_id = me.t AND ur.user_id = me.u
              WHERE rp.permission_code = p_code AND rp.grant_kind = 'use'),
       d AS (SELECT app.company_today(me.t) AS today FROM me)
  SELECT e.id FROM public.employees e, me, d
   WHERE me.u IS NOT NULL AND e.tenant_id = me.t
     AND app.current_user_has_permission(p_code)
     AND (EXISTS (SELECT 1 FROM g WHERE g.all_branches)
          OR (SELECT p.branch_id FROM public.employee_positions p
               WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
                 AND p.effective_from <= d.today AND (p.effective_to IS NULL OR p.effective_to > d.today)
               LIMIT 1) IN (SELECT g.branch_id FROM g WHERE g.branch_id IS NOT NULL))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_covered_employees(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_covered_employees(text) TO acube_app;
COMMENT ON FUNCTION app.bound_user_covered_employees(text) IS 'The employees app.bound_user_covers_employee(p_code, e) is true for, as a set evaluated once per statement (IMP-225, NFR-004; test 124 proves the equality).';

-- +goose StatementBegin
CREATE FUNCTION app.bound_user_employees() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  -- app.bound_user_is_employee(e) as a set: the bound user's own employee record, if any.
  SELECT e.id FROM public.employees e
   WHERE app.current_user_id() IS NOT NULL AND e.tenant_id = app.current_tenant_id() AND e.user_id = app.current_user_id()
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_employees() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_employees() TO acube_app;
COMMENT ON FUNCTION app.bound_user_employees() IS 'The bound user''s own employee record as a set, equal to app.bound_user_is_employee (IMP-225, NFR-004; test 124).';

ALTER POLICY appraisals_select ON appraisals
  USING ((SELECT app.bound_user_all_scope('appraisals.manage'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (appraiser_employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('appraisals.manage')))));
ALTER POLICY attendance_corrections_select ON attendance_corrections
  USING ((SELECT app.bound_user_all_scope('attendance.manage')) OR (SELECT app.bound_user_all_scope('attendance.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR (employee_id IN (SELECT app.bound_user_covered_employees('attendance.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('attendance.manage')))));
ALTER POLICY attendance_flags_select ON attendance_flags
  USING ((SELECT app.bound_user_all_scope('attendance.manage')) OR (SELECT app.bound_user_all_scope('attendance.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR (employee_id IN (SELECT app.bound_user_covered_employees('attendance.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('attendance.manage')))));
ALTER POLICY attendance_punches_select ON attendance_punches
  USING ((SELECT app.bound_user_all_scope('attendance.manage')) OR (SELECT app.bound_user_all_scope('attendance.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR (employee_id IN (SELECT app.bound_user_covered_employees('attendance.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('attendance.manage')))));
ALTER POLICY employee_aadhaar_select ON employee_aadhaar
  USING ((SELECT app.bound_user_all_scope('employees.records.manage')) OR (SELECT app.bound_user_all_scope('employees.records.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.records.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.records.manage')))));
ALTER POLICY bank_scope_select ON employee_bank_accounts
  USING ((SELECT app.bound_user_all_scope('employees.bank.manage')) OR (SELECT app.bound_user_all_scope('employees.bank.view'))
         OR ((employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.manage'))) OR (EXISTS ( SELECT 1
   FROM employees e
  WHERE ((e.tenant_id = employee_bank_accounts.tenant_id) AND (e.id = employee_bank_accounts.employee_id) AND (e.user_id = ( SELECT app.current_user_id() AS current_user_id)))))));
ALTER POLICY employee_change_requests_select ON employee_change_requests
  USING ((SELECT app.bound_user_all_scope('employees.bank.manage')) OR (SELECT app.bound_user_all_scope('employees.bank.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.manage')))));
ALTER POLICY pt_exemptions_scope_select ON employee_pt_exemptions
  USING ((SELECT app.bound_user_all_scope('employees.bank.manage')) OR (SELECT app.bound_user_all_scope('employees.bank.view'))
         OR ((employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.manage')))));
ALTER POLICY statutory_numbers_scope_select ON employee_statutory_numbers
  USING ((SELECT app.bound_user_all_scope('employees.bank.manage')) OR (SELECT app.bound_user_all_scope('employees.bank.view'))
         OR ((employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.manage')))));
ALTER POLICY tax_ids_scope_select ON employee_tax_ids
  USING ((SELECT app.bound_user_all_scope('employees.bank.manage')) OR (SELECT app.bound_user_all_scope('employees.bank.view'))
         OR ((employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.manage')))));
ALTER POLICY exit_cases_select ON exit_cases
  USING ((SELECT app.bound_user_all_scope('exits.manage'))
         OR ((employee_id IN (SELECT app.bound_user_covered_employees('exits.manage'))) OR (employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR app.bound_user_approves(approval_request_id) OR ((confirmed_at IS NOT NULL) AND ((employee_id IN (SELECT app.bound_user_covered_employees('exits.clear.it'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('exits.clear.finance'))) OR app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)))));
ALTER POLICY leave_adjustments_select ON leave_adjustments
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))));
ALTER POLICY leave_refusals_select ON leave_refusals
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))));
ALTER POLICY leave_requests_select ON leave_requests
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))));
ALTER POLICY leave_year_closing_lines_select ON leave_year_closing_lines
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))));
ALTER POLICY timesheet_entries_select ON timesheet_entries
  USING ((SELECT app.bound_user_all_scope('timesheets.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR (employee_id IN (SELECT app.bound_user_covered_employees('timesheets.view'))) OR (EXISTS ( SELECT 1
   FROM timesheet_weeks w
  WHERE ((w.tenant_id = timesheet_entries.tenant_id) AND (w.id = timesheet_entries.week_id) AND (w.approval_request_id IS NOT NULL) AND app.bound_user_approves(w.approval_request_id))))));
ALTER POLICY timesheet_weeks_select ON timesheet_weeks
  USING ((SELECT app.bound_user_all_scope('timesheets.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR (employee_id IN (SELECT app.bound_user_covered_employees('timesheets.view'))) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id))));
ALTER POLICY work_from_home_requests_select ON work_from_home_requests
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_reports())) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00102 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER POLICY appraisals_select ON appraisals
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_is_employee(appraiser_employee_id) OR app.bound_user_covers_employee('appraisals.manage'::text, employee_id));
ALTER POLICY attendance_corrections_select ON attendance_corrections
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id));
ALTER POLICY attendance_flags_select ON attendance_flags
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id));
ALTER POLICY attendance_punches_select ON attendance_punches
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id));
ALTER POLICY employee_aadhaar_select ON employee_aadhaar
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.records.view'::text, employee_id) OR app.bound_user_covers_employee('employees.records.manage'::text, employee_id));
ALTER POLICY bank_scope_select ON employee_bank_accounts
  USING (app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id) OR (EXISTS ( SELECT 1
   FROM employees e
  WHERE ((e.tenant_id = employee_bank_accounts.tenant_id) AND (e.id = employee_bank_accounts.employee_id) AND (e.user_id = ( SELECT app.current_user_id() AS current_user_id))))));
ALTER POLICY employee_change_requests_select ON employee_change_requests
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id));
ALTER POLICY pt_exemptions_scope_select ON employee_pt_exemptions
  USING (app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id));
ALTER POLICY statutory_numbers_scope_select ON employee_statutory_numbers
  USING (app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id));
ALTER POLICY tax_ids_scope_select ON employee_tax_ids
  USING (app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id));
ALTER POLICY exit_cases_select ON exit_cases
  USING (app.bound_user_covers_employee('exits.manage'::text, employee_id) OR app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_approves(approval_request_id) OR ((confirmed_at IS NOT NULL) AND (app.bound_user_covers_employee('exits.clear.it'::text, employee_id) OR app.bound_user_covers_employee('exits.clear.finance'::text, employee_id) OR app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY leave_adjustments_select ON leave_adjustments
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id));
ALTER POLICY leave_refusals_select ON leave_refusals
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id));
ALTER POLICY leave_requests_select ON leave_requests
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id));
ALTER POLICY leave_year_closing_lines_select ON leave_year_closing_lines
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id));
ALTER POLICY timesheet_entries_select ON timesheet_entries
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('timesheets.view'::text, employee_id) OR (EXISTS ( SELECT 1
   FROM timesheet_weeks w
  WHERE ((w.tenant_id = timesheet_entries.tenant_id) AND (w.id = timesheet_entries.week_id) AND (w.approval_request_id IS NOT NULL) AND app.bound_user_approves(w.approval_request_id)))));
ALTER POLICY timesheet_weeks_select ON timesheet_weeks
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('timesheets.view'::text, employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)));
ALTER POLICY work_from_home_requests_select ON work_from_home_requests
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id));
DROP FUNCTION app.bound_user_reports();
DROP FUNCTION app.bound_user_covered_employees(text);
DROP FUNCTION app.bound_user_employees();
