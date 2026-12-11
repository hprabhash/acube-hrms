-- S11 migration 00022 (IMP-064): the scope of client, project, assignment and billing-rate
-- writes, and of billing-rate reads. The contract's scopes are project and all (team, too,
-- for reading assignments). A grant has no scope of its own, only branches (KL-80), so:
-- a grant for all branches is all scope; a grant limited to branches is project scope, which
-- covers the projects whose manager is the caller's own employee record (DEFAULT, IMP-064).
-- Clients and billing rates need all scope. Reads of clients, projects and assignments stay
-- company-wide in the database (internal data, no money); the API narrows them by scope.
-- Billing rates are restricted here too: only all-scope holders of the billing permissions
-- read them, and only projects.billing.manage writes them. Nothing is deleted by the
-- application, and fixed fields (codes, client, project, employee, start dates) never
-- change.

-- +goose Up
-- The bound user may use the code now, through a grant for all branches. False when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_all_scope(p_code text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL THEN false
    ELSE app.current_user_has_permission(p_code)
         AND EXISTS (SELECT 1 FROM public.user_roles ur
                       JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                      WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id()
                        AND rp.permission_code = p_code AND rp.grant_kind = 'use' AND ur.all_branches)
  END
$$;
-- +goose StatementEnd
-- The bound user may use the code now for a project with this manager: all scope, or the
-- manager is the bound user's own employee record. False when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_covers_project(p_code text, p_manager uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL THEN false
    ELSE app.bound_user_all_scope(p_code)
         OR (p_manager IS NOT NULL AND app.current_user_has_permission(p_code)
             AND EXISTS (SELECT 1 FROM public.employees e
                          WHERE e.tenant_id = app.current_tenant_id() AND e.id = p_manager
                            AND e.user_id = app.current_user_id()))
  END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_all_scope(text), app.bound_user_covers_project(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_all_scope(text), app.bound_user_covers_project(text, uuid) TO acube_app;

REVOKE DELETE, UPDATE ON public.clients, public.projects, public.project_assignments, public.project_assignment_rates FROM acube_app;
GRANT UPDATE (name, status) ON public.clients TO acube_app;
GRANT UPDATE (name, description, manager_employee_id, billable, estimated_hours, end_date, status) ON public.projects TO acube_app;
GRANT UPDATE (end_date, allocation_percent, billable, role_on_project) ON public.project_assignments TO acube_app;
GRANT UPDATE (effective_to) ON public.project_assignment_rates TO acube_app;

CREATE POLICY client_scope_insert ON public.clients AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('projects.master.manage'));
CREATE POLICY client_scope_update ON public.clients AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('projects.master.manage'));

CREATE POLICY project_scope_insert ON public.projects AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_project('projects.master.manage', manager_employee_id));
CREATE POLICY project_scope_update ON public.projects AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_project('projects.master.manage', manager_employee_id))
  WITH CHECK (app.bound_user_covers_project('projects.master.manage', manager_employee_id));

CREATE POLICY assignment_scope_insert ON public.project_assignments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_project('projects.assignments.manage',
    (SELECT p.manager_employee_id FROM public.projects p WHERE p.tenant_id = project_assignments.tenant_id AND p.id = project_assignments.project_id)));
CREATE POLICY assignment_scope_update ON public.project_assignments AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_project('projects.assignments.manage',
    (SELECT p.manager_employee_id FROM public.projects p WHERE p.tenant_id = project_assignments.tenant_id AND p.id = project_assignments.project_id)));

CREATE POLICY rate_scope_select ON public.project_assignment_rates AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('projects.billing.view') OR app.bound_user_all_scope('projects.billing.manage'));
CREATE POLICY rate_scope_insert ON public.project_assignment_rates AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('projects.billing.manage'));
CREATE POLICY rate_scope_update ON public.project_assignment_rates AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('projects.billing.manage'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00022 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP POLICY rate_scope_update ON public.project_assignment_rates;
DROP POLICY rate_scope_insert ON public.project_assignment_rates;
DROP POLICY rate_scope_select ON public.project_assignment_rates;
DROP POLICY assignment_scope_update ON public.project_assignments;
DROP POLICY assignment_scope_insert ON public.project_assignments;
DROP POLICY project_scope_update ON public.projects;
DROP POLICY project_scope_insert ON public.projects;
DROP POLICY client_scope_update ON public.clients;
DROP POLICY client_scope_insert ON public.clients;
GRANT DELETE, UPDATE ON public.clients, public.projects, public.project_assignments, public.project_assignment_rates TO acube_app;
DROP FUNCTION app.bound_user_covers_project(text, uuid);
DROP FUNCTION app.bound_user_all_scope(text);
