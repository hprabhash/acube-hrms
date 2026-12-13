-- Migration 00032 (IMP-088, PAY-011): the bank advice of an approved payroll run.
--
-- 1. payroll_bank_advices: one per run, made by its first export, with the batch reference.
--    payroll_bank_advice_payments: what that export paid, per employee: the bank account row
--    and the amount. A retried export reads these rows back, so it repeats the same batch to
--    the same accounts; a second payment file for one run cannot exist.
-- 2. Both are append-only: no grant to change them, and app.reject_change() refuses any
--    UPDATE, DELETE or TRUNCATE by anyone. An advice is created only for
--    an approved or disbursed run, by payroll.runs.manage; payments are added only in the
--    transaction that created their advice (created_at = now()), so none is added later.
-- 3. Reading: advices by run viewers, managers and approvers (who exported and when);
--    payments by run managers only. Account numbers are not stored here: the export opens
--    them from employee_bank_accounts, whose policies (00020) require employees.bank.view
--    covering each employee (HR-009, SEC-004).
-- 4. Audit action payroll_run.bank_advice_exported, written on every export.
-- 5. A payment's account is the paid employee's own: a composite key on
--    employee_bank_accounts (tenant_id, id, employee_id) backs the payment's foreign key.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('payroll_run.bank_advice_exported');

ALTER TABLE employee_bank_accounts ADD CONSTRAINT employee_bank_accounts_owner_key UNIQUE (tenant_id, id, employee_id);

CREATE TABLE payroll_bank_advices (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  id         uuid NOT NULL,
  run_id     uuid NOT NULL,
  reference  text NOT NULL CHECK (reference ~ '^SAL-[0-9]{6}-[0-9A-F]{8}$'),
  created_by uuid NOT NULL DEFAULT app.current_user_id(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, run_id),
  UNIQUE (tenant_id, reference),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE payroll_bank_advices IS 'The one payment batch of an approved payroll run, fixed by its first export (IMP-088).';
SELECT app.apply_tenant_policy('payroll_bank_advices');

CREATE TABLE payroll_bank_advice_payments (
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  advice_id       uuid NOT NULL,
  employee_id     uuid NOT NULL,
  bank_account_id uuid NOT NULL,
  amount          numeric(12, 2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (tenant_id, advice_id, employee_id),
  FOREIGN KEY (tenant_id, advice_id) REFERENCES payroll_bank_advices (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  -- The account is the paid employee's own.
  FOREIGN KEY (tenant_id, bank_account_id, employee_id) REFERENCES employee_bank_accounts (tenant_id, id, employee_id)
);
COMMENT ON TABLE payroll_bank_advice_payments IS 'One salary payment in a bank advice: the account and the amount, never the account number (IMP-088).';
SELECT app.apply_tenant_policy('payroll_bank_advice_payments');

CREATE TRIGGER payroll_bank_advices_append_only BEFORE UPDATE OR DELETE ON payroll_bank_advices FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER payroll_bank_advices_no_truncate BEFORE TRUNCATE ON payroll_bank_advices FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER payroll_bank_advice_payments_append_only BEFORE UPDATE OR DELETE ON payroll_bank_advice_payments FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER payroll_bank_advice_payments_no_truncate BEFORE TRUNCATE ON payroll_bank_advice_payments FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE INSERT, UPDATE, DELETE ON payroll_bank_advices, payroll_bank_advice_payments FROM acube_app;
GRANT SELECT ON payroll_bank_advices, payroll_bank_advice_payments TO acube_app;
GRANT INSERT (tenant_id, id, run_id, reference) ON payroll_bank_advices TO acube_app;
GRANT INSERT (tenant_id, advice_id, employee_id, bank_account_id, amount) ON payroll_bank_advice_payments TO acube_app;

CREATE POLICY payroll_bank_advices_select ON payroll_bank_advices AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_bank_advices_insert ON payroll_bank_advices AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage')
              AND EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.tenant_id = payroll_bank_advices.tenant_id
                            AND r.id = payroll_bank_advices.run_id AND r.status IN ('approved', 'disbursed')));
CREATE POLICY payroll_bank_advice_payments_select ON payroll_bank_advice_payments AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_bank_advice_payments_insert ON payroll_bank_advice_payments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage')
              AND EXISTS (SELECT 1 FROM public.payroll_bank_advices a WHERE a.tenant_id = payroll_bank_advice_payments.tenant_id
                            AND a.id = payroll_bank_advice_payments.advice_id AND a.created_at = now()));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00032 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE payroll_bank_advice_payments, payroll_bank_advices;
ALTER TABLE employee_bank_accounts DROP CONSTRAINT employee_bank_accounts_owner_key;
DELETE FROM app.application_audit_actions WHERE action = 'payroll_run.bank_advice_exported';