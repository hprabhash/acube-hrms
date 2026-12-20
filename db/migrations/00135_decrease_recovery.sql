-- Migration 00135 (Z-23c, KL-101 part; owner decision D-16 (3), 2026-12-20): a back-dated decrease
-- is recovered from later runs, at most half the net pay in any month, with the rest carried
-- forward, shown on the payslip (package payrun works it out; IMP-254).
--   1. payroll_run_arrears: a row may be below zero, what a month was paid too much, with taxable,
--      PF-wage and excluded parts of its sign and within it; prior, the sum of other approved runs'
--      rows for the month, may then be below zero too. 00036's approval check (prior unchanged)
--      applies as it is.
--   2. payroll_run_lines.decrease_recovered, the line's recoveries in gross, zero or below.
--   3. SAL_REC, the payslip line, may be below zero, as LOP_ADJ may (00134).
-- 00036's check that arrears are within gross less one-time pay, with 00134's, keeps the regular pay
-- left after charges and recoveries at zero or above.

-- +goose Up
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_amount_check;
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_check;
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_check1;
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_wages_check;
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_prior_check;
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_amount_check CHECK (amount <> 0);
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_taxable_check CHECK (sign(amount) * taxable BETWEEN 0 AND abs(amount));
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_wages_check
  CHECK (sign(amount) * wages >= 0 AND sign(amount) * excluded >= 0 AND sign(amount) * (wages + excluded) <= abs(amount));
COMMENT ON TABLE payroll_run_arrears IS 'Arrears a monthly run pays one employee for one earlier month (IMP-093), or below zero a back-dated decrease it recovers (Z-23c).';

ALTER TABLE payroll_run_lines ADD COLUMN decrease_recovered numeric(12, 2) NOT NULL DEFAULT 0 CHECK (decrease_recovered <= 0);
GRANT INSERT (decrease_recovered) ON payroll_run_lines TO acube_app;
COMMENT ON COLUMN payroll_run_lines.decrease_recovered IS 'Back-dated decreases recovered, in gross, zero or below (Z-23c).';

ALTER TABLE payroll_run_line_items DROP CONSTRAINT payroll_run_line_items_amount_check;
ALTER TABLE payroll_run_line_items ADD CONSTRAINT payroll_run_line_items_amount_check
  CHECK (amount >= 0 OR (code IN ('LOP_ADJ', 'SAL_REC') AND kind = 'earning'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00135 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM payroll_run_line_items WHERE code = 'SAL_REC';
ALTER TABLE payroll_run_line_items DROP CONSTRAINT payroll_run_line_items_amount_check;
ALTER TABLE payroll_run_line_items ADD CONSTRAINT payroll_run_line_items_amount_check
  CHECK (amount >= 0 OR (code = 'LOP_ADJ' AND kind = 'earning'));
ALTER TABLE payroll_run_lines DROP COLUMN decrease_recovered;
DELETE FROM payroll_run_arrears WHERE amount < 0 OR prior < 0;
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_amount_check;
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_taxable_check;
ALTER TABLE payroll_run_arrears DROP CONSTRAINT payroll_run_arrears_wages_check;
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_amount_check CHECK (amount > 0);
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_check CHECK (taxable >= 0 AND taxable <= amount);
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_check1 CHECK (excluded >= 0 AND wages + excluded <= amount);
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_wages_check CHECK (wages >= 0);
ALTER TABLE payroll_run_arrears ADD CONSTRAINT payroll_run_arrears_prior_check CHECK (prior >= 0);
COMMENT ON TABLE payroll_run_arrears IS 'Arrears a monthly run pays one employee for one earlier month (IMP-093).';
