-- S6b migration 00020 (IMP-062): bank accounts are read and written only within the
-- caller's branch scope, and an employee is linked to the account an invitation creates.
--
-- 1. Restrictive policies for acube_app on employee_bank_accounts (HR-009, SEC-004; the
--    contract's resource check: "The employee must be within the caller's branch scope"):
--    reading needs employees.bank.view or employees.bank.manage covering the employee
--    (app.current_user_covers_employee, 00019); adding needs employees.bank.manage. The
--    application may change only is_primary (to move the primary flag), and never deletes:
--    no operation removes an account. An unbound caller sees and writes nothing.
-- 2. app.admin_link_employee_user(employee, user) as designed in TENANT_CONTEXT_DESIGN
--    (Employee links; 11.19, G1-1), which 00008 names as the only way an account is linked
--    but which was not built: employees.invitations.create covering the employee's branch;
--    the employee has no account; the user is in the company, 'invited', and linked to no
--    other employee. Any failure is ACB04. No audit event of its own: the approved names
--    have none, and user.invited (written by admin_issue_invitation in the same
--    transaction) records the invitation.

-- +goose Up
REVOKE UPDATE, DELETE ON employee_bank_accounts FROM acube_app;
GRANT UPDATE (is_primary) ON employee_bank_accounts TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.bound_user_covers_employee(p_code text, p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL THEN false
              ELSE app.current_user_covers_employee(p_code, p_employee) END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_covers_employee(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_covers_employee(text, uuid) TO acube_app;

CREATE POLICY bank_scope_select ON public.employee_bank_accounts AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.view', employee_id)
         OR app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY bank_scope_insert ON public.employee_bank_accounts AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY bank_scope_update ON public.employee_bank_accounts AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.manage', employee_id))
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));

-- +goose StatementBegin
CREATE FUNCTION app.admin_link_employee_user(p_employee_id uuid, p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); e record;
BEGIN
  IF app.current_user_id() IS NULL OR t IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(t);
  IF NOT app.current_user_covers_employee('employees.invitations.create', p_employee_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT x.id, x.user_id INTO e FROM public.employees x WHERE x.tenant_id = t AND x.id = p_employee_id FOR NO KEY UPDATE;
  IF NOT FOUND OR e.user_id IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = t AND u.id = p_user_id AND u.status = 'invited')
     OR EXISTS (SELECT 1 FROM public.employees o WHERE o.tenant_id = t AND o.user_id = p_user_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.employees SET user_id = p_user_id WHERE tenant_id = t AND id = p_employee_id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_link_employee_user(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_link_employee_user(uuid, uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00020 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_link_employee_user(uuid, uuid);
DROP POLICY bank_scope_update ON public.employee_bank_accounts;
DROP POLICY bank_scope_insert ON public.employee_bank_accounts;
DROP POLICY bank_scope_select ON public.employee_bank_accounts;
DROP FUNCTION app.bound_user_covers_employee(text, uuid);
REVOKE UPDATE (is_primary) ON employee_bank_accounts FROM acube_app;
GRANT UPDATE, DELETE ON employee_bank_accounts TO acube_app;
