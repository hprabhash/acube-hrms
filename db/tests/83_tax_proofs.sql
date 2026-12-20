-- Migration 00059 (IMP-137, TAX-002): tax proofs. An employee submits a proof per declared section
-- of their latest old-regime submission, with one to five ready tax_proof files they uploaded, in
-- the same transaction; they submit again before review, after "needs info" or after a rejection,
-- never over a verified proof. Payroll (payroll.salary.manage for all branches) verifies (at most
-- the lower of the proof and the declared amount; a lower amount needs a reason), asks for
-- information or rejects (with a reason), and undoes a decision; never on their own proof. The
-- employee and payroll readers read proofs; the files are read by the employee and salary readers.
-- Every change is logged, append-only. Nothing changes once the tax year's March run is approved.
-- Red first: before 00059 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-0000000083a1'''
\set uView '''00000000-0000-7000-8000-0000000083a2'''
\set uRuns '''00000000-0000-7000-8000-0000000083a3'''
\set payEmp '''00000000-0000-7000-8000-0000000083b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'proof-pay@tenant-a.example', 'Payroll', 'active'),
  (:uView, :A, 'proof-view@tenant-a.example', 'Viewer', 'active'),
  (:uRuns, :A, 'proof-runs@tenant-a.example', 'Runs', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:payEmp, :A, :uPay, 'ATS-000183', 'Pay', 'Person', '2025-01-06', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000083d1', :A, 'proof_pay_test', 'Proof payroll test', false, false),
  ('00000000-0000-7000-8000-0000000083d2', :A, 'proof_view_test', 'Proof viewer test', false, false),
  ('00000000-0000-7000-8000-0000000083d3', :A, 'proof_runs_test', 'Proof runs test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000083d1', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000083d2', 'payroll.runs.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000083d3', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000083e1', :A, :uPay, '00000000-0000-7000-8000-0000000083d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000083e2', :A, :uView, '00000000-0000-7000-8000-0000000083d2', true, :uPay),
  ('00000000-0000-7000-8000-0000000083e3', :A, :uRuns, '00000000-0000-7000-8000-0000000083d3', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRuns, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text, query2 text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  IF query2 IS NOT NULL THEN
    EXECUTE query2 INTO v;
  END IF;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set pay '''1111111111111111111111111111111111111111111111111111111111111111'''
\set view '''2222222222222222222222222222222222222222222222222222222222222222'''
\set runs '''3333333333333333333333333333333333333333333333333333333333333333'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- The audit names.
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'tax_proof.%'),
  -- 00129 (Z-21g): tax_proof.pushed and tax_proof.reminded (test 151).
  'tax_proof.info_requested,tax_proof.pushed,tax_proof.rejected,tax_proof.reminded,tax_proof.submitted,tax_proof.undone,tax_proof.verified,tax_proof.viewed', 'every proof decision and read is audited');

-- Declarations: Asha and the payroll person submit old-regime declarations (80C ₹50,000, rent
-- ₹20,000 a month); nothing for the home loan.
\set declare '$q$INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, regime, status, c80_ppf, rent_monthly) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, 2026, ''old'', ''submitted'', 50000, 20000) RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:declare, :asha)), 'submitted', 'Asha submits her declaration');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:declare, :payEmp)), 'submitted', 'and so does the payroll person, for themself');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT app.tax_proof_declared('00000000-0000-7000-8000-0000000000a5', 2026, 'c80')::text || ' ' || app.tax_proof_declared('00000000-0000-7000-8000-0000000000a5', 2026, 'hra')::text || ' ' || app.tax_proof_declared('00000000-0000-7000-8000-0000000000a5', 2026, 'home_loan')::text$q$),
  '50000.00 240000.00 0.00', 'declared amounts come from the latest submission (rent for the year)');

-- Files: Asha's tax_proof uploads 8301..8307 (ready), 8308 (pending), 8309 (an employee_document);
-- the payroll person's 8310.
\set reg '$q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''tenants/00000000-0000-7000-8000-00000000000a/'' || %2$L || ''/'' || %1$L, %2$L, ''proof.pdf'', ''application/pdf'', 1024, sha256(''x'')) RETURNING status$q$'
\set ready '$q$UPDATE files SET status = ''ready'' WHERE id = %L RETURNING status$q$'
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008301', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008301')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008302', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008302')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008303', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008303')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008304', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008304')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008305', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008305')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008306', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008306')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008307', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008307')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008308', 'tax_proof')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-000000008309', 'employee_document'), format(:ready, '00000000-0000-7000-8000-000000008309')) AS ignored \gset
SELECT pg_temp.as_app(:pay, format(:reg, '00000000-0000-7000-8000-000000008310', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000008310')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM files WHERE id::text LIKE '00000000-0000-7000-8000-0000000083%' AND status = 'ready'), 9, 'nine ready files');

-- Submitting: the proof and its files in one transaction. %1$s section, %2$s amount; %1$s file.
-- Since 00128 (Z-21f) an 80C proof names its item: here PPF, the only 80C item declared (test 150).
\set submit '$q$INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, item, claimed_amount) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', 2026, %1$L, CASE WHEN %1$L = ''c80'' THEN ''ppf'' ELSE '''' END, %2$s) RETURNING concat_ws('' '', status, round, submitted_by)$q$'
\set attach '$q$INSERT INTO tax_proof_files (tenant_id, proof_id, file_id) SELECT p.tenant_id, p.id, f FROM tax_proofs p, unnest(%2$L::uuid[]) f WHERE p.employee_id = ''00000000-0000-7000-8000-0000000000a5'' AND p.section = %1$L RETURNING concat_ws('' '', round, employee_id)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:submit, 'c80', 60000)), 'error 42501', 'payroll does not submit Asha''s proof');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'home_loan', 1000)), 'error 23514', 'a section not declared has no proof');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'c80', 0)), 'error 23514', 'a proof has an amount');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, item, claimed_amount) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000083b1', 2026, 'c80', 'ppf', 100) RETURNING 'x'$q$),
  'error 42501', 'never for a colleague');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, item, claimed_amount, status, verified_amount) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 2026, 'c80', 'ppf', 100, 'verified', 100) RETURNING 'x'$q$),
  'error 42501', 'the status is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'c80', 60000), format(:attach, 'c80', '{00000000-0000-7000-8000-000000008301}')),
  '1 00000000-0000-7000-8000-0000000000a5', 'Asha submits her 80C proof with a file');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', status, round, claimed_amount, submitted_by) FROM tax_proofs WHERE section = 'c80'),
  'submitted 1 60000.00 00000000-0000-7000-8000-0000000000a1', 'submitted, round 1, by Asha');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'c80', 100)), 'error 23505', 'one proof a section');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:attach, 'c80', '{00000000-0000-7000-8000-000000008302}')), 'error 23514', 'files are added only with a submission');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'hra', 240000), format(:attach, 'hra', '{00000000-0000-7000-8000-000000008309}')), 'error 23514', 'not an employee_document file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'hra', 240000), format(:attach, 'hra', '{00000000-0000-7000-8000-000000008308}')), 'error 23514', 'not a pending file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'hra', 240000), format(:attach, 'hra', '{00000000-0000-7000-8000-000000008310}')), 'error 23514', 'not a file someone else uploaded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'hra', 240000), format(:attach, 'hra', '{00000000-0000-7000-8000-000000008301}')), 'error 23505', 'a file belongs to one proof');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM tax_proofs WHERE section = 'hra'), 0, 'every refused submission left nothing');

