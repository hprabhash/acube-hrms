-- Migration 00044 (IMP-102, PAY-010): audit actions for reading the payroll reports. The reports
-- read existing tables under their row-level security; nothing else changes.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('payroll_report.department_cost_viewed'),
  ('payroll_report.salary_structure_viewed'),
  ('payroll_report.year_to_date_viewed');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00044 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN
  ('payroll_report.department_cost_viewed', 'payroll_report.salary_structure_viewed', 'payroll_report.year_to_date_viewed');