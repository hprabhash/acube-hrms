-- +goose Up
-- Z-32b (owner decision D-22b (3), (7); KL-119 part): a correction for a night shift may end the
-- next day (check_out_next_day; the day stays the shift's start date, as punches do), within 24
-- hours. Never into a month whose payroll is approved: refused when asked and when approved (API).
ALTER TABLE attendance_corrections ADD COLUMN check_out_next_day boolean NOT NULL DEFAULT false;
GRANT INSERT (check_out_next_day) ON attendance_corrections TO acube_app;
ALTER TABLE attendance_corrections DROP CONSTRAINT attendance_corrections_check,
  ADD CONSTRAINT attendance_corrections_check CHECK (CASE WHEN check_out_next_day THEN check_out < check_in ELSE check_out > check_in END);

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00175 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM attendance_corrections WHERE check_out_next_day;
REVOKE INSERT (check_out_next_day) ON attendance_corrections FROM acube_app;
ALTER TABLE attendance_corrections DROP CONSTRAINT attendance_corrections_check,
  ADD CONSTRAINT attendance_corrections_check CHECK (check_out > check_in);
ALTER TABLE attendance_corrections DROP COLUMN check_out_next_day;