-- Reading.
\set proofs '$q$SELECT coalesce(string_agg(section, '','' ORDER BY section), ''none'') FROM tax_proofs$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, :proofs), 'c80', 'Asha reads her proof');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :proofs), 'c80', 'payroll reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:runs, :proofs), 'c80', 'so does a run manager (computing reads proofs)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, :proofs), 'none', 'a run viewer does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :proofs), 'none', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM tax_proof_files$q$), '1', 'payroll reads the proof''s files');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM tax_proof_files$q$), '0', 'a run viewer does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:runs, $q$SELECT count(*)::text FROM tax_proof_files$q$), '0', 'nor a run manager, who reads the amounts only (Codex, IMP-137)');
\set dl '$q$SELECT app.bound_user_downloads_file(%L)::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:dl, '00000000-0000-7000-8000-000000008301')), 'true', 'Asha downloads her attached proof');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:dl, '00000000-0000-7000-8000-000000008301')), 'true', 'payroll downloads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:runs, format(:dl, '00000000-0000-7000-8000-000000008301')), 'false', 'a run manager does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:dl, '00000000-0000-7000-8000-000000008301')), 'false', 'nor a run viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:dl, '00000000-0000-7000-8000-000000008301')), 'false', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:dl, '00000000-0000-7000-8000-000000008302')), 'false', 'an unattached proof file is not downloaded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM files WHERE id = '00000000-0000-7000-8000-000000008301'$q$), '1', 'payroll reads the attached file''s details');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM files WHERE id = '00000000-0000-7000-8000-000000008301'$q$), '0', 'a run viewer does not');

