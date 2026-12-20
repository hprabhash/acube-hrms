-- Migration 00129 (Z-21g, KL-112 and KL-108; owner decision D-10): the employee is told when payroll
-- asks for more on a tax proof or rejects it, and payroll may remind the people whose proofs are
-- outstanding (the design's "Send reminders", ProofVerification.dc.html L2253). Each reminder is
-- recorded, so the screen shows the last one and the API sends at most one a day. Red first: before
-- 00129 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uPay '''00000000-0000-7000-8000-0000000151a1'''
\set uView '''00000000-0000-7000-8000-0000000151a2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'notice-pay@tenant-a.example', 'Payroll', 'active'),
  (:uView, :A, 'notice-view@tenant-a.example', 'Viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000151d1', :A, 'notice_pay_test', 'Notice payroll test', false, false),
  ('00000000-0000-7000-8000-0000000151d2', :A, 'notice_view_test', 'Notice viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000151d1', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000151d2', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000151e1', :A, :uPay, '00000000-0000-7000-8000-0000000151d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000151e2', :A, :uView, '00000000-0000-7000-8000-0000000151d2', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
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

-- The three notices: payroll's category, emailed unless the person turns payroll email off, to the
-- employee's payroll page; the reminder's title carries the due date only.
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws('|', notification_type, category, title, link_path, email, mandatory), ';' ORDER BY position)
    FROM app.notification_types WHERE notification_type LIKE 'tax.proof%'),
  'tax.proof_needs_info|payroll|Payroll asked for more on a tax proof you submitted|/me/payroll|t|f;'
  || 'tax.proof_rejected|payroll|Payroll rejected a tax proof you submitted|/me/payroll|t|f;'
  || 'tax.proof_reminder|payroll|Submit your tax proofs by {date}|/me/payroll|t|f',
  'the tax proof notices');

-- The reminders' record: payroll writes its own, readers of declarations read them; nobody changes one.
\set remind 'INSERT INTO tax_proof_reminders (tenant_id, tax_year, recipients, sent_by) VALUES (%L, 2026, %s, %L) RETURNING recipients::text'
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:'remind', :A, 22, :uPay)), '22', 'payroll records a reminder to 22 people');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:'remind', :A, 3, :uView)), 'error 42501', 'only as oneself');
ROLLBACK;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:'remind', :A, 3, '00000000-0000-7000-8000-0000000000a1')), 'error 42501', 'an employee sends none');
ROLLBACK;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:'remind', :A, -1, :uPay)), 'error 23514', 'a count is never negative');
ROLLBACK;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT string_agg(concat_ws(' ', tax_year, recipients, sent_by), ',') FROM tax_proof_reminders$q$),
  '2026 22 00000000-0000-7000-8000-0000000151a1', 'payroll reads them');
ROLLBACK;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM tax_proof_reminders$q$), '0', 'a run viewer does not');
ROLLBACK;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE tax_proof_reminders SET recipients = 1 RETURNING 'x'$q$), 'error 42501', 'nor changes one');
ROLLBACK;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$DELETE FROM tax_proof_reminders RETURNING 'x'$q$), 'error 42501', 'nor deletes one');
ROLLBACK;
