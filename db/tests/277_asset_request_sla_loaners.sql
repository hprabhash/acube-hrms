-- Migration 00267 (UX-E-114, UX-E-118, UX-E-119; D-78 (9), D-80 (12)): asset settings keep the
-- request SLAs (3 working days for repairs, 5 for replacements and new items); a request records
-- when it closed (the database's time, once); a repair may ask for a loaner, and IT links the
-- loaner's custody (its due date the return-by date) once. Behaviour through the API: TestAssetRequestSLA,
-- TestAssetLoaners. Red first. Synthetic data.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', column_name, data_type, is_nullable, column_default), '; ' ORDER BY column_name)
                            FROM information_schema.columns WHERE table_name = 'asset_settings' AND column_name LIKE '%sla_days'),
  'repair_sla_days smallint NO 3; replacement_sla_days smallint NO 5', 'the SLAs with the owner''s defaults');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', column_name, data_type, is_nullable, column_default), '; ' ORDER BY column_name)
                            FROM information_schema.columns WHERE table_name = 'asset_requests'
                             AND column_name IN ('closed_at', 'loaner_wanted', 'loaner_custody_id')),
  'closed_at timestamp with time zone YES; loaner_custody_id uuid YES; loaner_wanted boolean NO false',
  'when it closed, and the loaner');
SELECT pg_temp.assert_eq(concat_ws(' ',
    has_column_privilege('acube_app', 'asset_requests', 'closed_at', 'UPDATE'),
    has_column_privilege('acube_app', 'asset_requests', 'loaner_wanted', 'INSERT'),
    has_column_privilege('acube_app', 'asset_requests', 'loaner_wanted', 'UPDATE'),
    has_column_privilege('acube_app', 'asset_requests', 'loaner_custody_id', 'UPDATE'),
    has_column_privilege('acube_app', 'asset_settings', 'repair_sla_days', 'UPDATE')),
  'f t f t t', 'the database stamps the close; the requester asks once; IT links the loaner; IT sets the SLAs');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM pg_trigger WHERE tgrelid = 'asset_requests'::regclass AND tgname = 'asset_requests_close_and_loaner'), '1',
  'one trigger stamps the close and guards the loaner');