-- Reviewing. %1$s status, %2$s verified amount, %3$s reason.
\set review '$q$UPDATE tax_proofs SET status = %1$L, verified_amount = %2$L, reason = %3$L WHERE section = ''c80'' AND employee_id = ''00000000-0000-7000-8000-0000000000a5'' RETURNING concat_ws('' '', status, verified_amount, reviewed_by, reason)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:review, 'verified', 50000, NULL)), 'error 42501', 'Asha does not verify her own proof');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:review, 'verified', 50000, NULL)), 'ok', 'nor does a run viewer (no row)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:runs, format(:review, 'verified', 50000, NULL)), 'ok', 'nor a run manager (no row)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'needs_info', NULL, NULL)), 'error 23514', 'asking for information needs a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'needs_info', NULL, 'The ELSS statement is missing')),
  'needs_info 00000000-0000-7000-8000-0000000083a1 The ELSS statement is missing', 'payroll asks for information');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'needs_info', NULL, 'Again')), 'error 23514', 'not twice');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'verified', 60000, NULL)), 'error 23514', 'never above the declared amount');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'verified', 40000, NULL)), 'error 23514', 'a lower amount needs a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'verified', 50000, NULL)), 'verified 50000.00 00000000-0000-7000-8000-0000000083a1', 'payroll verifies the declared amount');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'rejected', NULL, 'Not self-attested')), 'error 23514', 'a verified proof is undone before anything else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$UPDATE tax_proofs SET status = 'submitted', claimed_amount = 50000 WHERE section = 'c80' RETURNING 'x'$q$), 'error 23514', 'Asha does not submit over a verified proof');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'submitted', NULL, NULL)), 'submitted', 'payroll undoes the verification');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', status, round, reviewed_by, reviewed_at) FROM tax_proofs WHERE section = 'c80'), 'submitted 1', 'back to review, the reviewer cleared');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'rejected', NULL, NULL)), 'error 23514', 'a rejection needs a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'rejected', NULL, 'Not self-attested')), 'rejected 00000000-0000-7000-8000-0000000083a1 Not self-attested', 'payroll rejects it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE tax_proofs SET claimed_amount = 1 WHERE section = 'c80' RETURNING 'x'$q$), 'error 23514', 'payroll never changes the amount claimed');

