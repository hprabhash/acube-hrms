-- Migration 00046 (IMP-105, TAX-001, TAX-003): tax declarations. An employee writes only their
-- own; payroll readers read everyone's; a write outside the company's window is refused; payroll
-- changes someone's only with a reason in the same transaction, never their own; each submission
-- is copied, append-only. Red first: before 00046 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-0000000012a1'''
\set uView '''00000000-0000-7000-8000-0000000012a2'''
\set payEmp '''00000000-0000-7000-8000-0000000012b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'decl-pay@tenant-a.example', 'Payroll', 'active'),
  (:uView, :A, 'decl-view@tenant-a.example', 'Viewer', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:payEmp, :A, :uPay, 'ATS-000120', 'Pay', 'Person', '2025-01-06', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000012d1', :A, 'decl_pay_test', 'Declaration payroll test', false, false),
  ('00000000-0000-7000-8000-0000000012d2', :A, 'decl_view_test', 'Declaration viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000012d1', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000012d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000012d2', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000012e1', :A, :uPay, '00000000-0000-7000-8000-0000000012d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000012e2', :A, :uView, '00000000-0000-7000-8000-0000000012d2', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set asha_tok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set pay '''6666666666666666666666666666666666666666666666666666666666666666'''
\set view '''7777777777777777777777777777777777777777777777777777777777777777'''
\set declare '$q$INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, regime, c80_ppf, rent_monthly, rent_metro) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, 2026, ''old'', 50000, 20000, true) RETURNING ''declared''$q$'
\set reason '$q$INSERT INTO tax_declaration_changes (tenant_id, employee_id, tax_year, reason) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, 2026, %L) RETURNING ''noted''$q$'

-- Own only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:declare, :asha)), 'declared', 'Asha declares for herself');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:declare, :payEmp)), 'error 55000', 'not for a colleague (refused by the reason rule, before row security)');
SELECT pg_temp.assert_eq((SELECT updated_by::text || ' ' || status FROM tax_declarations WHERE employee_id = :asha),
  '00000000-0000-7000-8000-0000000000a1 draft', 'the writer is the caller, a draft');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE tax_declarations SET c80_ppf = -1 RETURNING 'x'$q$), 'error 23514', 'no negative amounts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE tax_declarations SET previous_tds = 5000 RETURNING 'x'$q$), 'error 23514', 'previous-employer figures need the flag');

-- Reading.
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$SELECT count(*)::text FROM tax_declarations WHERE employee_id = %L$q$, :asha)), '0', 'a run viewer does not read declarations');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT count(*)::text FROM tax_declarations WHERE employee_id = %L$q$, :asha)), '1', 'payroll reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), $q$SELECT count(*)::text FROM tax_declarations$q$), '0', 'another company does not');

-- Submitting copies; editing afterwards does not change the copy.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE tax_declarations SET status = 'submitted' RETURNING 'submitted'$q$), 'submitted', 'Asha submits');
SELECT pg_temp.assert_eq((SELECT count(*)::text || ' ' || max(c80_ppf)::text FROM tax_declaration_submissions WHERE employee_id = :asha), '1 50000.00', 'one copy');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE tax_declarations SET status = 'draft', c80_ppf = 90000 RETURNING 'edited'$q$), 'edited', 'and edits again');
SELECT pg_temp.assert_eq((SELECT count(*)::text || ' ' || max(c80_ppf)::text FROM tax_declaration_submissions WHERE employee_id = :asha), '1 50000.00', 'the copy is unchanged');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$INSERT INTO tax_declaration_submissions (id, tenant_id, employee_id, tax_year, declaration_id, submitted_at) SELECT uuidv7(), tenant_id, employee_id, tax_year, id, now() FROM tax_declarations RETURNING 'x'$q$), 'error 42501', 'nobody writes copies');
SELECT pg_temp.assert_fails(format($q$UPDATE tax_declaration_submissions SET c80_ppf = 1 WHERE employee_id = %L$q$, :asha), 'P0001', 'copies are never changed');
SELECT pg_temp.assert_fails(format($q$DELETE FROM tax_declarations WHERE employee_id = %L$q$, :asha), 'P0001', 'declarations are never deleted');

-- The window.
INSERT INTO tax_declaration_windows (tenant_id, tax_year, opens_on, closes_on, proofs_due, updated_by) VALUES (:A, 2026, '2026-04-01', '2026-04-30', '2026-05-31', :uPay);
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE tax_declarations SET c80_ppf = 1000 RETURNING 'x'$q$), 'error 55000', 'after the window an employee cannot change it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$UPDATE tax_declaration_windows SET closes_on = '2027-01-15', proofs_due = '2027-01-31' RETURNING 'x'$q$), 'ok', 'a viewer cannot move the window (no row is theirs to change)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE tax_declaration_windows SET closes_on = '2027-01-15', proofs_due = '2027-01-31' RETURNING 'moved'$q$), 'moved', 'payroll settings may');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE tax_declaration_windows SET opens_on = '2026-03-15' RETURNING 'x'$q$), 'error 23514', 'a window opens within the tax year, from 1 April (Codex review)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE tax_declarations SET c80_ppf = 1000 RETURNING 'reopened'$q$), 'reopened', 'and Asha may edit again');
UPDATE tax_declaration_windows SET opens_on = '2026-04-01', closes_on = '2026-04-30', proofs_due = '2026-05-31' WHERE tenant_id = :A;

-- Payroll changes someone's declaration only with a reason, in the same transaction.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE tax_declarations SET c80_ppf = 150000 WHERE employee_id = %L RETURNING 'x'$q$, :asha)), 'error 55000', 'not without a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:reason, :asha, 'no')), 'error 23514', 'a reason of at least 3 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:reason, :asha, 'PPF statement received late'),
  format($q$UPDATE tax_declarations SET c80_ppf = 150000, status = 'submitted' WHERE employee_id = %L RETURNING 'changed'$q$, :asha)), 'changed', 'with one');
SELECT pg_temp.assert_eq((SELECT count(*)::text || ' ' || max(c80_ppf)::text FROM tax_declaration_submissions WHERE employee_id = :asha), '2 150000.00', 'submitted by payroll: a new copy');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:declare, :payEmp)), 'error 55000', 'payroll''s own declaration is an employee''s, held to the window');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:reason, :payEmp, 'My own change')), 'error 42501', 'nor give itself a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$SELECT count(*)::text FROM tax_declaration_changes$q$), '1', 'Asha sees why her declaration changed');
SELECT pg_temp.assert_fails($q$DELETE FROM tax_declaration_changes$q$, 'P0001', 'reasons are never deleted');
