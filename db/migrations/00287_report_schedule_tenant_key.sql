-- 00287: payroll_report_schedules gains the unique (tenant_id, id) key every tenant table carries
-- (db test 01, schema rules), which 00278 left out. No row changes: id is already the primary key.

-- +goose Up
ALTER TABLE payroll_report_schedules ADD CONSTRAINT payroll_report_schedules_tenant_id_id_key UNIQUE (tenant_id, id);

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00287 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE payroll_report_schedules DROP CONSTRAINT payroll_report_schedules_tenant_id_id_key;
