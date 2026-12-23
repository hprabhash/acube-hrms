-- +goose Up
-- Migration 00230 (Z-52d; KL-121; IMP-373): the onboarding area (00071) pointed at the pipeline,
-- /hr/onboarding, which only read its settings; nothing in the UI could change them. Onboarding ›
-- Settings now edits the template, agenda, thresholds and joining status, and the area names that
-- screen so Admin › Policy settings links to it.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
UPDATE app.policy_setting_areas SET screen_path = '/hr/onboarding/settings' WHERE key = 'onboarding';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00230 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
UPDATE app.policy_setting_areas SET screen_path = '/hr/onboarding' WHERE key = 'onboarding';
