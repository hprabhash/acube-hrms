-- Migration 00132 (Z-22c, KL-103 and KL-117 in part; owner decisions D-10 and D-38): family members and
-- nominations. The employee and HR covering them record family members (Profile.dc.html "Add a family
-- member") and nominate them for EPF, gratuity and group insurance, each purpose's shares adding up to
-- 100% (SS Code s.55; Central Rules r.32, Form III). HR marks a nomination verified once the form is
-- filed. Payroll reads the gratuity nominees for a settlement, never the employee's family otherwise.
-- Red first: before 00132 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000154a1'''
\set uView '''00000000-0000-7000-8000-0000000154a2'''
\set uPay '''00000000-0000-7000-8000-0000000154a3'''
\set spouse '''00000000-0000-7000-8000-0000000154f1'''
\set child '''00000000-0000-7000-8000-0000000154f2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'fam-hr@tenant-a.example', 'HR', 'active'),
  (:uView, :A, 'fam-view@tenant-a.example', 'Viewer', 'active'),
  (:uPay, :A, 'fam-pay@tenant-a.example', 'Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000154d1', :A, 'fam_hr_test', 'Family HR test', false, false),
  ('00000000-0000-7000-8000-0000000154d2', :A, 'fam_view_test', 'Family viewer test', false, false),
  ('00000000-0000-7000-8000-0000000154d3', :A, 'fam_pay_test', 'Family payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000154d1', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000154d2', 'employees.records.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000154d3', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000154e1', :A, :uHr, '00000000-0000-7000-8000-0000000154d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000154e2', :A, :uView, '00000000-0000-7000-8000-0000000154d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000154e3', :A, :uPay, '00000000-0000-7000-8000-0000000154d3', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set hr '''8888888888888888888888888888888888888888888888888888888888888888'''
\set view '''9999999999999999999999999999999999999999999999999999999999999999'''
\set pay '''7777777777777777777777777777777777777777777777777777777777777777'''
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set add '$q$INSERT INTO employee_family_members (id, tenant_id, employee_id, full_name, relation, birth_date, created_by, updated_by) VALUES (%L, app.current_tenant_id(), %L, %L, %L, %L, app.current_user_id(), app.current_user_id()) RETURNING ''added''$q$'
\set count '$q$SELECT count(*)::text FROM employee_family_members WHERE employee_id = %L$q$'

-- 1. Family members: the employee and HR managing their records add them; records viewers read them.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:add, :spouse, :asha, 'Arun Kumar', 'spouse', '1992-02-03')), 'added', 'the employee adds their spouse');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:add, :child, :asha, 'Meena Kumar', 'child', '2018-06-10')), 'added', 'HR adds their child');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:add, gen_random_uuid(), :asha, 'Kamala N.', 'mother', '1966-05-21')), 'error 42501', 'a records viewer adds nobody');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:add, gen_random_uuid(), :asha, 'Kamala N.', 'mother', '1966-05-21')), 'error 42501', 'nor does payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:count, :asha)), '2', 'records viewers read them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:count, :asha)), '2', 'and the employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:count, :asha)), '0', 'payroll does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:count, :asha)), '0', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:add, gen_random_uuid(), :asha, 'X', 'cousin', '1990-01-01')), 'error 23514', 'spouse, child, father, mother, sibling or other');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:add, gen_random_uuid(), :asha, ' ', 'other', '1990-01-01')), 'error 23514', 'a name');
SELECT pg_temp.assert_fails($$UPDATE employee_family_members SET blood_group = 'Z+' WHERE id = '00000000-0000-7000-8000-0000000154f1'$$, '23514', 'a known blood group');
SELECT pg_temp.assert_fails($$UPDATE employee_family_members SET mobile = 'call me' WHERE id = '00000000-0000-7000-8000-0000000154f1'$$, '23514', 'a phone number');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$UPDATE employee_family_members SET profession = 'Architect', version = version + 1,
  updated_by = app.current_user_id(), updated_at = clock_timestamp() WHERE id = %L RETURNING version::text$q$, :spouse)), '2', 'the employee edits them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$UPDATE employee_family_members SET profession = 'x' WHERE id = %L RETURNING 'changed'$q$, :spouse)), 'ok', 'a viewer changes nothing');

