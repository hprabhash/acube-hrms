-- Migration 00231 (Z-92a; owner decision D-42; KL-161; IMP-374): a monthly or quarterly report
-- schedule may run on the last day. Days 29 to 31 are accepted. A monthly day past the month's end
-- runs on its last day (31 is "the last day of the month"). A quarterly schedule on day 31 runs on
-- the last day of the quarter (31 March, 30 June, 30 September, 31 December); days 1 to 30 keep the
-- first month of each quarter. Red first: before 00231 a day past 28 is refused and never computed.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(concat_ws(' ',
    app.report_schedule_next('monthly', NULL, 31, '2026-12-16'), app.report_schedule_next('monthly', NULL, 31, '2027-01-01'),
    app.report_schedule_next('monthly', NULL, 31, '2027-02-01'), app.report_schedule_next('monthly', NULL, 30, '2028-02-10'),
    app.report_schedule_next('monthly', NULL, 30, '2027-04-30'), app.report_schedule_next('monthly', NULL, 29, '2027-03-01')),
  '2026-12-31 2027-01-31 2027-02-28 2028-02-29 2027-04-30 2027-03-29', 'a monthly day past the month''s end runs on its last day');
SELECT pg_temp.assert_eq(concat_ws(' ',
    app.report_schedule_next('quarterly', NULL, 31, '2026-12-16'), app.report_schedule_next('quarterly', NULL, 31, '2027-01-01'),
    app.report_schedule_next('quarterly', NULL, 31, '2027-06-30'), app.report_schedule_next('quarterly', NULL, 31, '2027-07-01'),
    app.report_schedule_next('quarterly', NULL, 5, '2026-12-16')),
  '2026-12-31 2027-03-31 2027-06-30 2027-09-30 2027-01-05', 'quarterly on day 31 is the quarter''s last day; other days are unchanged');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'report_schedules_day_of_month_check'),
  'CHECK (((day_of_month >= 1) AND (day_of_month <= 31)))', 'days 1 to 31 are stored');
