-- Migration 00199 (Z-39a; owner decision D-31; KL-165): who an appraisal cycle includes.
-- (1) at least the minimum service (90 days, a setting the cycle copies) by the end of the period;
-- (2) probation included; (3) serving notice excluded, HR may add them back; (4) joiners during the
-- cycle added once they reach the minimum service, before the self-review due date; (5) a manager
-- change moves the appraisal to the new manager unless HR named the appraiser; (7) HR adds or
-- removes anyone, with a reason, while the cycle is open. Red first. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uHr '''00000000-0000-7000-8000-0000000039c1'''
\set uBr '''00000000-0000-7000-8000-0000000039c2'''
\set uPia '''00000000-0000-7000-8000-0000000039c3'''
\set hr '''00000000-0000-7000-8000-0000000039e0'''
\set pia '''00000000-0000-7000-8000-0000000039e1'''
\set prem '''00000000-0000-7000-8000-0000000039e2'''
\set nina '''00000000-0000-7000-8000-0000000039e3'''
\set omar '''00000000-0000-7000-8000-0000000039e4'''
\set mohan '''00000000-0000-7000-8000-0000000039e5'''
\set meera '''00000000-0000-7000-8000-0000000039e6'''
\set jaya '''00000000-0000-7000-8000-0000000039e7'''
\set kiran '''00000000-0000-7000-8000-0000000039e8'''
\set pune '''00000000-0000-7000-8000-0000000039b1'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'elig-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uBr, :A, 'elig-branch@tenant-a.example', 'Bindu Branch', 'active'),
  (:uPia, :A, 'elig-pia@tenant-a.example', 'Pia P', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:hr, :A, :uHr, 'ATS-000390', 'Hema', 'H', current_date - 900, 'active'),
  (:pia, :A, :uPia, 'ATS-000391', 'Pia', 'P', current_date - 700, 'active'),
  (:prem, :A, NULL, 'ATS-000392', 'Prem', 'P', current_date - 120, 'probation'),
  (:nina, :A, NULL, 'ATS-000393', 'Nina', 'N', current_date - 30, 'active'),
  (:omar, :A, NULL, 'ATS-000394', 'Omar', 'O', current_date - 800, 'on_notice'),
  (:mohan, :A, NULL, 'ATS-000395', 'Mohan', 'M', current_date - 1000, 'active'),
  (:meera, :A, NULL, 'ATS-000396', 'Meera', 'M', current_date - 1000, 'active'),
  (:jaya, :A, NULL, 'ATS-000397', 'Jaya', 'J', current_date + 1, 'probation'),
  (:kiran, :A, NULL, 'ATS-000398', 'Kiran', 'K', current_date + 40, 'probation');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PE', 'Pune east');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id, reporting_manager_id)
SELECT :A, e, current_date - 1000, NULL, :ho, :dep, :des, m
  FROM (VALUES (:hr::uuid, NULL::uuid), (:pia, :mohan), (:prem, :mohan), (:nina, :mohan), (:omar, :mohan), (:mohan, NULL), (:meera, NULL), (:jaya, :mohan), (:kiran, :mohan)) v(e, m);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000039d1', :A, 'elig_hr_test', 'Eligibility HR test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000039d1', 'appraisals.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000039a1', :A, :uHr, '00000000-0000-7000-8000-0000000039d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000039a2', :A, :uBr, '00000000-0000-7000-8000-0000000039d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000039a2', :pune);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPia, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat(tok, 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.run(d date) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_worker;
  v := app.appraisal_daily_run(d)::text;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- The people of this test in the cycle, as first names, and who appraises whom.
CREATE FUNCTION pg_temp.inside() RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(e.first_name, ',' ORDER BY e.employee_code), '') FROM appraisals a JOIN employees e ON e.id = a.employee_id
   WHERE a.employee_id IN (SELECT id FROM employees WHERE employee_code BETWEEN 'ATS-000390' AND 'ATS-000398') AND a.removed_at IS NULL
$$;
CREATE FUNCTION pg_temp.appraiser(p uuid) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(m.first_name, 'none') FROM appraisals a LEFT JOIN employees m ON m.id = a.appraiser_employee_id WHERE a.employee_id = p
$$;

-- (1) The setting.
SELECT pg_temp.assert_eq((SELECT min_service_days::text FROM appraisal_settings WHERE tenant_id = :A), '90', 'ninety days by default');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'UPDATE appraisal_settings SET min_service_days = 400 RETURNING 1'), 'error 23514', 'up to 365 days');

-- Opening: Pia (long service), Prem (probation, 120 days) and the managers; not Nina (30 days), not
-- Omar (on notice), not the joiners.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', $$INSERT INTO appraisal_cycles (tenant_id, year, period_start, period_end, self_review_due, manager_review_due)
  VALUES ('00000000-0000-7000-8000-00000000000a', 2031, current_date - 364, current_date, current_date + 120, current_date + 130) RETURNING min_service_days::text$$), '90', 'the cycle copies the minimum service');
SELECT pg_temp.assert_eq(pg_temp.inside(), 'Hema,Pia,Prem,Mohan,Meera', 'who is included at opening');
\set cyc '(SELECT id FROM appraisal_cycles WHERE tenant_id = ''00000000-0000-7000-8000-00000000000a'' AND year = 2031)'

-- (7) HR adds Omar back by hand, with a reason; not without one, not themselves, not twice.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$INSERT INTO appraisals (tenant_id, cycle_id, employee_id, added_reason) VALUES (%L, %L, %L, '') RETURNING 1$$, :A, :cyc, :omar)), 'error 23514', 'a reason is needed');
SELECT pg_temp.assert_eq(pg_temp.as_app('2', format($$INSERT INTO appraisals (tenant_id, cycle_id, employee_id, added_reason) VALUES (%L, %L, %L, 'Serving notice till March') RETURNING 1$$, :A, :cyc, :omar)), 'error 42501', 'HR who does not cover Omar cannot');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$INSERT INTO appraisals (tenant_id, cycle_id, employee_id, added_reason) VALUES (%L, %L, %L, 'Serving notice till March') RETURNING stage || ' ' || (added_by IS NOT NULL)::text$$, :A, :cyc, :omar)), 'self_review true', 'HR adds Omar');
SELECT pg_temp.assert_eq(pg_temp.appraiser(:omar), 'Mohan', 'with his manager as appraiser');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$INSERT INTO appraisals (tenant_id, cycle_id, employee_id, added_reason) VALUES (%L, %L, %L, 'Twice') RETURNING 1$$, :A, :cyc, :omar)), 'error 23505', 'not twice');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET removed_reason = 'Own' WHERE employee_id = %L RETURNING 1$$, :hr)), 'error 42501', 'HR does not remove their own');

-- (7) HR removes Prem with a reason, and adds him back with another.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET removed_reason = '  ' WHERE employee_id = %L RETURNING 1$$, :prem)), 'error 23514', 'a reason is needed to remove');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$UPDATE appraisals SET removed_reason = 'Mine' WHERE employee_id = %L RETURNING 1$$, :pia)), 'error 42501', 'an employee does not remove themselves');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET removed_reason = 'On long leave' WHERE employee_id = %L RETURNING (removed_at IS NOT NULL)::text$$, :prem)), 'true', 'HR removes Prem');
SELECT pg_temp.assert_eq(pg_temp.inside(), 'Hema,Pia,Omar,Mohan,Meera', 'Prem is out');
SELECT pg_temp.assert_eq((SELECT removed_reason || ' ' || (removed_by = :uHr)::text FROM appraisals WHERE employee_id = :prem), 'On long leave true', 'with the reason and who');
SELECT pg_temp.assert_eq((SELECT (SELECT count(*) FROM appraisals WHERE employee_id = :prem)::text), '1', 'never deleted');
DO $$ BEGIN
  UPDATE appraisals SET stage = 'manager_review' WHERE employee_id = '00000000-0000-7000-8000-0000000039e2';
  RAISE EXCEPTION 'a removed appraisal moved on';
EXCEPTION WHEN check_violation THEN NULL;
END $$;
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET removed_reason = NULL WHERE employee_id = %L RETURNING 1$$, :prem)), 'error 23514', 'adding back needs a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET removed_reason = NULL, added_reason = 'Back from leave' WHERE employee_id = %L RETURNING (removed_at IS NULL)::text$$, :prem)), 'true', 'HR adds Prem back');
SELECT pg_temp.assert_eq(pg_temp.inside(), 'Hema,Pia,Prem,Omar,Mohan,Meera', 'Prem is in again');

-- (5) HR names Meera as Prem's appraiser; then Pia's manager changes to Meera from day 10.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET appraiser_employee_id = %L WHERE employee_id = %L RETURNING appraiser_named::text$$, :meera, :prem)), 'true', 'a named appraiser');
UPDATE employee_positions SET effective_to = current_date + 10 WHERE employee_id IN (:pia, :prem) AND effective_to IS NULL;
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :pia, current_date + 10, :ho, :dep, :des, :meera),
  (:A, :prem, current_date + 10, :ho, :dep, :des, :mohan);
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'SELECT app.appraisal_daily_run(current_date)::text'), 'error 42501', 'the run is the worker''s');
SELECT pg_temp.run(current_date + 5);
SELECT pg_temp.assert_eq(pg_temp.appraiser(:pia), 'Mohan', 'before the change, Mohan');
SELECT pg_temp.run(current_date + 11);
SELECT pg_temp.assert_eq(pg_temp.appraiser(:pia), 'Meera', 'the appraisal moves to Pia''s new manager');
SELECT pg_temp.assert_eq((SELECT appraiser_named::text FROM appraisals WHERE employee_id = :pia), 'false', 'still followed');
SELECT pg_temp.assert_eq(pg_temp.appraiser(:prem), 'Meera', 'HR''s choice for Prem stays');

-- (4) Joiners: Jaya (joined the day after opening) once she reaches 90 days, before the self-review
-- due date; Kiran (40 days after) reaches them after it and is not added.
SELECT pg_temp.run(current_date + 60);
SELECT pg_temp.assert_eq(pg_temp.inside(), 'Hema,Pia,Prem,Omar,Mohan,Meera', 'nobody new at day 60');
SELECT pg_temp.run(current_date + 91);
SELECT pg_temp.assert_eq(pg_temp.inside(), 'Hema,Pia,Prem,Omar,Mohan,Meera,Jaya', 'Jaya at day 91');
SELECT pg_temp.assert_eq((SELECT stage || ' ' || m.first_name FROM appraisals a JOIN employees m ON m.id = a.appraiser_employee_id WHERE a.employee_id = :jaya), 'self_review Mohan', 'asked for a self-review, Mohan appraising');
SELECT pg_temp.run(current_date + 131);
SELECT pg_temp.assert_eq(pg_temp.inside(), 'Hema,Pia,Prem,Omar,Mohan,Meera,Jaya', 'not Kiran, past the due date');
-- Nina, below the minimum at opening and not a joiner, is not added by the run; Omar's HR addition stays.
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM appraisals WHERE employee_id = :nina), '0', 'not Nina');

-- A closed cycle takes nobody.
SELECT pg_temp.as_app('1', format($$UPDATE appraisal_cycles SET status = 'closed' WHERE id = %L RETURNING 1$$, :cyc));
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$INSERT INTO appraisals (tenant_id, cycle_id, employee_id, added_reason) VALUES (%L, %L, %L, 'Late') RETURNING 1$$, :A, :cyc, :nina)), 'error 23514', 'not into a closed cycle');

SELECT 'PASS 217_appraisal_eligibility' AS result;
