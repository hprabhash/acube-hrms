-- +goose Up
-- Z-43b (owner decisions D-37 and D-28 (1); IMP-353): the bank account import's audit action. Each
-- account is added by the API as HR's single add is (sealed number, last four in clear, not
-- verified) and audited as employee.bank_account_added; the import as a whole is audited as
-- employee.bank_accounts_imported with its row count. No new table or function.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
INSERT INTO app.application_audit_actions (action) VALUES ('employee.bank_accounts_imported');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00218 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'employee.bank_accounts_imported';
