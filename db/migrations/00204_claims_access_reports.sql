-- +goose Up
-- Z-40b2 (owner decision D-24 (5), (6); KL-96): two more reports may be saved, shared and scheduled:
-- claims and advances (claims_advances), read by all-branch payroll salary readers only, and the
-- access review (access_review), read by those who view roles and sign-in accounts. Each reads tables
-- its readers can already read; no new function is needed.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.
ALTER TABLE saved_reports DROP CONSTRAINT saved_reports_report_key_check;
ALTER TABLE saved_reports ADD CONSTRAINT saved_reports_report_key_check
  CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets', 'billable_expenses', 'utilisation', 'assets', 'helpdesk',
                        'claims_advances', 'access_review'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00204 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM saved_reports WHERE report_key IN ('claims_advances', 'access_review');
ALTER TABLE saved_reports DROP CONSTRAINT saved_reports_report_key_check;
ALTER TABLE saved_reports ADD CONSTRAINT saved_reports_report_key_check
  CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets', 'billable_expenses', 'utilisation', 'assets', 'helpdesk'));
