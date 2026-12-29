-- Migration 00265 (UX-A-035, UX-A-033; D-78 (2) and (8)): leave settings keep the share of a branch
-- on leave in one day that warns HR (25% by default, 1-100) and the stretch of days that counts as
-- long leave (30 by default, 2-365); HR changes both with the weekly off days. Red first. Synthetic data.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', column_name, data_type, is_nullable, column_default), '; ' ORDER BY column_name)
                            FROM information_schema.columns WHERE table_name = 'leave_settings' AND column_name IN ('crowd_warn_percent', 'long_leave_days')),
  'crowd_warn_percent smallint NO 25; long_leave_days smallint NO 30', 'two required settings with the owner''s defaults');
SELECT pg_temp.assert_eq(concat_ws(' ', has_column_privilege('acube_app', 'leave_settings', 'crowd_warn_percent', 'UPDATE'),
                                        has_column_privilege('acube_app', 'leave_settings', 'long_leave_days', 'UPDATE'),
                                        has_column_privilege('acube_app', 'leave_settings', 'crowd_warn_percent', 'INSERT')),
  't t f', 'the application changes them and never inserts a settings row');
SELECT pg_temp.assert_eq((SELECT string_agg(pg_get_constraintdef(oid), '; ' ORDER BY conname) FROM pg_constraint
                           WHERE conname IN ('leave_settings_crowd_warn_percent_check', 'leave_settings_long_leave_days_check')),
  'CHECK (((crowd_warn_percent >= 1) AND (crowd_warn_percent <= 100))); CHECK (((long_leave_days >= 2) AND (long_leave_days <= 365)))',
  'within their ranges');
