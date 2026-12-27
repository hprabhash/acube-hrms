-- Migration 00264 (UX-E-214; D-79): each announcement keeps an icon from a fixed set, the megaphone
-- for posts made before; the application sets it on create and edit and nothing else. Red first:
-- before 00264 the column does not exist. Synthetic data.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', data_type, is_nullable, column_default) FROM information_schema.columns
                           WHERE table_name = 'announcements' AND column_name = 'icon'),
  'text NO ''megaphone''::text', 'a required icon, the megaphone by default');
SELECT pg_temp.assert_eq(concat_ws(' ', has_column_privilege('acube_app', 'announcements', 'icon', 'INSERT'),
                                        has_column_privilege('acube_app', 'announcements', 'icon', 'UPDATE')),
  't t', 'the application sets it on create and edit');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'announcements_icon_check'),
  'CHECK ((icon = ANY (ARRAY[''megaphone''::text, ''calendar''::text, ''palm''::text, ''receipt''::text, ''star''::text, ''alert''::text, ''graduation''::text, ''party''::text])))',
  'one of the eight icons');
