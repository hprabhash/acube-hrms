-- Migration 00165 (Z-28f; KL-157): the audit action of the Labour Welfare Fund register of a payroll run,
-- payroll_run.lwf_register_exported (a register for checking and for the state's portal; not the state's
-- prescribed return). The register itself is made by the API from the run's lines.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('payroll_run.lwf_register_exported');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00165 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'payroll_run.lwf_register_exported';
