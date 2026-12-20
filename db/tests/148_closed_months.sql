-- Migration 00126 (Z-21d; KL-178): a payroll month is closed for the payroll settings once any run of it
-- is approved or paid (regular, off-cycle or settlement), not only the regular run: an approved off-cycle
-- run charged the month's PF headroom and tax on the rules then in force. Red first: before 00126 only the
-- regular run closed it. Synthetic data only; every identifier below is made up.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT pg_temp.assert_eq(app.policy_closed_through_of(:A, 'payroll') IS NULL, true, 'nothing approved: nothing closed');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000001480c1', :A, 'closed-checker@tenant-a.example', 'Chitra Checker', 'active');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, kind, label, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001480a1', :A, '2027-01-01', '2027-01-15', 'approved', 'off_cycle', 'January bonus',
   now(), '00000000-0000-7000-8000-0000000000a1', now(), '00000000-0000-7000-8000-0000001480c1');
SELECT pg_temp.assert_eq(app.policy_closed_through_of(:A, 'payroll'), '2027-01-31'::date, 'an approved off-cycle run closes its month');
SELECT pg_temp.assert_eq(app.policy_closed_through_of(:A, 'statutory_outputs'), '2027-01-31'::date, 'for every payroll area');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, kind) VALUES
  ('00000000-0000-7000-8000-0000001480a2', :A, '2027-02-01', '2027-02-26', 'draft', 'regular');
SELECT pg_temp.assert_eq(app.policy_closed_through_of(:A, 'payroll'), '2027-01-31'::date, 'a draft run closes nothing');
SELECT pg_temp.assert_eq(app.policy_closed_through_of('00000000-0000-7000-8000-00000000000b', 'payroll') IS NULL, true,
  'another company''s runs close nothing here');
