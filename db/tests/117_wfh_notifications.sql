-- IMP-208 (KL-124): the work-from-home decision notices are in the catalogue, in the approvals
-- category, linking to /leave, with titles that carry no parameters.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', notification_type, category, link_path, email::text, mandatory::text), '; ' ORDER BY notification_type)
                            FROM app.notification_types WHERE notification_type LIKE 'wfh.%'),
  'wfh.approved approvals /leave true false; wfh.rejected approvals /leave true false', 'the two work-from-home decision notices');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type LIKE 'wfh.%' AND title ~ '[{}0-9]'), 0::bigint,
  'their titles carry no parameters or numbers');
