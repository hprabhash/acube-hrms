-- Migration 00281 (UX-D-020; owner decision D-81 (3)): a salary advance is recovered over 1 to 3 months
-- by default. Red first: before 00281 the defaults are 2 and 6. A company on the untouched defaults
-- moves, with a version of the loans area naming the decision; a new company starts at 1 to 3. A
-- company that chose its own range keeps it (the UPDATE's conditions; the request rules are tested in
-- Go, TestLoanSettings). Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT pg_temp.assert_eq((SELECT string_agg(column_default, ' ' ORDER BY column_name) FROM information_schema.columns
  WHERE table_name = 'loan_settings' AND column_name IN ('advance_max_months', 'advance_min_months')), '3 1', 'the defaults are 1 to 3 months');
SELECT pg_temp.assert_eq((SELECT default_source FROM app.policy_setting_areas WHERE key = 'loans'),
  'Owner decisions 2026-12-16 (item 12) and D-81 (3) 2026-12-27; provisional default (BR-LOAN-001)', 'the source names the decision');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', advance_min_months, advance_max_months, advance_net_percent) FROM loan_settings WHERE tenant_id = :A),
  '1 3 100', 'an untouched company moves; up to one month''s net pay stays');
SELECT pg_temp.assert_eq((SELECT concat_ws(' | ', v.value ->> 'advance_min_months', v.value ->> 'advance_max_months', v.source, v.changed_by IS NULL)
  FROM policy_setting_versions v WHERE v.tenant_id = :A AND v.area = 'loans' ORDER BY v.version DESC LIMIT 1),
  '1 | 3 | Owner decisions 2026-12-16 (item 12) and D-81 (3) 2026-12-27; provisional default (BR-LOAN-001) | t', 'recorded as a version with the decision');
-- A new company starts at 1 to 3.
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone) VALUES ('00000000-0000-7000-8000-0000002900a1', 'New Co 290', 'new-co-290', 'NCO', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', advance_min_months, advance_max_months) FROM loan_settings WHERE tenant_id = '00000000-0000-7000-8000-0000002900a1'),
  '1 3', 'a new company');
