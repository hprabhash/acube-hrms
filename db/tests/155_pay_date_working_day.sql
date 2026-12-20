-- Migration 00133 (Z-23a, KL-139; owner decision D-16 (7)): a fixed pay day that falls on a weekly off
-- or a company-wide published holiday moves to the previous working day, by the same company calendar
-- the last-working-day rule uses; a day past a shorter month's end is first its last day, then moved.
-- The previous working day may be in the month before (paying early never breaches a wage deadline).
-- Red first: before 00133 a fixed day was kept even on a holiday. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''

INSERT INTO holiday_calendars (id, tenant_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-0000000155c1', :A, 2027, 'published', now());
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES
  (:A, '00000000-0000-7000-8000-0000000155c1', '2027-03-15', 'Company day'),
  (:A, '00000000-0000-7000-8000-0000000155c1', '2027-03-12', 'Second company day');
INSERT INTO payroll_settings (tenant_id, pay_date_rule, pay_day) VALUES (:A, 'fixed_day', 31), (:B, 'fixed_day', 31);

-- Saturday 27 and Sunday 28 February 2027 are weekly offs.
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-02-01')::text, '2027-02-26', 'fixed 31st in February: the 28th is a Sunday, so Friday the 26th');
UPDATE payroll_settings SET pay_day = 15 WHERE tenant_id IN (:A, :B);
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-02-01')::text, '2027-02-15', 'fixed 15th on a Monday: kept');
-- Monday 15 March a holiday, Friday 12 March another: back over the weekend to Thursday the 11th.
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-03-01')::text, '2027-03-11', 'a holiday on the 15th, the weekend and another holiday: Thursday the 11th');
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:B, '2027-03-01')::text, '2027-03-15', 'another company''s holidays do not move its pay day');
-- Saturday 1 May 2027: the previous working day is Friday 30 April.
UPDATE payroll_settings SET pay_day = 1 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-05-01')::text, '2027-04-30', 'fixed 1st on a Saturday: Friday 30 April');
-- A company whose week has no weekly off keeps a weekend day.
UPDATE leave_settings SET weekly_off_days = '{}' WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-05-01')::text, '2027-05-01', 'no weekly offs: Saturday the 1st is a working day');
-- The last-working-day rule is unchanged.
UPDATE leave_settings SET weekly_off_days = '{6,7}' WHERE tenant_id = :A;
UPDATE payroll_settings SET pay_date_rule = 'last_working_day' WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-07-01')::text, '2027-07-30', 'last working day: Saturday the 31st skipped');
