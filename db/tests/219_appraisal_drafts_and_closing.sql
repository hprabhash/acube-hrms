-- Migration 00201 (Z-39c; KL-166, KL-168): a self-review draft only its writer reads, while the
-- self-review is still to be written in an open cycle; and HR's sign-off of a rated appraisal after
-- the cycle closes, nothing else changing in a closed cycle. Red first. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uHr '''00000000-0000-7000-8000-0000000041c1'''
\set uPia '''00000000-0000-7000-8000-0000000041c3'''
\set uMohan '''00000000-0000-7000-8000-0000000041c4'''
\set uRaj '''00000000-0000-7000-8000-0000000041c5'''
\set uSana '''00000000-0000-7000-8000-0000000041c6'''
\set hr '''00000000-0000-7000-8000-0000000041e0'''
\set pia '''00000000-0000-7000-8000-0000000041e1'''
\set mohan '''00000000-0000-7000-8000-0000000041e2'''
\set raj '''00000000-0000-7000-8000-0000000041e3'''
\set sana '''00000000-0000-7000-8000-0000000041e4'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'z39c-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uPia, :A, 'z39c-pia@tenant-a.example', 'Pia P', 'active'),
  (:uMohan, :A, 'z39c-mohan@tenant-a.example', 'Mohan M', 'active'),
  (:uRaj, :A, 'z39c-raj@tenant-a.example', 'Raj R', 'active'),
  (:uSana, :A, 'z39c-sana@tenant-a.example', 'Sana S', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:hr, :A, :uHr, 'ATS-000410', 'Hema', 'H', current_date - 900, 'active'),
  (:pia, :A, :uPia, 'ATS-000411', 'Pia', 'P', current_date - 700, 'active'),
  (:mohan, :A, :uMohan, 'ATS-000412', 'Mohan', 'M', current_date - 1000, 'active'),
  (:raj, :A, :uRaj, 'ATS-000413', 'Raj', 'R', current_date - 700, 'active'),
  (:sana, :A, :uSana, 'ATS-000414', 'Sana', 'S', current_date - 700, 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id, reporting_manager_id)
SELECT :A, e, current_date - 1000, NULL, :ho, :dep, :des, m
  FROM (VALUES (:hr::uuid, NULL::uuid), (:pia, :mohan), (:mohan, NULL), (:raj, :mohan), (:sana, :mohan)) v(e, m);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000041d1', :A, 'zcloser_hr_test', 'Closing HR test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000041d1', 'appraisals.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000041a1', :A, :uHr, '00000000-0000-7000-8000-0000000041d1', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPia, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMohan, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRaj, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSana, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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

SELECT pg_temp.assert_eq(pg_temp.as_app('1', $$INSERT INTO appraisal_cycles (tenant_id, year, period_start, period_end, self_review_due, manager_review_due)
  VALUES ('00000000-0000-7000-8000-00000000000a', 2033, current_date - 364, current_date, current_date + 10, current_date + 20) RETURNING 'opened'$$), 'opened', 'HR opens the cycle');
\set cyc '(SELECT id FROM appraisal_cycles WHERE tenant_id = ''00000000-0000-7000-8000-00000000000a'' AND year = 2033)'
\set apPia '(SELECT id FROM appraisals WHERE employee_id = ''00000000-0000-7000-8000-0000000041e1'')'
\set apRaj '(SELECT id FROM appraisals WHERE employee_id = ''00000000-0000-7000-8000-0000000041e3'')'
\set apSana '(SELECT id FROM appraisals WHERE employee_id = ''00000000-0000-7000-8000-0000000041e4'')'

-- Drafts (KL-166): only the employee, while the self-review is still to be written.
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$INSERT INTO appraisal_self_review_drafts (tenant_id, appraisal_id, body) VALUES (%L, %L, 'First thoughts') RETURNING (saved_at IS NOT NULL AND employee_id = %L)::text$$, :A, :apPia, :pia)), 'true', 'Pia saves a draft');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$UPDATE appraisal_self_review_drafts SET body = 'Second thoughts' WHERE appraisal_id = %L RETURNING body$$, :apPia)), 'Second thoughts', 'and changes it');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$INSERT INTO appraisal_self_review_drafts (tenant_id, appraisal_id, body) VALUES (%L, %L, 'Again') RETURNING 1$$, :A, :apPia)), 'error 23505', 'one draft each');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$UPDATE appraisal_self_review_drafts SET body = '  ' WHERE appraisal_id = %L RETURNING 1$$, :apPia)), 'error 23514', 'never blank');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$UPDATE appraisal_self_review_drafts SET body = repeat('x', 4001) WHERE appraisal_id = %L RETURNING 1$$, :apPia)), 'error 23514', 'up to 4,000 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', 'SELECT count(*)::text FROM appraisal_self_review_drafts'), '0', 'the appraiser never reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'SELECT count(*)::text FROM appraisal_self_review_drafts'), '0', 'nor does HR');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', format($$INSERT INTO appraisal_self_review_drafts (tenant_id, appraisal_id, body) VALUES (%L, %L, 'Not mine') RETURNING 1$$, :A, :apSana)), 'error 42501', 'nobody drafts for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$UPDATE appraisal_self_review_drafts SET appraisal_id = %L WHERE appraisal_id = %L RETURNING 1$$, :apSana, :apPia)), 'error 42501', 'a draft stays on its appraisal');

-- Raj writes his self-review; no draft after it.
SELECT pg_temp.assert_eq(pg_temp.as_app('5', format($$UPDATE appraisals SET self_review = 'Fictional: steady year' WHERE id = %L RETURNING stage$$, :apRaj)), 'manager_review', 'Raj submits');
SELECT pg_temp.assert_eq(pg_temp.as_app('5', format($$INSERT INTO appraisal_self_review_drafts (tenant_id, appraisal_id, body) VALUES (%L, %L, 'Late') RETURNING 1$$, :A, :apRaj)), 'error 23514', 'no draft once the self-review is written');
-- Pia submits; her draft can no longer change, and she clears it.
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$UPDATE appraisals SET self_review = 'Second thoughts' WHERE id = %L RETURNING stage$$, :apPia)), 'manager_review', 'Pia submits');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$UPDATE appraisal_self_review_drafts SET body = 'More' WHERE appraisal_id = %L RETURNING 1$$, :apPia)), 'error 23514', 'the draft is done with');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$DELETE FROM appraisal_self_review_drafts WHERE appraisal_id = %L RETURNING 'cleared'$$, :apPia)), 'cleared', 'and is cleared');
SELECT pg_temp.assert_eq(pg_temp.as_app('6', format($$INSERT INTO appraisal_self_review_drafts (tenant_id, appraisal_id, body) VALUES (%L, %L, 'Sana draft') RETURNING 1$$, :A, :apSana)), '1', 'Sana drafts');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', format($$DELETE FROM appraisal_self_review_drafts WHERE appraisal_id = %L RETURNING 1$$, :apSana)), 'null', 'nobody else clears it');

-- Mohan rates Raj: it waits for HR's sign-off.
SELECT pg_temp.assert_eq(pg_temp.as_app('4', format($$INSERT INTO appraisal_ratings (tenant_id, appraisal_id, rating, comments) VALUES (%L, %L, 3, 'Fictional: met') RETURNING 1$$, :A, :apRaj)), '1', 'Mohan rates Raj');
SELECT pg_temp.assert_eq((SELECT stage FROM appraisals WHERE id = :apRaj), 'hr_review', 'Raj waits for the sign-off');

-- KL-168: HR closes the cycle; a rated appraisal can still be signed off, nothing else changes.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisal_cycles SET status = 'closed' WHERE id = %L RETURNING status$$, :cyc)), 'closed', 'HR closes');
SELECT pg_temp.assert_eq(pg_temp.as_app('6', format($$INSERT INTO appraisal_self_review_drafts (tenant_id, appraisal_id, body) VALUES (%L, %L, 'x') RETURNING 1$$, :A, :apSana)), 'error 23514', 'no new draft in a closed cycle');
SELECT pg_temp.assert_eq(pg_temp.as_app('6', format($$UPDATE appraisal_self_review_drafts SET body = 'After closing' WHERE appraisal_id = %L RETURNING 1$$, :apSana)), 'error 23514', 'no drafting in a closed cycle');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', format($$INSERT INTO appraisal_ratings (tenant_id, appraisal_id, rating, comments) VALUES (%L, %L, 4, 'Late') RETURNING 1$$, :A, :apPia)), 'error 23514', 'no rating after closing');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET appraiser_employee_id = %L WHERE id = %L RETURNING 1$$, :hr, :apSana)), 'error 23514', 'no appraiser change after closing');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET removed_reason = 'Late' WHERE id = %L RETURNING 1$$, :apSana)), 'error 23514', 'nobody removed after closing');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING 1$$, :apPia)), 'error 23514', 'an unrated appraisal is not signed off');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', format($$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING 1$$, :apRaj)), 'error 42501', 'the appraiser does not sign off');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING stage || ' ' || (signed_off_by = %L)::text$$, :apRaj, :uHr)), 'signed_off true', 'HR signs off Raj after closing');
SELECT pg_temp.assert_eq(pg_temp.as_app('5', format($$SELECT rating::text FROM appraisal_ratings WHERE appraisal_id = %L$$, :apRaj)), '3', 'and Raj sees his rating');

SELECT 'appraisal drafts and closing (219) passed' AS result;
