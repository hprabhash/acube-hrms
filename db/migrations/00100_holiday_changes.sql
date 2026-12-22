-- IMP-223 (KL-71, HR-015): HR corrects or removes a holiday in a draft calendar. Row-level
-- security already limits holiday changes to draft calendars and to holders of
-- holidays.calendar.manage (00012); this adds the two audit names.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('holiday.changed'), ('holiday.removed');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008; added 2026-12-22,
-- when db/scripts/check-down-guards.sh found it missing.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00100 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('holiday.changed', 'holiday.removed');
