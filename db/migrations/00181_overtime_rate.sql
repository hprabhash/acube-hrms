-- +goose Up
-- Z-32g3 (owner decision D-22b (5), last part): overtime is paid through payroll at twice the rate
-- (OSH Code s.27; Code on Wages s.14), the hourly rate being the month's "wages" (basic, DA and
-- retaining allowance with the 50% add-back) divided by 26 days (OSH Central Rules r.69(3)) and the
-- normal daily hours (8). Research ATTENDANCE_SHIFTS_RESEARCH_2026-12-15 section 2.2; provisional
-- defaults for the adviser (D-10), editable, versioned and lockable with the attendance settings.
ALTER TABLE attendance_settings
  ADD COLUMN overtime_rate_percent integer NOT NULL DEFAULT 200 CHECK (overtime_rate_percent BETWEEN 100 AND 400),
  ADD COLUMN overtime_day_divisor integer NOT NULL DEFAULT 26 CHECK (overtime_day_divisor BETWEEN 20 AND 31),
  ADD COLUMN overtime_daily_minutes integer NOT NULL DEFAULT 480 CHECK (overtime_daily_minutes BETWEEN 360 AND 720);
COMMENT ON COLUMN attendance_settings.overtime_rate_percent IS 'Z-32g3 (D-22b (5)): approved overtime is paid at this percent of the ordinary hourly rate; 200 (twice, OSH Code s.27) by default.';
COMMENT ON COLUMN attendance_settings.overtime_day_divisor IS 'Z-32g3: the ordinary daily rate is the month''s wages divided by this; 26 (OSH Central Rules r.69(3)) by default.';
COMMENT ON COLUMN attendance_settings.overtime_daily_minutes IS 'Z-32g3: the ordinary hourly rate is the daily rate divided by these normal daily hours; 8 hours by default.';
GRANT UPDATE (overtime_rate_percent, overtime_day_divisor, overtime_daily_minutes) ON attendance_settings TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00181 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE UPDATE (overtime_rate_percent, overtime_day_divisor, overtime_daily_minutes) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP COLUMN overtime_rate_percent, DROP COLUMN overtime_day_divisor, DROP COLUMN overtime_daily_minutes;
