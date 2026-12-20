-- Migration 00134 (Z-23b, KL-101 part; owner decision D-16 (1), 2026-12-20): late unpaid leave.
-- Unpaid leave approved, or cancelled, after a month's run is approved is charged, or refunded, in a
-- later monthly run as its own payslip line (package payrun prices it; IMP-253).
--   1. payroll_run_leave_adjustments: each person's adjustment for each earlier month in a monthly
--      run, below zero when charged, with its taxable, PF-wage and excluded parts of the same sign
--      and within it, and the month's adjustments already approved when computed (prior). Kept to
--      monthly runs and earlier months; written only by computing, like arrears (00036).
--   2. Approval refuses an adjustment another run has made for the person and month since.
--   3. payroll_run_lines.leave_adjustment, the total in gross; LOP_ADJ, the payslip line, is the only
--      earning that may be below zero. 00036's checks (arrears and reimbursements within gross less
--      one-time pay) keep the regular pay left after a charge at zero or above.

-- +goose Up
CREATE TABLE payroll_run_leave_adjustments (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  run_id      uuid NOT NULL,
  employee_id uuid NOT NULL,
  for_period  date NOT NULL CHECK (extract(day FROM for_period) = 1),
  tenths      integer NOT NULL CHECK (tenths BETWEEN -310 AND 310),
  amount      numeric(12, 2) NOT NULL CHECK (amount <> 0),
  taxable     numeric(12, 2) NOT NULL,
  wages       numeric(12, 2) NOT NULL,
  excluded    numeric(12, 2) NOT NULL,
  prior       numeric(12, 2) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, run_id, employee_id, for_period),
  -- The parts have the amount's sign and are within it.
  CHECK (sign(amount) * taxable BETWEEN 0 AND abs(amount)),
  CHECK (sign(amount) * wages >= 0 AND sign(amount) * excluded >= 0 AND sign(amount) * (wages + excluded) <= abs(amount)),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE payroll_run_leave_adjustments IS 'Late unpaid leave a monthly run charges (below zero) or refunds one employee for one earlier month (Z-23b, D-16 (1)).';
CREATE INDEX payroll_run_leave_adjustments_month_idx ON payroll_run_leave_adjustments (tenant_id, employee_id, for_period);
SELECT app.apply_tenant_policy('payroll_run_leave_adjustments');

-- +goose StatementBegin
CREATE FUNCTION app.payroll_leave_adjustment_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS DISTINCT FROM 'regular' THEN
    RAISE EXCEPTION 'late unpaid leave is adjusted in the monthly run' USING ERRCODE = '23514';
  END IF;
  IF NEW.for_period >= v_period THEN
    RAISE EXCEPTION 'late unpaid leave is for a month before the run''s' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_leave_adjustment_row() FROM PUBLIC;
CREATE TRIGGER payroll_run_leave_adjustments_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_leave_adjustments
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_leave_adjustments_row BEFORE INSERT ON payroll_run_leave_adjustments
  FOR EACH ROW EXECUTE FUNCTION app.payroll_leave_adjustment_row();

-- Approval: every adjustment must still match what other approved or paid runs have adjusted for
-- that person and month; the same company lock as arrears serialises the approvals.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_leave_adjustments_unchanged() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND EXISTS (SELECT 1 FROM public.payroll_run_leave_adjustments a WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id) THEN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'approve a payroll run with late unpaid leave under READ COMMITTED' USING ERRCODE = '25001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || NEW.tenant_id::text, 0));
    IF EXISTS (SELECT 1 FROM public.payroll_run_leave_adjustments a
                WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id
                  AND a.prior <> coalesce((SELECT sum(o.amount) FROM public.payroll_run_leave_adjustments o
                                             JOIN public.payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
                                            WHERE o.tenant_id = a.tenant_id AND o.employee_id = a.employee_id
                                              AND o.for_period = a.for_period AND o.run_id <> a.run_id
                                              AND p.status IN ('approved', 'disbursed')), 0)) THEN
      RAISE EXCEPTION 'payroll run % adjusts late unpaid leave that another run has adjusted since it was computed', NEW.id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_leave_adjustments_unchanged() FROM PUBLIC;
CREATE TRIGGER payroll_runs_leave_adjustments_unchanged BEFORE UPDATE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_leave_adjustments_unchanged();

REVOKE INSERT, UPDATE, DELETE ON payroll_run_leave_adjustments FROM acube_app;
GRANT SELECT ON payroll_run_leave_adjustments TO acube_app;
GRANT INSERT (tenant_id, run_id, employee_id, for_period, tenths, amount, taxable, wages, excluded, prior)
  ON payroll_run_leave_adjustments TO acube_app;
GRANT DELETE ON payroll_run_leave_adjustments TO acube_app;
-- Like the run's arrears: viewers, managers and approvers read; managers write, by computing.
CREATE POLICY payroll_run_leave_adjustments_select ON payroll_run_leave_adjustments AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_run_leave_adjustments_insert ON payroll_run_leave_adjustments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_leave_adjustments_delete ON payroll_run_leave_adjustments AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));

ALTER TABLE payroll_run_lines ADD COLUMN leave_adjustment numeric(12, 2) NOT NULL DEFAULT 0;
GRANT INSERT (leave_adjustment) ON payroll_run_lines TO acube_app;
COMMENT ON COLUMN payroll_run_lines.leave_adjustment IS 'Late unpaid leave of earlier months in gross, below zero when charged (Z-23b).';

ALTER TABLE payroll_run_line_items DROP CONSTRAINT payroll_run_line_items_amount_check;
ALTER TABLE payroll_run_line_items ADD CONSTRAINT payroll_run_line_items_amount_check
  CHECK (amount >= 0 OR (code = 'LOP_ADJ' AND kind = 'earning'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00134 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM payroll_run_line_items WHERE amount < 0;
ALTER TABLE payroll_run_line_items DROP CONSTRAINT payroll_run_line_items_amount_check;
ALTER TABLE payroll_run_line_items ADD CONSTRAINT payroll_run_line_items_amount_check CHECK (amount >= 0);
ALTER TABLE payroll_run_lines DROP COLUMN leave_adjustment;
DROP TRIGGER payroll_runs_leave_adjustments_unchanged ON payroll_runs;
DROP FUNCTION app.payroll_leave_adjustments_unchanged();
DROP TABLE payroll_run_leave_adjustments;
DROP FUNCTION app.payroll_leave_adjustment_row();