-- 2. Nominations: each purpose's shares add up to 100%, among the employee's own family.
\set nominate '$q$INSERT INTO employee_nominations (tenant_id, employee_id, purpose, family_member_id, share_percent, guardian_name, guardian_relation, created_by) SELECT app.current_tenant_id(), %L, %L, u.m, u.s, u.g, u.r, app.current_user_id() FROM (VALUES %s) AS u(m, s, g, r) RETURNING ''saved''$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:nominate, :asha, 'epf', format('(%L::uuid, 60::numeric, NULL, NULL)', :spouse))), 'error 23514', 'shares short of 100% are refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:nominate, :asha, 'epf',
  format('(%L::uuid, 60::numeric, NULL, NULL), (%L::uuid, 40::numeric, %L, %L)', :spouse, :child, 'Arun Kumar', 'Father'))), 'saved', 'shares of 100% are saved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:nominate, :asha, 'gratuity', format('(%L::uuid, 100::numeric, NULL, NULL)', :spouse))), 'saved', 'HR records a nomination too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:nominate, :asha, 'gratuity', format('(%L::uuid, 10::numeric, %L, %L)', :child, 'Arun Kumar', 'Father'))), 'error 23514', 'never above 100%');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:nominate, :asha, 'pension', format('(%L::uuid, 100::numeric, NULL, NULL)', :spouse))), 'error 23514', 'EPF, gratuity or group insurance');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:nominate, :asha, 'group_insurance', format('(%L::uuid, 100::numeric, %L, NULL)', :child, 'Arun Kumar'))), 'error 23514', 'a guardian has a relation');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:nominate, '00000000-0000-7000-8000-0000000007e1', 'epf', format('(%L::uuid, 100::numeric, NULL, NULL)', :spouse))), 'error 42501', 'never for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$DELETE FROM employee_nominations WHERE employee_id = %L AND purpose = 'epf' AND family_member_id = %L RETURNING 'removed'$q$, :asha, :child)), 'error 23514', 'removing one share leaves less than 100%');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$WITH d AS (DELETE FROM employee_nominations WHERE employee_id = %L AND purpose = 'epf' RETURNING 1) SELECT count(*)::text FROM d$q$, :asha)), '2', 'removing them all is allowed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$DELETE FROM employee_family_members WHERE id = %L RETURNING 'removed'$q$, :spouse)), 'error 23503', 'a nominee is not removed from the family');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$UPDATE employee_nominations SET share_percent = 50 RETURNING 'x'$q$)), 'error 42501', 'nominations are replaced, never edited');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM employee_nominations$q$), '1', 'records viewers read them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM employee_nominations$q$), '0', 'payroll does not read them directly');

-- 3. The filing: submitted by whoever saved it; verified by HR managing the records, never the employee.
\set file '$q$INSERT INTO employee_nomination_filings (tenant_id, employee_id, purpose, submitted_by) VALUES (app.current_tenant_id(), %L, %L, app.current_user_id()) ON CONFLICT (tenant_id, employee_id, purpose) DO UPDATE SET submitted_at = clock_timestamp(), submitted_by = EXCLUDED.submitted_by, verified_at = NULL, verified_by = NULL RETURNING ''filed''$q$'
\set verify '$q$UPDATE employee_nomination_filings SET verified_at = clock_timestamp(), verified_by = %L WHERE employee_id = %L AND purpose = %L RETURNING ''verified''$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:file, :asha, 'gratuity')), 'filed', 'the nomination is filed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:verify, '00000000-0000-7000-8000-0000000000b1', :asha, 'gratuity')), 'error 42501', 'the employee does not verify it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:verify, :uView, :asha, 'gratuity')), 'error 42501', 'HR verifies in its own name');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:verify, :uHr, :asha, 'gratuity')), 'verified', 'HR verifies it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:file, :asha, 'gratuity')), 'filed', 'a change files it again');
SELECT pg_temp.assert_eq((SELECT coalesce(verified_at::text, 'unverified') FROM employee_nomination_filings WHERE employee_id = :asha AND purpose = 'gratuity'), 'unverified', 'and it awaits verification again');

-- 4. Payroll reads the gratuity nominees for a settlement; the employee and records viewers do not use it.
\set nominees '$q$SELECT coalesce(string_agg(full_name || '' '' || relation || '' '' || share_percent || '' '' || minor || '' '' || coalesce(guardian_name, ''-''), ''; ''), ''none'') FROM app.gratuity_nominees(%L)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:nominees, :asha)), 'Arun Kumar spouse 100.00 false -', 'payroll reads the gratuity nominees');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:nominees, :asha)), 'none', 'not the employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:nominees, :asha)), 'none', 'nor a records viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:nominees, :asha)), 'none', 'nor another company');

-- 5. Audited by the application: the action names exist.
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action ~ '^employee\.(family|nomination)_'),
  'employee.family_added,employee.family_removed,employee.family_updated,employee.nomination_saved,employee.nomination_verified', 'the audit names');
