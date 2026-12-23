-- +goose Up
-- Migration 00229 (Z-52c; KL-121; IMP-371): the project dashboard and planner area (00071) had no
-- screen, so its settings could be changed only through the API. Projects › Settings now edits them
-- (both cards share the one project_settings record), and the area names that screen so Admin ›
-- Policy settings links to it as it does for every other area.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
UPDATE app.policy_setting_areas SET screen_path = '/projects/settings' WHERE key = 'projects';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00229 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
UPDATE app.policy_setting_areas SET screen_path = NULL WHERE key = 'projects';
