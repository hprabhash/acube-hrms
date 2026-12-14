-- Migration 00036 (IMP-093, PAY-005): arrears from back-dated salary revisions. Provisional
-- defaults under the owner's 2026-12-13 decision to go with recommended defaults
-- (BUSINESS_RULE_DECISIONS.md, "Arrears from back-dated revisions").
--
-- 1. payroll_run_arrears: what a monthly run pays one person for one earlier month, with the
--    revision paid now and the one the month was paid from, the taxable and PF-wage parts, and
--    the arrears for that month already paid when it was worked out (prior). A trigger fills
--    the revision's effective date and when it was recorded (so run viewers, who read no
--    salaries, can see them), and refuses a row for an off-cycle run, for a month not before
--    the run's, or with a revision that is not the person's.
-- 2. Approving a run whose arrears assumed a different amount already paid for a person and
--    month (another run paid them since) is refused: nothing is paid twice.
-- 3. payroll_run_lines gains arrears_earnings, the line's arrears in gross, so the comparison
--    with the month before has an arrears category.

-- +goose Up
CREATE TABLE payroll_run_arrears (
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  run_id         uuid NOT NULL,
  employee_id    uuid NOT NULL,
  for_period     date NOT NULL CHECK (extract(day FROM for_period) = 1),
  salary_id      uuid NOT NULL,
  paid_salary_id uuid,
  effective_from date NOT NULL,
  recorded_at    timestamptz NOT NULL,
  amount         numeric(12, 2) NOT NULL CHECK (amount > 0),
  taxable        numeric(12, 2) NOT NULL CHECK (taxable >= 0 AND taxable <= amount),
  wages          numeric(12, 2) NOT NULL CHECK (wages >= 0),
  excluded       numeric(12, 2) NOT NULL CHECK (excluded >= 0 AND wages + excluded <= amount),
  prior          numeric(12, 2) NOT NULL DEFAULT 0 CHECK (prior >= 0),
  PRIMARY KEY (tenant_id, run_id, employee_id, for_period),
  CHECK (paid_salary_id IS DISTINCT FROM salary_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries (tenant_id, id),
  FOREIGN KEY (tenant_id, paid_salary_id) REFERENCES employee_salaries (tenant_id, id)
);
COMMENT ON TABLE payroll_run_arrears IS 'Arrears a monthly run pays one employee for one earlier month (IMP-093).';
CREATE INDEX payroll_run_arrears_month_idx ON payroll_run_arrears (tenant_id, employee_id, for_period);
SELECT app.apply_tenant_policy('payroll_run_arrears');

-- +goose StatementBegin
CREATE FUNCTION app.payroll_arrears_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS DISTINCT FROM 'regular' THEN
    RAISE EXCEPTION 'arrears are paid in the monthly run' USING ERRCODE = '23514';
  END IF;
  IF NEW.for_period >= v_period THEN
    RAISE EXCEPTION 'arrears are for a month before the run''s' USING ERRCODE = '23514';
  END IF;
  SELECT s.effective_from, s.created_at INTO NEW.effective_from, NEW.recorded_at FROM public.employee_salaries s
   WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.salary_id AND s.employee_id = NEW.employee_id;
  IF NEW.effective_from IS NULL OR NEW.effective_from >= (NEW.for_period + interval '1 month')::date
     OR (NEW.paid_salary_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employee_salaries s
          WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.paid_salary_id AND s.employee_id = NEW.employee_id)) THEN
    RAISE EXCEPTION 'arrears come from the employee''s own revision in force for the month' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_arrears_row() FROM PUBLIC;
CREATE TRIGGER payroll_run_arrears_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_arrears FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_arrears_row BEFORE INSERT ON payroll_run_arrears FOR EACH ROW EXECUTE FUNCTION app.payroll_arrears_row();

-- Approval: every arrears row must still match what other approved or paid runs have paid for
-- that person and month. A transaction lock per company serialises approvals with arrears.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_arrears_unchanged() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND EXISTS (SELECT 1 FROM public.payroll_run_arrears a WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id) THEN
    -- The check below must read what was committed while this waited for the lock: under
    -- READ COMMITTED each statement takes a fresh snapshot; a transaction-wide snapshot
    -- (REPEATABLE READ or SERIALIZABLE) could miss another approval, so it is refused.
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'approve a payroll run with arrears under READ COMMITTED' USING ERRCODE = '25001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || NEW.tenant_id::text, 0));
    IF EXISTS (SELECT 1 FROM public.payroll_run_arrears a
                WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id
                  AND a.prior <> coalesce((SELECT sum(o.amount) FROM public.payroll_run_arrears o
                                             JOIN public.payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
                                            WHERE o.tenant_id = a.tenant_id AND o.employee_id = a.employee_id
                                              AND o.for_period = a.for_period AND o.run_id <> a.run_id
                                              AND p.status IN ('approved', 'disbursed')), 0)) THEN
      RAISE EXCEPTION 'payroll run % pays arrears that another run has paid since it was computed', NEW.id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_arrears_unchanged() FROM PUBLIC;
CREATE TRIGGER payroll_runs_arrears_unchanged BEFORE UPDATE ON payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_arrears_unchanged();

REVOKE INSERT, UPDATE, DELETE ON payroll_run_arrears FROM acube_app;
GRANT SELECT ON payroll_run_arrears TO acube_app;
GRANT INSERT (tenant_id, run_id, employee_id, for_period, salary_id, paid_salary_id, amount, taxable, wages, excluded, prior)
  ON payroll_run_arrears TO acube_app;
GRANT DELETE ON payroll_run_arrears TO acube_app;
-- Like the run's lines: viewers, managers and approvers read; managers write, by computing
-- (which writes every line, the computing manager's own included).
CREATE POLICY payroll_run_arrears_select ON payroll_run_arrears AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_run_arrears_insert ON payroll_run_arrears AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_arrears_delete ON payroll_run_arrears AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));

ALTER TABLE payroll_run_lines ADD COLUMN arrears_earnings numeric(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE payroll_run_lines ADD CONSTRAINT payroll_run_lines_arrears_earnings_check
  CHECK (arrears_earnings >= 0 AND arrears_earnings <= gross - variable_earnings);
GRANT INSERT (arrears_earnings) ON payroll_run_lines TO acube_app;
COMMENT ON COLUMN payroll_run_lines.arrears_earnings IS 'Arrears for earlier months, included in gross (IMP-093).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00036 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_arrears_earnings_check;
ALTER TABLE payroll_run_lines DROP COLUMN arrears_earnings;
DROP TRIGGER payroll_runs_arrears_unchanged ON payroll_runs;
DROP FUNCTION app.payroll_arrears_unchanged();
DROP TABLE payroll_run_arrears;
DROP FUNCTION app.payroll_arrears_row();
