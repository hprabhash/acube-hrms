-- +goose Up
-- Z-11 (owner decision D-01, 2026-12-20; KL-80, RBAC-006): the manager's team view. Each manager
-- sees a limited view of their current direct reports' records, from the reporting line in effect
-- on the company's date (employee_positions), without any grant. The view holds the name,
-- employee ID, job title, department, branch, work email and phone (the record's phone), joining
-- date and status; never pay, bank, tax or statutory numbers, Aadhaar, personal contact details,
-- documents, or family and nominee details. Direct reports only. Access moves on the day the line
-- changes. Reads are not audited, as the employee record's own reads are not (getEmployee). Wider
-- access still comes through branch or all-branch grants. The leave balances and the attendance
-- month of a direct report are read through their own operations, which the reporting manager may
-- call (app.bound_user_manages_employee).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- The bound user's current direct reports (the company's date), limited columns.
-- +goose StatementBegin
CREATE FUNCTION app.my_team()
RETURNS TABLE (employee_id uuid, employee_code text, display_name text, job_title text, department text, branch text,
               work_email text, work_phone text, joining_date date, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id, e.employee_code, coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name),
         g.name, d.name, b.name, e.work_email, e.mobile_phone, e.joining_date, e.status
    FROM public.employees m
    JOIN public.employee_positions p ON p.tenant_id = m.tenant_id AND p.reporting_manager_id = m.id
    JOIN public.employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id
    JOIN public.designations g ON g.tenant_id = p.tenant_id AND g.id = p.designation_id
    JOIN public.departments d ON d.tenant_id = p.tenant_id AND d.id = p.department_id
    JOIN public.branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id
   WHERE app.current_user_id() IS NOT NULL
     AND m.tenant_id = app.current_tenant_id() AND m.user_id = app.current_user_id()
     AND p.effective_from <= app.company_today(m.tenant_id)
     AND (p.effective_to IS NULL OR p.effective_to > app.company_today(m.tenant_id))
     AND e.status <> 'exited'
   ORDER BY 3, e.employee_code
$$;
-- +goose StatementEnd

-- One current direct report's card; no row for anyone else.
-- +goose StatementBegin
CREATE FUNCTION app.my_team_member(p_employee uuid)
RETURNS TABLE (employee_id uuid, employee_code text, display_name text, job_title text, department text, branch text,
               work_email text, work_phone text, joining_date date, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.* FROM app.my_team() t WHERE t.employee_id = p_employee
$$;
-- +goose StatementEnd

-- Whether the bound user has a current direct report (the session's "My team" menu).
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_manages_team() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT EXISTS (SELECT 1 FROM app.my_team()) $$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.my_team(), app.my_team_member(uuid), app.bound_user_manages_team() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.my_team(), app.my_team_member(uuid), app.bound_user_manages_team() TO acube_app;

-- The reporting manager reads a direct report's leave balances (listEmployeeLeaveBalances), so the
-- balance's adjustments and carried-forward lines must be readable to them, as the report's leave
-- requests already are (app.bound_user_reports(), the same reporting line).
ALTER POLICY leave_adjustments_select ON leave_adjustments
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))
         OR (employee_id IN (SELECT app.bound_user_reports()))));
ALTER POLICY leave_year_closing_lines_select ON leave_year_closing_lines
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))
         OR (employee_id IN (SELECT app.bound_user_reports()))));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00119 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.bound_user_manages_team();
DROP FUNCTION app.my_team_member(uuid);
DROP FUNCTION app.my_team();
ALTER POLICY leave_adjustments_select ON leave_adjustments
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))));
ALTER POLICY leave_year_closing_lines_select ON leave_year_closing_lines
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR ((employee_id IN (SELECT app.bound_user_employees())) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))) OR (employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')))));
