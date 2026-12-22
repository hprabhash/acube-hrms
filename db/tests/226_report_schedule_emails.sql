-- Migration 00208 (Z-40e1; owner decision D-30 (1), (2)): a schedule may choose a file to attach
-- (csv, xlsx or pdf, or none); the company's switch for attachments is off by default and is part of
-- the notifications policy area (versioned and lockable with it); app.saved_report_period resolves a
-- saved period on a day as the application does. Red first: before 00208 none of these exist.
-- The notice's title and link are in 110. Synthetic data only.
\i db/tests/_assertions.sql

-- 1. Periods, on 15 Feb 2027 (financial year from 1 April 2026) and on 1 Apr 2026.
SELECT pg_temp.assert_eq((SELECT string_agg(p || '=' || x.from_date || '..' || x.to_date, ' ' ORDER BY o)
  FROM unnest(ARRAY['this_month', 'last_month', 'this_quarter', 'last_quarter', 'this_financial_year', 'last_financial_year']) WITH ORDINALITY u(p, o),
       app.saved_report_period(p, NULL, NULL, '2027-02-15') x),
  'this_month=2027-02-01..2027-02-15 last_month=2027-01-01..2027-01-31 this_quarter=2027-01-01..2027-02-15 last_quarter=2026-10-01..2026-12-31 '
  || 'this_financial_year=2026-04-01..2027-02-15 last_financial_year=2025-04-01..2026-03-31', 'each period on 15 Feb 2027');
SELECT pg_temp.assert_eq((SELECT x.from_date || '..' || x.to_date FROM app.saved_report_period('this_financial_year', NULL, NULL, '2026-04-01') x),
  '2026-04-01..2026-04-01', 'a financial year starts on 1 April');
SELECT pg_temp.assert_eq((SELECT x.from_date || '..' || x.to_date FROM app.saved_report_period('last_financial_year', NULL, NULL, '2026-03-31') x),
  '2024-04-01..2025-03-31', 'the day before it, last year is two back');
SELECT pg_temp.assert_eq((SELECT x.from_date || '..' || x.to_date FROM app.saved_report_period('fixed_dates', '2026-01-05', '2026-02-10', '2027-02-15') x),
  '2026-01-05..2026-02-10', 'fixed dates are as saved');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.saved_report_period(text, date, date, date)', 'EXECUTE')::text, 'false',
  'the job''s own helper');

-- 2. The columns: the file is csv, xlsx or pdf; the switch is off by default.
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.report_schedules'::regclass
  AND pg_get_constraintdef(c.oid) LIKE '%attach_format%'), 'CHECK ((attach_format = ANY (ARRAY[''csv''::text, ''xlsx''::text, ''pdf''::text])))', 'three file types');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', is_nullable, column_default) FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'report_schedules' AND column_name = 'attach_format'), 'YES', 'none (a link only) without a choice');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', is_nullable, column_default) FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'notification_settings' AND column_name = 'report_attachments'), 'NO false', 'off by default');

-- 3. The switch is part of the notifications policy area: versioned and lockable with it.
SELECT pg_temp.assert_eq((SELECT store_table FROM app.policy_setting_areas WHERE key = 'notifications'), 'notification_settings', 'the area''s store');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM pg_trigger WHERE tgrelid = 'public.notification_settings'::regclass
  AND tgname IN ('zz_policy_setting_version', 'a_policy_setting_lock')), '2', 'versioned and lock-guarded');

-- 4. Any user of the company may ask whether attachments are allowed.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', has_function_privilege('acube_app', 'app.report_attachments_on()', 'EXECUTE'),
  (SELECT prosecdef FROM pg_proc WHERE oid = 'app.report_attachments_on()'::regprocedure))), 't t', 'a definer for the company''s users');
SELECT pg_temp.assert_eq(app.report_attachments_on()::text, 'false', 'false without a bound user');

SELECT 'report schedule emails (226) passed' AS result;
