-- Migration 00136 (Z-23e, KL-101 part; owner decision D-16 (5), 2026-12-20): a month with a
-- mid-month revision shows both parts on the payslip, with dates and amounts (IMP-255). Each salary
-- part of a monthly line (00037) keeps the salary it paid, its components prorated: zero or above,
-- written once by computing; null for parts computed before this migration.

-- +goose Up
ALTER TABLE payroll_run_line_salaries ADD COLUMN amount numeric(12, 2) CHECK (amount >= 0);
GRANT INSERT (amount) ON payroll_run_line_salaries TO acube_app;
COMMENT ON COLUMN payroll_run_line_salaries.amount IS 'The salary the part paid, its components prorated; null when computed before 00136 (Z-23e).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00136 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE payroll_run_line_salaries DROP COLUMN amount;
