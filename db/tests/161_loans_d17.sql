-- Migration 00139 (Z-25, KL-105; owner decision D-17, 2026-12-20): the alert to those who manage
-- exits when a settlement is approved with a loan or advance still owed. The title carries no amount
-- or name. Red first: before 00139 the type does not exist. Synthetic data.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws('|', notification_type, category, title, link_path, email, mandatory, template_group)
    FROM app.notification_types WHERE notification_type = 'settlement.loan_owed'),
  'settlement.loan_owed|system|A settlement was approved with a loan balance still owed|/hr/exits|t|f|Onboarding & exit',
  'the loan-owed alert');
SELECT pg_temp.assert_eq((SELECT (title !~ '[0-9{]')::text FROM app.notification_types WHERE notification_type = 'settlement.loan_owed'),
  'true', 'with no amount and no parameter in the title');

-- The cheap-loan perquisite (D-17 (7), D-10): a rule family with its provisional default, no benchmark
-- rate until one is entered (the key left out, as for other optional values), and the run line's perquisite, never below zero.
SELECT pg_temp.assert_eq((SELECT concat_ws('|', effective_from, rule::text, tag) FROM app.statutory_rule_defaults WHERE family = 'loan_perquisite'),
  -- 00140 (Z-25d) re-seeds the default with the medical switch.
  '2026-04-01|{"threshold": "200000.00", "medicalExempt": true}|S', 'the default perquisite rule');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) ~ 'loan_perquisite' FROM pg_constraint WHERE conname = 'statutory_rule_versions_family_check')::text,
  'true', 'a company can version the family');
SELECT pg_temp.assert_eq((SELECT concat_ws('|', data_type, is_nullable, column_default) FROM information_schema.columns
    WHERE table_name = 'payroll_run_lines' AND column_name = 'loan_perquisite'),
  'numeric|NO|0', 'the run line''s perquisite');
SELECT pg_temp.assert_eq((SELECT has_column_privilege('acube_app', 'payroll_run_lines', 'loan_perquisite', 'INSERT'))::text, 'true', 'the app writes it');
