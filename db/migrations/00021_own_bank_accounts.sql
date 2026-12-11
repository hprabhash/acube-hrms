-- S6c migration 00021 (IMP-063): a person reads their own bank accounts (listMyBankAccounts,
-- permission self, PORT-002). 00020's restrictive read policy allowed only callers whose
-- employees.bank.view or employees.bank.manage covers the employee; restrictive policies
-- combine with AND, so the policy itself gains the own-record case: the account belongs to
-- the employee linked to the bound user. Writes are unchanged (people do not add their own
-- accounts: changes wait for a change request, BR-APR-001). An unbound caller has no user,
-- so the own-record case matches nothing.

-- +goose Up
DROP POLICY bank_scope_select ON public.employee_bank_accounts;
CREATE POLICY bank_scope_select ON public.employee_bank_accounts AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.view', employee_id)
         OR app.bound_user_covers_employee('employees.bank.manage', employee_id)
         OR EXISTS (SELECT 1 FROM public.employees e
                     WHERE e.tenant_id = employee_bank_accounts.tenant_id AND e.id = employee_bank_accounts.employee_id
                       AND e.user_id = (SELECT app.current_user_id())));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00021 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP POLICY bank_scope_select ON public.employee_bank_accounts;
CREATE POLICY bank_scope_select ON public.employee_bank_accounts AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.view', employee_id)
         OR app.bound_user_covers_employee('employees.bank.manage', employee_id));
