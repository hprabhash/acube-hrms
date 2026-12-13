-- Migration 00033 (IMP-090, PAY-005): releasing a held salary after approval, paid in a later
-- batch of the run's bank advice. Provisional defaults under the owner's 2026-12-13 decision
-- to go with recommended defaults (BUSINESS_RULE_DECISIONS.md, "Held salary release").
--
-- 1. payroll_hold_releases: one per held line, by a payroll.runs.approve holder (paying out
--    what approval held back is an approval act), never for their own salary nor by whoever computed the run, only in an
--    approved or paid run, only for a held line with pay due, and only when the employee has
--    a primary bank account (app.payroll_release_has_bank, which reveals nothing else). Its
--    reason is required. Append-only, like the batches that pay it.
-- 2. payroll_bank_advices gains sequence: batch 1 is the run's first export; a later batch
--    pays only salaries released since, and follows the one before it (a trigger). The one-advice-a-run
--    key becomes one advice per run and sequence.
-- 3. Every payment is checked after insert (app.payroll_bank_payment_check, an AFTER trigger
--    named after the foreign-key triggers, so those still answer first): it is the net pay of
--    the employee's computed line in the run, a held line only once released, and nobody is
--    paid twice in one run (the run row is locked while checking).
-- 4. Audit action payroll_run.hold_released.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('payroll_run.hold_released');

