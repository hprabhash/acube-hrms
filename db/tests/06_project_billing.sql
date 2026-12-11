-- BR-PRJ-001 (owner, 2026-12-05): projects and individual assignments are billable
-- or not; billable assignments carry effective-dated hourly rates, kept apart from
-- ordinary project data so only users with billing permissions see them.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.

INSERT INTO clients (id, tenant_id, code, name) VALUES
  ('00000000-0000-7000-8000-0000000000a7', '00000000-0000-7000-8000-00000000000a', 'CL1', 'Client one'),
  ('00000000-0000-7000-8000-0000000000b7', '00000000-0000-7000-8000-00000000000b', 'CL1', 'Client B');

-- New projects default to not billable (owner, 2026-12-05); assignments must state it.
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date)
  VALUES ('00000000-0000-7000-8000-0000000000a6', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a7', 'P0', 'P', '2026-05-01');
SELECT pg_temp.assert_eq((SELECT billable FROM projects WHERE id = '00000000-0000-7000-8000-0000000000a6'), false, 'new project default billable');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable) VALUES
  ('00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a7', 'P1', 'P', '2026-05-01', true),
  ('00000000-0000-7000-8000-0000000000b8', '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b7', 'P1', 'P', '2026-05-01', true);
SELECT pg_temp.assert_fails(
  $$INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-0000000000a5', '2026-05-01', 50)$$,
  '23502', 'assignment without a billable value');
INSERT INTO project_assignments (id, tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
  ('00000000-0000-7000-8000-0000000000a9', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-0000000000a5', '2026-05-01', 50, true),
  ('00000000-0000-7000-8000-0000000000b9', '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b8', '00000000-0000-7000-8000-0000000000b5', '2026-05-01', 50, true);

-- Rates: positive, exact, ISO currency, dated, no overlap per assignment.
INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, effective_to, hourly_rate, currency)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a9', '2026-05-01', '2026-10-01', 1500.00, 'INR');
SELECT pg_temp.assert_fails(
  $$INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a9', '2026-09-01', 1800, 'INR')$$,
  '23P01', 'overlapping rate periods');
INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a9', '2026-10-01', 1800, 'INR');
SELECT pg_temp.assert_fails(
  $$INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, effective_to, hourly_rate, currency)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a9', '2026-01-01', '2026-02-01', 0, 'INR')$$,
  '23514', 'zero rate');
SELECT pg_temp.assert_fails(
  $$INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, effective_to, hourly_rate, currency)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a9', '2026-01-01', '2026-02-01', 100, 'inr')$$,
  '23514', 'lower-case currency');
SELECT pg_temp.assert_eq(
  (SELECT data_type FROM information_schema.columns WHERE table_name = 'project_assignment_rates' AND column_name = 'hourly_rate'),
  'numeric', 'hourly rate is exact numeric');

-- A tenant A rate cannot point at a tenant B assignment.
SELECT pg_temp.assert_fails(
  $$INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000b9', '2026-05-01', 100, 'INR')$$,
  '23503', 'rate for another tenant''s assignment');

-- Rates are invisible across tenants.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('b', 64))), 'bind tenant B');
SELECT pg_temp.assert_eq((SELECT count(*) FROM project_assignment_rates), 0::bigint, 'tenant B sees tenant A rates');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('a', 64))), 'bind tenant A');
-- 00022 (IMP-064): rates are read only by all-scope billing holders, so Asha now sees none
-- (db/tests/52); the owner still sees both of tenant A's.
SELECT pg_temp.assert_eq((SELECT count(*) FROM project_assignment_rates), 0::bigint, 'tenant A rates without billing permission');
COMMIT;

SELECT pg_temp.assert_eq((SELECT count(*) FROM project_assignment_rates WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'), 2::bigint, 'tenant A rates (owner)');

-- Ordinary project tables carry no money columns: rates live only in project_assignment_rates.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(table_name || '.' || column_name, ', ') FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN ('projects', 'project_assignments', 'clients')
      AND (column_name LIKE '%rate%' OR column_name LIKE '%amount%' OR column_name LIKE '%income%' OR column_name LIKE '%currency%')),
  NULL::text, 'money columns on ordinary project tables');