-- Submitting again: after a rejection, with up to five new files.
\set resubmit '$q$UPDATE tax_proofs SET status = ''submitted'', claimed_amount = %s WHERE section = ''c80'' RETURNING concat_ws('' '', status, round)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:resubmit, 45000),
  format(:attach, 'c80', '{00000000-0000-7000-8000-000000008302,00000000-0000-7000-8000-000000008303,00000000-0000-7000-8000-000000008304,00000000-0000-7000-8000-000000008305,00000000-0000-7000-8000-000000008306,00000000-0000-7000-8000-000000008307}')),
  'error 23514', 'not six files');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:resubmit, 45000),
  format(:attach, 'c80', '{00000000-0000-7000-8000-000000008302,00000000-0000-7000-8000-000000008303,00000000-0000-7000-8000-000000008304,00000000-0000-7000-8000-000000008305,00000000-0000-7000-8000-000000008306}')),
  '2 00000000-0000-7000-8000-0000000000a5', 'Asha submits again with five files, round 2');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', status, round, claimed_amount, reason) FROM tax_proofs WHERE section = 'c80'), 'submitted 2 45000.00', 'the reason is cleared');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'verified', 40000, 'One receipt is for the next year')),
  'verified 40000.00 00000000-0000-7000-8000-0000000083a1 One receipt is for the next year', 'a partial verification, with a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:dl, '00000000-0000-7000-8000-000000008301')), 'true', 'the earlier round''s file stays readable to payroll');

-- The log, append-only.
SELECT pg_temp.assert_eq((SELECT string_agg(action || ':' || round, ',' ORDER BY created_at, id) FROM tax_proof_events),
  'submitted:1,needs_info:1,verified:1,undone:1,rejected:1,resubmitted:2,verified:2', 'every change is logged');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT count(*)::text FROM tax_proof_events$q$), '7', 'Asha reads her proof''s history');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM tax_proof_events$q$), '0', 'a run viewer does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:runs, $q$SELECT count(*)::text FROM tax_proof_events$q$), '0', 'nor a run manager (Codex, IMP-137)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO tax_proof_events (tenant_id, proof_id, employee_id, action, status, claimed_amount, round) SELECT tenant_id, id, employee_id, 'verified', 'verified', 1, 1 FROM tax_proofs RETURNING 'x'$q$), 'error 42501', 'nobody writes the log');
SELECT pg_temp.assert_fails($q$UPDATE tax_proof_events SET reason = 'x'$q$, 'P0001', 'the log is never changed');
SELECT pg_temp.assert_fails($q$DELETE FROM tax_proofs$q$, 'P0001', 'proofs are never deleted');
SELECT pg_temp.assert_fails($q$DELETE FROM tax_proof_files$q$, 'P0001', 'nor their files');

-- Payroll's own proof: submitted as an employee, never verified by themself.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay,
  $q$INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, claimed_amount) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000083b1', 2026, 'hra', 240000) RETURNING 'x'$q$,
  $q$INSERT INTO tax_proof_files (tenant_id, proof_id, file_id) SELECT tenant_id, id, '00000000-0000-7000-8000-000000008310' FROM tax_proofs WHERE employee_id = '00000000-0000-7000-8000-0000000083b1' RETURNING 'submitted'$q$),
  'submitted', 'the payroll person submits their own proof');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE tax_proofs SET status = 'verified', verified_amount = 240000 WHERE employee_id = '00000000-0000-7000-8000-0000000083b1' RETURNING 'x'$q$),
  'error 42501', 'and does not verify it');

-- Once the tax year's March run is approved, nothing changes.
INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by)
  VALUES (:A, '2027-03-01', '2027-03-31', 'approved', now(), :uRuns, now(), :uPay);
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:review, 'submitted', NULL, NULL)), 'error 55000', 'not undone after the year''s last run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:submit, 'hra', 240000), format(:attach, 'hra', '{00000000-0000-7000-8000-000000008307}')), 'error 55000', 'nor submitted');
SELECT pg_temp.assert_eq((SELECT has_function_privilege('public', 'app.tax_year_payroll_closed(integer)', 'EXECUTE')), false, 'not executable by PUBLIC');
