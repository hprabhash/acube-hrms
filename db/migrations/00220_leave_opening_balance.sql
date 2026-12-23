-- +goose Up
-- Z-43d (owner decision D-37; IMP-355): opening leave balances, imported from a CSV file. An opening
-- balance is a credit adjustment marked opening: positive days, and at most one per employee, leave
-- type and year, so importing a file twice cannot double a balance. Ordinary adjustments are
-- unchanged. The import's audit action is leave.opening_balances_imported; each credit is audited as
-- leave.balance_adjusted, as a single adjustment is.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
ALTER TABLE leave_adjustments ADD COLUMN opening boolean NOT NULL DEFAULT false;
ALTER TABLE leave_adjustments ADD CONSTRAINT leave_adjustments_opening_positive CHECK (NOT opening OR days > 0);
CREATE UNIQUE INDEX leave_adjustments_one_opening ON leave_adjustments (tenant_id, employee_id, leave_type_id, year) WHERE opening;
-- The application inserts adjustments directly, column by column (00024); the import marks its own.
GRANT INSERT (opening) ON leave_adjustments TO acube_app;
COMMENT ON COLUMN leave_adjustments.opening IS 'Z-43d (D-37): an opening balance brought in by the import; positive, one per employee, leave type and year.';
INSERT INTO app.application_audit_actions (action) VALUES ('leave.opening_balances_imported');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00220 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'leave.opening_balances_imported';
DROP INDEX leave_adjustments_one_opening;
ALTER TABLE leave_adjustments DROP CONSTRAINT leave_adjustments_opening_positive;
ALTER TABLE leave_adjustments DROP COLUMN opening;
