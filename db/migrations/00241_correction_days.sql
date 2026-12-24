-- KL-119 (owner decision D-22b (3); IMP-388): how far back an attendance correction may go was a
-- constant in the API (60 days). It is now a company setting on Attendance > Shifts & rules: 60 days
-- by default, the owner's rule, and from 1 to 60, so a company may shorten the window but not
-- widen it past the rule. It is part of the attendance settings, so a change is versioned, audited
-- and refused while the area is locked, like every value there. Never into an approved payroll
-- month still holds, whatever the window.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
ALTER TABLE attendance_settings
  ADD COLUMN correction_days integer NOT NULL DEFAULT 60 CHECK (correction_days BETWEEN 1 AND 60);
COMMENT ON COLUMN attendance_settings.correction_days IS 'KL-119 (D-22b (3)): an attendance correction may be asked for a day at most this many days back; 60 (the owner''s rule) by default, 1 to 60.';
GRANT UPDATE (correction_days) ON attendance_settings TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00241 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE UPDATE (correction_days) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP COLUMN correction_days;
