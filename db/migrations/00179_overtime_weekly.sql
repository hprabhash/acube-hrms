-- +goose Up
-- Z-32g1 (owner decision D-22b (5); research 2026-12-15 section 2, provisional default): overtime is
-- counted and reported, beyond each day's state daily cap or beyond this many minutes in a week,
-- whichever gives more (OSH Code s.27). 2880 (48 hours) by default; versioned and lockable with the
-- attendance area. Counted on read (package attendance), like the marks.
ALTER TABLE attendance_settings
  ADD COLUMN overtime_weekly_minutes integer NOT NULL DEFAULT 2880 CHECK (overtime_weekly_minutes BETWEEN 600 AND 4320);
COMMENT ON COLUMN attendance_settings.overtime_weekly_minutes IS 'Z-32g1 (D-22b (5)): overtime counts the minutes in a week beyond this when more than those beyond the daily caps; 48 hours by default.';
GRANT UPDATE (overtime_weekly_minutes) ON attendance_settings TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00179 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE UPDATE (overtime_weekly_minutes) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP COLUMN overtime_weekly_minutes;
