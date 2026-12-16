-- Migration 00070 (IMP-150, ADM-001): what the Integrations page counts, and the template test.
-- app.notification_delivery_summary(days): the bound company's email deliveries by state, with a
-- suppression's reason code only, never a recipient, subject, body or provider text; all-branch
-- organization.settings.manage only. app.google_linked_user_count(): a count of the company's
-- active users with a Google link, same right. app.app_send_template_test(type): one encrypted
-- outbox row to the caller alone, no notification, audited with the type only. Red first: before
-- 00070 none of these exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uMgr '''00000000-0000-7000-8000-0000000094a1'''
\set uBr '''00000000-0000-7000-8000-0000000094a2'''
\set uX '''00000000-0000-7000-8000-0000000094a3'''
\set uOff '''00000000-0000-7000-8000-0000000094a4'''
\set uBM '''00000000-0000-7000-8000-0000000094b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'int-admin@tenant-a.example', 'Ira Admin', 'active'),
  (:uBr, :A, 'int-branch@tenant-a.example', 'Ishan Branch', 'active'),
  (:uX, :A, 'int-person@tenant-a.example', 'Indu Person', 'active'),
  (:uOff, :A, 'int-gone@tenant-a.example', 'Ilan Gone', 'active'),
  (:uBM, :B, 'int-admin@tenant-b.example', 'Bina Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000094d1', :A, 'int_settings_test', 'Integrations test', false, false),
  ('00000000-0000-7000-8000-0000000094d2', :B, 'int_settings_test', 'Integrations test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000094d1', 'organization.settings.manage', 'use'),
  (:B, '00000000-0000-7000-8000-0000000094d2', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000094e1', :A, :uMgr, '00000000-0000-7000-8000-0000000094d1', true, :uMgr),
  ('00000000-0000-7000-8000-0000000094e2', :A, :uBr, '00000000-0000-7000-8000-0000000094d1', false, :uMgr),
  ('00000000-0000-7000-8000-0000000094e3', :B, :uBM, '00000000-0000-7000-8000-0000000094d2', true, :uBM);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-0000000094e2', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uX, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, :uBM, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set mgr '''6666666666666666666666666666666666666666666666666666666666666666'''
\set branch '''7777777777777777777777777777777777777777777777777777777777777777'''
\set person '''8888888888888888888888888888888888888888888888888888888888888888'''
\set bmgr '''9999999999999999999999999999999999999999999999999999999999999999'''

-- 1. Grants: acube_app only, never acube_auth or PUBLIC.
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.notification_delivery_summary(integer)', 'EXECUTE')
  AND has_function_privilege('acube_app', 'app.google_linked_user_count()', 'EXECUTE')
  AND has_function_privilege('acube_app', 'app.app_send_template_test(text)', 'EXECUTE'), true, 'acube_app runs the three functions');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.notification_delivery_summary(integer)', 'EXECUTE')
  OR has_function_privilege('acube_auth', 'app.google_linked_user_count()', 'EXECUTE')
  OR has_function_privilege('acube_auth', 'app.app_send_template_test(text)', 'EXECUTE'), false, 'acube_auth runs none of them');

-- 2. The delivery summary: this company's deliveries of the window, by state and reason code.
INSERT INTO notifications (id, tenant_id, recipient_user_id, notification_type, category, title, link_path) VALUES
  ('00000000-0000-7000-8000-0000000094f1', :A, :uX, 'leave.requested', 'approvals', 'A leave request is waiting for your decision', '/team/approvals'),
  ('00000000-0000-7000-8000-0000000094f2', :A, :uX, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll'),
  ('00000000-0000-7000-8000-0000000094f3', :A, :uX, 'leave.requested', 'approvals', 'A leave request is waiting for your decision', '/team/approvals'),
  ('00000000-0000-7000-8000-0000000094f4', :A, :uX, 'leave.requested', 'approvals', 'A leave request is waiting for your decision', '/team/approvals'),
  ('00000000-0000-7000-8000-0000000094f5', :A, :uX, 'leave.requested', 'approvals', 'A leave request is waiting for your decision', '/team/approvals'),
  ('00000000-0000-7000-8000-0000000094f6', :B, :uBM, 'leave.requested', 'approvals', 'A leave request is waiting for your decision', '/team/approvals');
INSERT INTO notification_deliveries (tenant_id, notification_id, channel, status, last_error, provider, provider_message_id, created_at) VALUES
  (:A, '00000000-0000-7000-8000-0000000094f1', 'email', 'accepted', NULL, 'fake', 'msg-int-1', now() - interval '1 day'),
  (:A, '00000000-0000-7000-8000-0000000094f2', 'email', 'suppressed', 'preference', NULL, NULL, now() - interval '2 days'),
  (:A, '00000000-0000-7000-8000-0000000094f3', 'email', 'failed', 'smtp said int-person@tenant-a.example is unknown', NULL, NULL, now() - interval '3 days'),
  (:A, '00000000-0000-7000-8000-0000000094f4', 'email', 'suppressed', 'some provider text', NULL, NULL, now() - interval '1 hour'),
  (:A, '00000000-0000-7000-8000-0000000094f5', 'email', 'accepted', NULL, NULL, NULL, now() - interval '8 days'),
  (:B, '00000000-0000-7000-8000-0000000094f6', 'email', 'queued', NULL, NULL, NULL, now());
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, 'SELECT coalesce(string_agg(status || coalesce(''/'' || reason, '''') || ''='' || deliveries, '','' ORDER BY status, reason NULLS FIRST), ''none'') FROM app.notification_delivery_summary(7)'), 'accepted=1,failed=1,suppressed=1,suppressed/preference=1',
  'the last 7 days of this company by state; a reason code only, never free text; an older delivery is left out');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bmgr, 'SELECT coalesce(string_agg(status || coalesce(''/'' || reason, '''') || ''='' || deliveries, '','' ORDER BY status, reason NULLS FIRST), ''none'') FROM app.notification_delivery_summary(7)'), 'queued=1', 'Tenant B sees only its own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, 'SELECT coalesce(string_agg(status || coalesce(''/'' || reason, '''') || ''='' || deliveries, '','' ORDER BY status, reason NULLS FIRST), ''none'') FROM app.notification_delivery_summary(7)'), 'error 42501', 'a branch-limited settings manager is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:person, 'SELECT coalesce(string_agg(status || coalesce(''/'' || reason, '''') || ''='' || deliveries, '','' ORDER BY status, reason NULLS FIRST), ''none'') FROM app.notification_delivery_summary(7)'), 'error 42501', 'a person without the right is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, 'SELECT count(*)::text FROM app.notification_delivery_summary(0)'), 'error 22023', 'a window of 0 days is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, 'SELECT count(*)::text FROM app.notification_delivery_summary(32)'), 'error 22023', 'a window over 31 days is refused');
SELECT pg_temp.assert_eq((SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE oid = 'app.notification_delivery_summary(integer)'::regprocedure),
  'p_days,status,reason,deliveries', 'the summary returns a state, a reason code and a count, nothing personal');
SELECT pg_temp.assert_fails($$SELECT * FROM app.notification_delivery_summary(7)$$, '42501', 'no bound session');

-- 3. The linked-user count: active users of this company only.
INSERT INTO external_identities (tenant_id, user_id, issuer, subject, email_at_link) VALUES
  (:A, :uX, 'https://accounts.google.com', 'google-subject-int-x', 'int-person@tenant-a.example'),
  (:A, :uOff, 'https://accounts.google.com', 'google-subject-int-off', 'int-gone@tenant-a.example');
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :uOff;
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, 'SELECT app.google_linked_user_count()::text'), '1', 'one active linked user; a disabled one is not counted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bmgr, 'SELECT app.google_linked_user_count()::text'), '1', 'Tenant B counts only its own (Bala''s fixture link)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, 'SELECT app.google_linked_user_count()::text'), 'error 42501', 'a branch-limited settings manager is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:person, 'SELECT app.google_linked_user_count()::text'), 'error 42501', 'a person without the right is refused');

-- 4. The template test: no mailer key, nothing is queued.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.app_send_template_test('loan.approved')$q$), 'not_configured', 'without a mailer key nothing is queued');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'template_test'), 0::bigint, 'no outbox row');

\i db/tests/_mailer_key.sql
RESET ROLE;
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.app_send_template_test('loan.approved')$q$), 'queued', 'a test of a template is queued');
SELECT pg_temp.assert_eq((SELECT tenant_id::text || ' ' || user_id::text || ' ' || (source_kind = 'template_test' AND source_id IS NOT NULL)::text || ' ' || (length(payload_ciphertext) > 0)::text
  FROM app.auth_email_outbox WHERE kind = 'template_test'), :A || ' ' || :uMgr || ' true true',
  'one encrypted outbox row, to the caller alone, its own source (no notification)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'template_test'
  AND position(convert_to('Divya', 'UTF8') IN payload_ciphertext) > 0), 0::bigint, 'the payload is not stored in the clear');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE notification_type = 'loan.approved' AND recipient_user_id = :uMgr), 0::bigint,
  'no notification is written');
SELECT pg_temp.assert_eq((SELECT actor_user_id::text || ' ' || action || ' ' || details::text FROM audit_events WHERE action = 'notification.template_tested'),
  :uMgr || ' notification.template_tested {"notificationType": "loan.approved"}', 'audited with the type only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.app_send_template_test('exit.confirmed')$q$), 'queued', 'a mandatory email may be tested');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.app_send_template_test('no.such_type')$q$), 'error 22023', 'an unknown type is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT app.app_send_template_test(%L)$q$,
  (SELECT notification_type FROM app.notification_types WHERE NOT email ORDER BY position LIMIT 1))), 'error 22023', 'a type that sends no email is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, $q$SELECT app.app_send_template_test('loan.approved')$q$), 'error 42501', 'a branch-limited settings manager is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:person, $q$SELECT app.app_send_template_test('loan.approved')$q$), 'error 42501', 'a person without the right is refused');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'template_test'), 2::bigint, 'only the two allowed tests were queued');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'template_test' AND tenant_id = :B), 0::bigint, 'nothing for another company');

