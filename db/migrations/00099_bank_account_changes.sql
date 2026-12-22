-- 00099 (IMP-220, KL-83): HR changes a bank account after adding it. Provisional defaults under
-- the owner's directive of 2026-12-13 (recorded in BUSINESS_RULE_DECISIONS, "Bank account
-- changes"):
--
-- 1. employee_bank_accounts gains who verified it, and when, by whom and why it was closed.
--    A closed account is never primary (CHECK), never paid, and never deleted: payroll and
--    bank advice read only the primary account.
-- 2. acube_app may also update verified_at, verified_by, closed_at, closed_by and close_reason
--    (the restrictive bank_scope_update policy still needs employees.bank.manage covering the
--    employee).
-- 3. A guard trigger, for a bound user (app.current_user_id() is set):
--    - nobody adds or changes the bank accounts of their own employee record (42501): the
--      employee's own path is the profile change request, decided by someone else (IMP-142);
--    - a closed account does not change again (ACB04);
--    - verification is recorded once and never undone (ACB04);
--    - verified_by and closed_by can only name the current user (ACB04).
--    Unbound writers (migrations, the owner's seeding) are not checked.
-- 4. Three application audit names: employee.bank_account_primary_set, _verified and _closed.

-- +goose Up
ALTER TABLE employee_bank_accounts
  ADD COLUMN verified_by uuid,
  ADD COLUMN closed_at timestamptz,
  ADD COLUMN closed_by uuid,
  ADD COLUMN close_reason text,
  ADD CONSTRAINT employee_bank_accounts_verified_by_fkey FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT employee_bank_accounts_closed_by_fkey FOREIGN KEY (tenant_id, closed_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT employee_bank_accounts_close_reason_check CHECK (length(btrim(close_reason)) BETWEEN 1 AND 200),
  ADD CONSTRAINT employee_bank_accounts_closed_pair CHECK ((closed_at IS NULL) = (close_reason IS NULL)),
  ADD CONSTRAINT employee_bank_accounts_closed_not_primary CHECK (closed_at IS NULL OR NOT is_primary),
  ADD CONSTRAINT employee_bank_accounts_verified_by_needs_at CHECK (verified_by IS NULL OR verified_at IS NOT NULL);

COMMENT ON COLUMN employee_bank_accounts.verified_by IS 'Who marked the account verified (IMP-220); null when verified by an approved profile change or before IMP-220.';
COMMENT ON COLUMN employee_bank_accounts.closed_at IS 'When HR closed the account (IMP-220). A closed account is never primary or paid, and is kept.';
COMMENT ON COLUMN employee_bank_accounts.closed_by IS 'Who closed the account (IMP-220).';
COMMENT ON COLUMN employee_bank_accounts.close_reason IS 'Why the account was closed, 1 to 200 characters (IMP-220).';

GRANT UPDATE (verified_at, verified_by, closed_at, closed_by, close_reason) ON employee_bank_accounts TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.employee_bank_accounts_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.employees e
              WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.user_id = v_user) THEN
    RAISE EXCEPTION 'own bank accounts change only through a profile change request' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.closed_at IS NOT NULL THEN
      RAISE EXCEPTION 'a closed bank account does not change' USING ERRCODE = 'ACB04';
    END IF;
    IF OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
      RAISE EXCEPTION 'verification is not undone' USING ERRCODE = 'ACB04';
    END IF;
    IF NEW.verified_by IS DISTINCT FROM OLD.verified_by AND NEW.verified_by IS DISTINCT FROM v_user THEN
      RAISE EXCEPTION 'verified_by names the current user' USING ERRCODE = 'ACB04';
    END IF;
    IF NEW.closed_by IS DISTINCT FROM OLD.closed_by AND NEW.closed_by IS DISTINCT FROM v_user THEN
      RAISE EXCEPTION 'closed_by names the current user' USING ERRCODE = 'ACB04';
    END IF;
  ELSIF NEW.closed_at IS NOT NULL OR (NEW.verified_by IS NOT NULL AND NEW.verified_by IS DISTINCT FROM v_user) THEN
    RAISE EXCEPTION 'a new bank account is open, verified only by the current user' USING ERRCODE = 'ACB04';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_bank_accounts_guard() FROM PUBLIC;

CREATE TRIGGER employee_bank_accounts_guard BEFORE INSERT OR UPDATE ON employee_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION app.employee_bank_accounts_guard();

-- The contract's audit names for the three operations (check-audit-actions.mjs).
INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.bank_account_closed'), ('employee.bank_account_primary_set'), ('employee.bank_account_verified');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008; added 2026-12-22,
-- when db/scripts/check-down-guards.sh found it missing.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00099 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions
 WHERE action IN ('employee.bank_account_closed', 'employee.bank_account_primary_set', 'employee.bank_account_verified');
DROP TRIGGER employee_bank_accounts_guard ON employee_bank_accounts;
DROP FUNCTION app.employee_bank_accounts_guard();
REVOKE UPDATE (verified_at, verified_by, closed_at, closed_by, close_reason) ON employee_bank_accounts FROM acube_app;
ALTER TABLE employee_bank_accounts
  DROP CONSTRAINT employee_bank_accounts_verified_by_needs_at,
  DROP CONSTRAINT employee_bank_accounts_closed_not_primary,
  DROP CONSTRAINT employee_bank_accounts_closed_pair,
  DROP CONSTRAINT employee_bank_accounts_close_reason_check,
  DROP CONSTRAINT employee_bank_accounts_closed_by_fkey,
  DROP CONSTRAINT employee_bank_accounts_verified_by_fkey,
  DROP COLUMN close_reason,
  DROP COLUMN closed_by,
  DROP COLUMN closed_at,
  DROP COLUMN verified_by;
