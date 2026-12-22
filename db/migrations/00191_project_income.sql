-- +goose Up
-- Z-36 (owner decision D-26; KL-89, PRJ-008): project income and the assignment rules the database
-- keeps. The API refuses new assignments on closed projects, before a not-yet-started project's
-- start, and for leavers or beyond a last working day (D-26 (1) to (3)).
--   1. app.project_income(from, to): approved and still-submitted timesheet hours on a project,
--      times the hourly rate in force on each day, by employee, project, month and currency
--      (D-26 (5), (6)); never converted. Hours without a rate in force earn nothing. To all-branch
--      projects.billing.view holders only (D-26 (8)), like app.billable_expense_claims (00157).
--   2. When an assignment or its project stops being billable, the rate in force ends on the
--      company's today and later rates go: earlier hours keep their income, later hours earn none
--      (D-26 (4)). Audited as project.billing_rates_closed.
--   3. When an employee's last working day (employees.exit_date) is set or moves earlier, their
--      assignments end on it and assignments starting after it go (D-26 (3)). Audited as
--      project.assignment_ended_on_exit. A withdrawn exit reopens nothing.
-- The income is not a saved report: the run would carry rate data under reports.view. It is read
-- under projects.billing.view and exported through the reports export (reports.export, D-08).
-- Before 00191, an assignment that stopped being billable kept its rate in force; such rates end
-- on each company's today now (one-off, below).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
-- +goose StatementBegin
CREATE FUNCTION app.project_income(p_from date, p_to date)
RETURNS TABLE (employee_id uuid, project_id uuid, month date, currency text, approved boolean, hours numeric, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.employee_id, e.project_id, date_trunc('month', e.work_date)::date, r.currency, w.status = 'approved',
         sum(e.actual_hours)::numeric(14, 2), sum(e.actual_hours * r.hourly_rate)::numeric(16, 2)
    FROM public.timesheet_entries e
    JOIN public.timesheet_weeks w ON w.tenant_id = e.tenant_id AND w.id = e.week_id
    JOIN public.project_assignments a ON a.tenant_id = e.tenant_id AND a.project_id = e.project_id AND a.employee_id = e.employee_id
     AND e.work_date >= a.start_date AND (a.end_date IS NULL OR e.work_date <= a.end_date)
    JOIN public.project_assignment_rates r ON r.tenant_id = a.tenant_id AND r.project_assignment_id = a.id
     AND e.work_date >= r.effective_from AND (r.effective_to IS NULL OR e.work_date < r.effective_to)
   WHERE e.tenant_id = app.current_tenant_id() AND w.status IN ('approved', 'submitted')
     AND e.work_date BETWEEN p_from AND p_to AND e.actual_hours > 0
     AND app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('projects.billing.view')
   GROUP BY 1, 2, 3, 4, 5
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.project_income(date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.project_income(date, date) TO acube_app;
COMMENT ON FUNCTION app.project_income(date, date) IS 'Approved and submitted timesheet hours times the rate in force each day, by employee, project, month and currency (Z-36, D-26 (5), (6)). To all-branch projects.billing.view holders; no invoicing.';

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.close_rates_when_unbillable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_today date; a record; v_changed int;
BEGIN
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  FOR a IN SELECT x.id FROM public.project_assignments x
            WHERE x.tenant_id = NEW.tenant_id AND (CASE WHEN TG_TABLE_NAME = 'projects' THEN x.project_id ELSE x.id END) = NEW.id
            ORDER BY x.id FOR UPDATE LOOP
    DELETE FROM public.project_assignment_rates r
     WHERE r.tenant_id = NEW.tenant_id AND r.project_assignment_id = a.id AND r.effective_from >= v_today;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    UPDATE public.project_assignment_rates r SET effective_to = v_today
     WHERE r.tenant_id = NEW.tenant_id AND r.project_assignment_id = a.id
       AND r.effective_from < v_today AND (r.effective_to IS NULL OR r.effective_to > v_today);
    IF v_changed > 0 OR FOUND THEN
      PERFORM app.write_audit(NEW.tenant_id, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
        'project.billing_rates_closed', 'project_assignment', a.id, jsonb_build_object('endedOn', v_today, 'removedLater', v_changed));
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.close_rates_when_unbillable() FROM PUBLIC;
CREATE TRIGGER project_assignments_unbillable AFTER UPDATE OF billable ON project_assignments
  FOR EACH ROW WHEN (OLD.billable AND NOT NEW.billable) EXECUTE FUNCTION app.close_rates_when_unbillable();
CREATE TRIGGER projects_unbillable AFTER UPDATE OF billable ON projects
  FOR EACH ROW WHEN (OLD.billable AND NOT NEW.billable) EXECUTE FUNCTION app.close_rates_when_unbillable();

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.end_assignments_on_exit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a record;
BEGIN
  FOR a IN SELECT x.id, x.start_date > NEW.exit_date AS later FROM public.project_assignments x
            WHERE x.tenant_id = NEW.tenant_id AND x.employee_id = NEW.id
              AND (x.end_date IS NULL OR x.end_date > NEW.exit_date)
            ORDER BY x.id FOR UPDATE LOOP
    IF a.later THEN
      DELETE FROM public.project_assignments x WHERE x.tenant_id = NEW.tenant_id AND x.id = a.id;
    ELSE
      UPDATE public.project_assignments x SET end_date = NEW.exit_date WHERE x.tenant_id = NEW.tenant_id AND x.id = a.id;
    END IF;
    PERFORM app.write_audit(NEW.tenant_id, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
      'project.assignment_ended_on_exit', 'project_assignment', a.id,
      jsonb_build_object('lastWorkingDay', NEW.exit_date, 'removed', a.later));
  END LOOP;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.end_assignments_on_exit() FROM PUBLIC;
CREATE TRIGGER employees_end_assignments AFTER UPDATE OF exit_date ON employees
  FOR EACH ROW WHEN (NEW.exit_date IS NOT NULL AND NEW.exit_date IS DISTINCT FROM OLD.exit_date)
  EXECUTE FUNCTION app.end_assignments_on_exit();

INSERT INTO app.database_audit_actions (action) VALUES ('project.billing_rates_closed'), ('project.assignment_ended_on_exit');

-- One-off: rates still in force on assignments that are not billable, or on projects that are not.
DELETE FROM project_assignment_rates r USING project_assignments a, projects p, tenants t
 WHERE a.tenant_id = r.tenant_id AND a.id = r.project_assignment_id AND p.tenant_id = a.tenant_id AND p.id = a.project_id
   AND t.id = r.tenant_id AND NOT (a.billable AND p.billable) AND r.effective_from >= (now() AT TIME ZONE t.timezone)::date;
UPDATE project_assignment_rates r SET effective_to = (now() AT TIME ZONE t.timezone)::date
  FROM project_assignments a, projects p, tenants t
 WHERE a.tenant_id = r.tenant_id AND a.id = r.project_assignment_id AND p.tenant_id = a.tenant_id AND p.id = a.project_id
   AND t.id = r.tenant_id AND NOT (a.billable AND p.billable)
   AND (r.effective_to IS NULL OR r.effective_to > (now() AT TIME ZONE t.timezone)::date);

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00191 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.database_audit_actions WHERE action IN ('project.billing_rates_closed', 'project.assignment_ended_on_exit');
DROP TRIGGER employees_end_assignments ON employees;
DROP FUNCTION app.end_assignments_on_exit();
DROP TRIGGER projects_unbillable ON projects;
DROP TRIGGER project_assignments_unbillable ON project_assignments;
DROP FUNCTION app.close_rates_when_unbillable();
DROP FUNCTION app.project_income(date, date);
