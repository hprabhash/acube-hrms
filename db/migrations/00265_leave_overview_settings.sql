-- +goose Up
-- UX-A-035 and UX-A-033 (owner decisions D-78 (2) and (8), 2026-12-27), editable in leave settings:
-- the HR dashboard warns when this share (percent) or more of a branch's active people are on
-- approved leave on one day; leave within a stretch of this many consecutive days or more counts
-- as long leave.
ALTER TABLE leave_settings
  ADD COLUMN crowd_warn_percent smallint NOT NULL DEFAULT 25 CONSTRAINT leave_settings_crowd_warn_percent_check CHECK (crowd_warn_percent BETWEEN 1 AND 100),
  ADD COLUMN long_leave_days smallint NOT NULL DEFAULT 30 CONSTRAINT leave_settings_long_leave_days_check CHECK (long_leave_days BETWEEN 2 AND 365);
COMMENT ON COLUMN leave_settings.crowd_warn_percent IS 'D-78 (2): warn when this share of a branch is on approved leave on one day.';
COMMENT ON COLUMN leave_settings.long_leave_days IS 'D-78 (8): leave within a stretch of this many consecutive days counts as long leave.';
GRANT UPDATE (crowd_warn_percent, long_leave_days) ON leave_settings TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00265 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE leave_settings DROP COLUMN crowd_warn_percent, DROP COLUMN long_leave_days;
