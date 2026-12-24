-- +goose Up
-- Migration 00247 (NFR-004; IMP-387): app.bound_user_covered_employees as one set query. The 00102
-- body looked up each employee's current position through the GiST exclusion index, once an
-- employee: about 75 ms at 2,000 people, and a branch report calls it about three times (its people,
-- the timesheet hours, the leave days). Now the employees are all of the company for an all-branch
-- grant, or those whose current position is in a branch the grants name, read in one pass (3 ms).
-- The meaning is unchanged: at most one position covers a day (the exclusion constraint), which the
-- old LIMIT 1 relied on too, and the permission check (two-step rule included) runs once. Test 124
-- proves the set equals app.bound_user_covers_employee for every employee and several kinds of user.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_covered_employees(p_code text) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  -- app.current_user_covers_employee(p_code, e) as a set: the caller holds p_code (two-step rule
  -- included), and either holds it for all branches or for the branch of e's current position.
  WITH me AS MATERIALIZED (SELECT app.current_user_id() AS u, app.current_tenant_id() AS t,
                                  app.company_today(app.current_tenant_id()) AS today,
                                  app.current_user_has_permission(p_code) AS holds),
       g AS MATERIALIZED (SELECT ur.all_branches, urb.branch_id
               FROM public.user_roles ur
               JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
               LEFT JOIN public.user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
               JOIN me ON ur.tenant_id = me.t AND ur.user_id = me.u
              WHERE rp.permission_code = p_code AND rp.grant_kind = 'use')
  SELECT e.id FROM public.employees e JOIN me ON e.tenant_id = me.t
   WHERE me.u IS NOT NULL AND me.holds AND EXISTS (SELECT 1 FROM g WHERE g.all_branches)
  UNION
  SELECT p.employee_id FROM public.employee_positions p JOIN me ON p.tenant_id = me.t
   WHERE me.u IS NOT NULL AND me.holds
     AND p.effective_from <= me.today AND (p.effective_to IS NULL OR p.effective_to > me.today)
     AND p.branch_id IN (SELECT g.branch_id FROM g WHERE g.branch_id IS NOT NULL)
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00247 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_covered_employees(p_code text) RETURNS SETOF uuid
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
