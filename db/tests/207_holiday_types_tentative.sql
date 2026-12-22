-- Migration 00189 (Z-35a; owner decision D-25 (1), (3), (4), (5)): holiday types, tentative dates
-- confirmed or moved by HR with a leave recount, copying last year, branches per holiday. Red first.
-- Behaviour is tested in TestHolidayTypesTentative. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'holidays'::regclass AND conname = 'holidays_holiday_type_check'),
  'CHECK ((holiday_type = ANY (ARRAY[''national''::text, ''festival''::text, ''regional''::text, ''company''::text])))', 'four holiday types');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'holidays' AND column_name = 'holiday_type'), '''company''::text', 'labelled company by default');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'holidays' AND column_name = 'tentative'), 'false', 'confirmed by default');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'holidays', 'tentative', 'UPDATE'), true, 'a draft holiday is marked tentative');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'holidays', 'holiday_type', 'INSERT'), true, 'a holiday is typed');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.settle_tentative_holiday(uuid, date)', 'EXECUTE'), true, 'a session confirms or moves');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.settle_tentative_holiday(uuid, date)', 'EXECUTE'), false, 'not the platform');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE oid = 'app.settle_tentative_holiday(uuid, date)'::regprocedure), true, 'it writes a published calendar');
SELECT pg_temp.assert_eq(position('holidays.calendar.manage' IN pg_get_functiondef('app.settle_tentative_holiday(uuid, date)'::regprocedure)) > 0, true, 'only a calendar manager');
SELECT pg_temp.assert_eq(position('app.recount_leave' IN pg_get_functiondef('app.settle_tentative_holiday(uuid, date)'::regprocedure)) > 0, true, 'a move recounts leave (D-20 (4))');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.database_audit_actions WHERE action IN ('holiday.confirmed', 'holiday.moved')), 2, 'a confirm or a move is audited by the database');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'holiday_calendar.copied'), 1, 'a copy is audited');
SELECT pg_temp.assert_eq((SELECT title FROM app.notification_types WHERE notification_type = 'holiday.moved'), 'A holiday moved to {date}', 'people are told of a move');
