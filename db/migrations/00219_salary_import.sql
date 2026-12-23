-- +goose Up
-- Z-43c (owner decision D-37; IMP-354): the salary import's audit action. Each revision is recorded
-- by the API as a single one is (split by its structure, never one's own) and audited as
-- employee_salary.created; the import as a whole is audited as employee_salary.imported with its
-- row count. No new table or function.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
INSERT INTO app.application_audit_actions (action) VALUES ('employee_salary.imported');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00219 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'employee_salary.imported';
