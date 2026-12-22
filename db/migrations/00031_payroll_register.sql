-- The salary register of a locked payroll run (PAY-010, IMP-087): reading every employee's
-- pay at once is audited under its own action, so it stands apart from looking at a run.
-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('payroll_run.register_viewed');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008; added 2026-12-22,
-- when db/scripts/check-down-guards.sh found it missing.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00031 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'payroll_run.register_viewed';