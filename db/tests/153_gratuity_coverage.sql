-- Migration 00131 (Z-22b, KL-103; owner decision D-10, the gratuity defaults of 2026-12-15, Q5 and
-- the rules regime): the company's gratuity settings on payroll_settings: whether Chapter V covers it
-- (on by default; switched off only with a reason, never automatically, SS Code s.1(8)), whose rules
-- apply (the Central rules or a state's), the fifth-year rule and the interest rate on late gratuity
-- (s.56(4)); and app.gratuity_peak_headcount, the most people employed on any day of the 12 months
-- before a day, for the suggestion to turn coverage on at ten (First Schedule, Chapter V).
-- Red first: before 00131 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uSet '''00000000-0000-7000-8000-0000000153a1'''
\set uRun '''00000000-0000-7000-8000-0000000153a2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSet, :A, 'cover-set@tenant-a.example', 'Payroll settings', 'active'),
  (:uRun, :A, 'cover-run@tenant-a.example', 'Payroll runs', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000153d1', :A, 'cover_set_test', 'Coverage settings test', false, false),
  ('00000000-0000-7000-8000-0000000153d2', :A, 'cover_run_test', 'Coverage runs test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000153d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000153d2', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000153e1', :A, :uSet, '00000000-0000-7000-8000-0000000153d1', true, :uSet),
  ('00000000-0000-7000-8000-0000000153e2', :A, :uRun, '00000000-0000-7000-8000-0000000153d2', true, :uSet);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSet, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRun, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(token text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set set '''5555555555555555555555555555555555555555555555555555555555555555'''
\set run '''6666666666666666666666666666666666666666666666666666666666666666'''

INSERT INTO payroll_settings (tenant_id) VALUES (:A) ON CONFLICT DO NOTHING;

-- 1. The defaults: covered, the Central rules, the fifth-year rule on, 10% interest.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', gratuity_covered, coalesce(gratuity_coverage_reason, '-'), gratuity_rules, gratuity_fifth_year_rule, gratuity_interest_percent)
    FROM payroll_settings WHERE tenant_id = :A), 't - central t 10.00', 'covered, Central rules, fifth-year rule on, 10%');

-- 2. Switching coverage off needs a reason; the values are checked.
\set upd '$q$UPDATE payroll_settings SET %s RETURNING ''x''$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'gratuity_covered = false')), 'error 23514', 'not covered without a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'gratuity_covered = false, gratuity_coverage_reason = ''no''')), 'error 23514', 'a reason of at least 3 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'gratuity_rules = ''kerala''')), 'error 23514', 'the Central rules or a listed state''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'gratuity_interest_percent = 31')), 'error 23514', 'interest from 0 to 30%');
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, format(:upd, 'gratuity_rules = ''maharashtra''')), 'ok', 'a runs manager''s update reaches no row');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'gratuity_covered = false, gratuity_coverage_reason = ''Nine people, a shop not notified'', gratuity_rules = ''maharashtra'', gratuity_fifth_year_rule = false, gratuity_interest_percent = 9.5')),
  'x', 'payroll settings records them');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', gratuity_covered, gratuity_rules, gratuity_fifth_year_rule, gratuity_interest_percent) FROM payroll_settings WHERE tenant_id = :A),
  'f maharashtra f 9.50', 'stored');
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, $q$SELECT gratuity_coverage_reason FROM payroll_settings$q$), 'Nine people, a shop not notified', 'the reason is read with the settings');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'payroll.gratuity_coverage_changed'), '1', 'a change of coverage is audited');

-- 3. The peak headcount: Asha (joined 5 January 2026) and three more, one of whom left.
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
  ('00000000-0000-7000-8000-0000000153b1', :A, 'ATS-015301', 'One', 'P', '2025-03-01', 'exited', '2026-01-10'),
  ('00000000-0000-7000-8000-0000000153b2', :A, 'ATS-015302', 'Two', 'P', '2026-02-01', 'active', NULL),
  ('00000000-0000-7000-8000-0000000153b3', :A, 'ATS-015303', 'Three', 'P', '2026-06-01', 'active', NULL);
\set peak '$q$SELECT app.gratuity_peak_headcount(%L)::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:peak, '2026-03-31')), '2', 'One and Asha overlapped; then Asha and Two');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:peak, '2026-12-31')), '3', 'Asha, Two and Three from June');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:peak, '2027-12-31')), '3', 'the 12 months before');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:peak, '2025-12-31')), '1', 'before Asha joined');
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, format(:peak, '2026-12-31')), 'ok', 'only to payroll settings: null otherwise');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:peak, '2026-12-31')), 'ok', 'nor to another company');
