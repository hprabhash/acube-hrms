-- Migration 00281 (UX-D-020; owner decision D-81 (3), 2026-12-27): a salary advance is recovered over 1
-- to 3 months by default, no longer 2 to 6. Its other terms already match the decision: up to one
-- month's last net pay (advance_net_percent 100), a reason (the request's purpose), approved by
-- payroll, paid outside payroll and recovered as a deduction like a loan, one open at a time, and
-- every limit editable in Payroll settings › Loans (IMP-164).
--   1. The defaults of a new company's settings become 1 and 3.
--   2. The loans area's default source names D-81 (3).
--   3. A company still on the untouched defaults (2 to 6, never changed by a person, the area not
--      locked) moves to 1 to 3; the settings framework records the new version with that source.
--      A company that chose its own range keeps it. Requests already made keep their terms.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
-- 1.
ALTER TABLE loan_settings ALTER COLUMN advance_min_months SET DEFAULT 1, ALTER COLUMN advance_max_months SET DEFAULT 3;
COMMENT ON COLUMN loan_settings.advance_min_months IS 'The fewest months an advance is recovered over (1; D-81 (3)).';
COMMENT ON COLUMN loan_settings.advance_max_months IS 'The most months an advance is recovered over (3; D-81 (3)).';
-- 2.
UPDATE app.policy_setting_areas
   SET default_source = 'Owner decisions 2026-12-16 (item 12) and D-81 (3) 2026-12-27; provisional default (BR-LOAN-001)'
 WHERE key = 'loans';
-- 3.
UPDATE loan_settings s SET advance_min_months = 1, advance_max_months = 3
 WHERE s.advance_min_months = 2 AND s.advance_max_months = 6
   AND NOT EXISTS (SELECT 1 FROM policy_setting_versions v WHERE v.tenant_id = s.tenant_id AND v.area = 'loans' AND v.changed_by IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM policy_setting_locks l WHERE l.tenant_id = s.tenant_id AND l.area = 'loans' AND l.unlocked_at IS NULL);

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00281 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
UPDATE loan_settings s SET advance_min_months = 2, advance_max_months = 6
 WHERE s.advance_min_months = 1 AND s.advance_max_months = 3
   AND NOT EXISTS (SELECT 1 FROM policy_setting_versions v WHERE v.tenant_id = s.tenant_id AND v.area = 'loans' AND v.changed_by IS NOT NULL);
UPDATE app.policy_setting_areas SET default_source = 'Owner decision 2026-12-16 (item 12); provisional default (BR-LOAN-001)' WHERE key = 'loans';
ALTER TABLE loan_settings ALTER COLUMN advance_min_months SET DEFAULT 2, ALTER COLUMN advance_max_months SET DEFAULT 6;
COMMENT ON COLUMN loan_settings.advance_min_months IS 'The fewest months an advance is recovered over (2).';
COMMENT ON COLUMN loan_settings.advance_max_months IS 'The most months an advance is recovered over (6).';
