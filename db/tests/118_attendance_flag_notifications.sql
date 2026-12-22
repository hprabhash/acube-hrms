-- IMP-209 (KL-128): the attendance flag decision notices are in the catalogue, in the approvals
-- category, linking to /attendance, with only the day as a title parameter. The underscore is escaped
-- since 00177 (Z-32e) added attendance.flags_review_due, which an unescaped pattern also matched.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', notification_type, category, link_path, email::text, mandatory::text), '; ' ORDER BY notification_type)
                            FROM app.notification_types WHERE notification_type LIKE 'attendance.flag\_%'),
  'attendance.flag_confirmed approvals /attendance true false; attendance.flag_dismissed approvals /attendance true false', 'the two flag decision notices');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type LIKE 'attendance.flag\_%'
                           AND regexp_replace(title, '\{date\}', '', 'g') ~ '[{}0-9]'), 0::bigint,
  'their titles carry only the day');