-- Whether the employee has a primary bank account: for the release check, to approvers,
-- without revealing any account detail.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_release_has_bank(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.bound_user_all_scope('payroll.runs.approve') AND EXISTS (
    SELECT 1 FROM public.employee_bank_accounts b
     WHERE b.tenant_id = app.current_tenant_id() AND b.employee_id = p_employee AND b.is_primary)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_release_has_bank(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_release_has_bank(uuid) TO acube_app;

CREATE TABLE payroll_hold_releases (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  run_id      uuid NOT NULL,
  employee_id uuid NOT NULL,
  reason      text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  released_by uuid NOT NULL DEFAULT app.current_user_id(),
  released_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, run_id, employee_id),
  FOREIGN KEY (tenant_id, run_id, employee_id) REFERENCES payroll_run_lines (tenant_id, run_id, employee_id),
  FOREIGN KEY (tenant_id, released_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE payroll_hold_releases IS 'A held salary released after approval, paid in a later bank advice batch (IMP-090).';
SELECT app.apply_tenant_policy('payroll_hold_releases');
CREATE TRIGGER payroll_hold_releases_append_only BEFORE UPDATE OR DELETE ON payroll_hold_releases FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER payroll_hold_releases_no_truncate BEFORE TRUNCATE ON payroll_hold_releases FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE INSERT, UPDATE, DELETE ON payroll_hold_releases FROM acube_app;
GRANT SELECT ON payroll_hold_releases TO acube_app;
GRANT INSERT (tenant_id, run_id, employee_id, reason) ON payroll_hold_releases TO acube_app;

CREATE POLICY payroll_hold_releases_select ON payroll_hold_releases AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_hold_releases_insert ON payroll_hold_releases AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.approve')
              AND NOT app.bound_user_is_employee(employee_id)
              AND EXISTS (SELECT 1 FROM public.payroll_run_lines l
                            JOIN public.payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
                           WHERE l.tenant_id = payroll_hold_releases.tenant_id AND l.run_id = payroll_hold_releases.run_id
                             AND l.employee_id = payroll_hold_releases.employee_id AND l.held AND l.net > 0
                             AND r.status IN ('approved', 'disbursed')
                             AND r.computed_by IS DISTINCT FROM app.current_user_id())
              AND app.payroll_release_has_bank(employee_id));

-- Batches of one run's bank advice.
ALTER TABLE payroll_bank_advices DROP CONSTRAINT payroll_bank_advices_tenant_id_run_id_key;
ALTER TABLE payroll_bank_advices ADD COLUMN sequence smallint NOT NULL DEFAULT 1 CHECK (sequence >= 1);
ALTER TABLE payroll_bank_advices ADD CONSTRAINT payroll_bank_advices_run_sequence_key UNIQUE (tenant_id, run_id, sequence);
COMMENT ON TABLE payroll_bank_advices IS 'A payment batch of an approved payroll run: batch 1 from its first export, later ones for salaries released since (IMP-088, IMP-090).';
GRANT INSERT (sequence) ON payroll_bank_advices TO acube_app;
-- A later batch follows the one before it (a trigger: a policy cannot read its own table).
-- +goose StatementBegin
CREATE FUNCTION app.payroll_bank_advice_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.sequence > 1 AND NOT EXISTS (SELECT 1 FROM public.payroll_bank_advices p
                                       WHERE p.tenant_id = NEW.tenant_id AND p.run_id = NEW.run_id AND p.sequence = NEW.sequence - 1) THEN
    RAISE EXCEPTION 'bank advice batch % of run % does not follow an earlier batch', NEW.sequence, NEW.run_id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_bank_advice_order() FROM PUBLIC;
CREATE TRIGGER payroll_bank_advices_order BEFORE INSERT ON payroll_bank_advices FOR EACH ROW EXECUTE FUNCTION app.payroll_bank_advice_order();

-- +goose StatementBegin
CREATE FUNCTION app.payroll_bank_payment_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_run uuid;
  l record;
BEGIN
  SELECT a.run_id INTO v_run FROM public.payroll_bank_advices a WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.advice_id;
  -- One check at a time per run, so two batches cannot both pay someone.
  PERFORM 1 FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = v_run FOR UPDATE;
  SELECT x.net, x.held, x.error INTO l FROM public.payroll_run_lines x
   WHERE x.tenant_id = NEW.tenant_id AND x.run_id = v_run AND x.employee_id = NEW.employee_id;
  IF NOT FOUND OR l.error IS NOT DISTINCT FROM 'no_salary' OR l.net <> NEW.amount THEN
    RAISE EXCEPTION 'a bank payment is the net pay of the employee''s line in the run' USING ERRCODE = '23514';
  END IF;
  IF l.held AND NOT EXISTS (SELECT 1 FROM public.payroll_hold_releases h
                             WHERE h.tenant_id = NEW.tenant_id AND h.run_id = v_run AND h.employee_id = NEW.employee_id) THEN
    RAISE EXCEPTION 'a held salary is paid only once released' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_bank_advice_payments p
               JOIN public.payroll_bank_advices a ON a.tenant_id = p.tenant_id AND a.id = p.advice_id
              WHERE p.tenant_id = NEW.tenant_id AND a.run_id = v_run AND p.employee_id = NEW.employee_id
                AND p.advice_id <> NEW.advice_id) THEN
    RAISE EXCEPTION 'an employee is paid once in a payroll run' USING ERRCODE = '23505';
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_bank_payment_check() FROM PUBLIC;
CREATE TRIGGER payroll_bank_advice_payments_check AFTER INSERT ON payroll_bank_advice_payments
  FOR EACH ROW EXECUTE FUNCTION app.payroll_bank_payment_check();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00033 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER payroll_bank_advice_payments_check ON payroll_bank_advice_payments;
DROP FUNCTION app.payroll_bank_payment_check();
DROP TRIGGER payroll_bank_advices_order ON payroll_bank_advices;
DROP FUNCTION app.payroll_bank_advice_order();
ALTER TABLE payroll_bank_advices DROP CONSTRAINT payroll_bank_advices_run_sequence_key;
ALTER TABLE payroll_bank_advices DROP COLUMN sequence;
ALTER TABLE payroll_bank_advices ADD CONSTRAINT payroll_bank_advices_tenant_id_run_id_key UNIQUE (tenant_id, run_id);
COMMENT ON TABLE payroll_bank_advices IS 'The one payment batch of an approved payroll run, fixed by its first export (IMP-088).';
DROP TABLE payroll_hold_releases;
DROP FUNCTION app.payroll_release_has_bank(uuid);
DELETE FROM app.application_audit_actions WHERE action = 'payroll_run.hold_released';
