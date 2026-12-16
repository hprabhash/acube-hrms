-- Migration 00082 (IMP-172, IMP-173; owner decision 2026-12-16 items 20 and 27; KL-28, KL-108): the
-- company's email sending settings and the mailer's retries. email_sender_settings: one row per
-- company, sending off by default, the sender name, address and reply-to, read and changed by an
-- all-branch org admin only, versioned and lockable (area email). The per-type email templates are
-- versioned and locked with the notifications area. app.notify suppresses a notification email with
-- sending_off while the company's sending is off. app.app_send_email_test(server): one encrypted
-- test email to the caller alone, recorded and audited. The mailer: the claim suppresses queued
-- notification emails of a company whose sending is off and skips a row waiting for its retry;
-- app.mailer_mark_failed waits with backoff or dead-letters under the lease, with a reason code;
-- app.mailer_sender_of gives the sender settings under the lease only; a sent test send records its
-- acceptance. Red first: before 00082 none of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set uAdm '''00000000-0000-7000-8000-0000000106a1'''
\set uBr '''00000000-0000-7000-8000-0000000106a2'''
\set uX '''00000000-0000-7000-8000-0000000106a3'''
\set uBAdm '''00000000-0000-7000-8000-0000000106b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAdm, :A, 'es-admin@tenant-a.example', 'Esha Admin', 'active'),
  (:uBr, :A, 'es-branch@tenant-a.example', 'Eshan Branch', 'active'),
  (:uX, :A, 'es-person@tenant-a.example', 'Ela Person', 'active'),
  (:uBAdm, :B, 'es-admin@tenant-b.example', 'Bina Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000106d1', :A, 'es_settings_test', 'Email sending test', false, false),
  ('00000000-0000-7000-8000-0000000106d2', :B, 'es_settings_test', 'Email sending test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000106d1', 'organization.settings.manage', 'use'),
  (:B, '00000000-0000-7000-8000-0000000106d2', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000106e1', :A, :uAdm, '00000000-0000-7000-8000-0000000106d1', true, :uAdm),
  ('00000000-0000-7000-8000-0000000106e2', :A, :uBr, '00000000-0000-7000-8000-0000000106d1', false, :uAdm),
  ('00000000-0000-7000-8000-0000000106e3', :B, :uBAdm, '00000000-0000-7000-8000-0000000106d2', true, :uBAdm);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-0000000106e2', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAdm, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uX, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, :uBAdm, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set adm '''6666666666666666666666666666666666666666666666666666666666666666'''
\set branch '''7777777777777777777777777777777777777777777777777777777777777777'''
\set person '''8888888888888888888888888888888888888888888888888888888888888888'''
\set badm '''9999999999999999999999999999999999999999999999999999999999999999'''

-- 1. Every company has its row, sending off; the area email with its baseline.
SELECT pg_temp.assert_eq((SELECT count(*) FROM tenants t WHERE NOT EXISTS (SELECT 1 FROM email_sender_settings s WHERE s.tenant_id = t.id)),
  0::bigint, 'every company has its email sender row');
SELECT pg_temp.assert_eq((SELECT bool_or(sending_enabled) OR bool_or(from_name IS NOT NULL OR from_address IS NOT NULL OR reply_to IS NOT NULL)
  FROM email_sender_settings), false, 'sending is off by default, with no sender of its own');
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone) VALUES ('00000000-0000-7000-8000-0000000106c1', 'Email New Co', 'email-new-co', 'ENC', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT sending_enabled FROM email_sender_settings WHERE tenant_id = '00000000-0000-7000-8000-0000000106c1'), false,
  'a new company gets its row, sending off');
SELECT pg_temp.assert_eq((SELECT owner_permission || ' ' || period_kind || ' ' || statutory || ' ' || array_to_string(lock_tables, ',') || ' ' || screen_path
  FROM app.policy_setting_areas WHERE key = 'email'), 'organization.settings.manage none false email_sender_settings /admin/integrations/email-sending',
  'the area email: org admins, no period, the one table');
SELECT pg_temp.assert_eq((SELECT version || ' ' || (changed_by IS NULL) || ' ' || (value->>'sending_enabled') FROM policy_setting_versions WHERE tenant_id = :A AND area = 'email'),
  '1 true false', 'the baseline version records sending off');
SELECT pg_temp.assert_eq((SELECT array_to_string(lock_tables, ',') FROM app.policy_setting_areas WHERE key = 'notifications'),
  'notification_settings,notification_templates', 'the notifications area covers the per-type templates too');

-- 2. Grants and row security.
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'email_sender_settings', 'SELECT')
  AND has_column_privilege('acube_app', 'email_sender_settings', 'sending_enabled', 'UPDATE')
  AND NOT has_column_privilege('acube_app', 'email_sender_settings', 'tenant_id', 'UPDATE')
  AND NOT has_table_privilege('acube_app', 'email_sender_settings', 'INSERT')
  AND NOT has_table_privilege('acube_app', 'email_sender_settings', 'DELETE'), true, 'acube_app reads and changes the four values only');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'email_test_sends', 'SELECT')
  AND NOT has_table_privilege('acube_app', 'email_test_sends', 'INSERT')
  AND NOT has_table_privilege('acube_app', 'email_test_sends', 'UPDATE'), true, 'acube_app reads test sends; only the functions write them');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_table_privilege(r, 'email_sender_settings', 'SELECT') OR has_table_privilege(r, 'email_test_sends', 'SELECT')
      OR has_function_privilege(r, 'app.app_send_email_test(text)', 'EXECUTE')), NULL::text, 'no other runtime role reads them or sends a test');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker']) r
   WHERE has_function_privilege(r, 'app.mailer_mark_failed(uuid, uuid, text, boolean)', 'EXECUTE')
      OR has_function_privilege(r, 'app.mailer_sender_of(uuid, uuid)', 'EXECUTE')), NULL::text, 'only acube_mailer marks failures and reads the sender');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, 'SELECT tenant_id::text || '' '' || sending_enabled FROM email_sender_settings'), :A || ' false',
  'an org admin reads their own company''s row');
SELECT pg_temp.assert_eq(pg_temp.as_app(:badm, 'SELECT string_agg(tenant_id::text, '','') FROM email_sender_settings'), :B, 'Tenant B sees only its own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, 'SELECT count(*)::text FROM email_sender_settings'), '0', 'a branch-limited settings manager sees nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:person, 'SELECT count(*)::text FROM email_sender_settings'), '0', 'a person without the right sees nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, 'WITH u AS (UPDATE email_sender_settings SET sending_enabled = true RETURNING 1) SELECT count(*)::text FROM u'), '0',
  'a branch-limited settings manager changes nothing');

-- 3. Values are checked: no line break, angle bracket or quote in the name; plain addresses only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE email_sender_settings SET from_name = E'HR\r\nBcc: x@elsewhere.example' RETURNING 'ok'$q$), 'error 23514', 'a line break in the name is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE email_sender_settings SET from_name = 'HR <hr@elsewhere.example>' RETURNING 'ok'$q$), 'error 23514', 'an address in the name is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE email_sender_settings SET from_address = 'hr@acube.example, x@elsewhere.example' RETURNING 'ok'$q$), 'error 23514', 'two addresses are refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE email_sender_settings SET reply_to = E'hr@acube.example\nBcc: x@elsewhere.example' RETURNING 'ok'$q$), 'error 23514', 'a line break in the reply-to is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE email_sender_settings SET from_address = '"q"@acube.example' RETURNING 'ok'$q$), 'error 23514', 'a quoted local part is refused');

-- 4. A change is a version; a lock refuses the next.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE email_sender_settings SET sending_enabled = true, from_name = 'Tenant A People Team', from_address = 'people@mail.acube.example', reply_to = 'people-desk@tenant-a.example' RETURNING 'ok'$q$), 'ok', 'an org admin changes the settings');
SELECT pg_temp.assert_eq((SELECT version || ' ' || source || ' ' || (changed_by = :uAdm) || ' ' || (value->>'sending_enabled') || ' ' || (value->>'from_name')
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'email' ORDER BY version DESC LIMIT 1),
  '2 Company setting true true Tenant A People Team', 'the change is version 2, by the admin');
SELECT pg_temp.assert_eq((SELECT value ? 'updated_at' OR value ? 'tenant_id' FROM policy_setting_versions WHERE tenant_id = :A AND area = 'email' AND version = 2),
  false, 'the version holds the values only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('email', 'Sender agreed with the auditors')$q$), 'locked', 'an org admin locks the area');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE email_sender_settings SET sending_enabled = false RETURNING 'ok'$q$), 'error ACB11', 'a locked area refuses a change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('email', 'Sender review finished')$q$), 'unlocked', 'and unlocks it');

-- 5. The per-type templates are versioned with the notifications area and locked with it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$INSERT INTO notification_templates (tenant_id, notification_type, subject, intro, enabled)
  VALUES (app.current_tenant_id(), 'loan.approved', 'Loan news', 'Hi {first_name}.', false) RETURNING 'ok'$q$), 'ok', 'an org admin turns one type''s email off');
SELECT pg_temp.assert_eq((SELECT (value->'notification_templates'->0->>'notification_type') || ' ' || (value->'notification_templates'->0->>'enabled') || ' ' || source
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'notifications' ORDER BY version DESC LIMIT 1),
  'loan.approved false Company setting', 'the template change is a version of the notifications area');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('notifications', 'Email types agreed with HR')$q$), 'locked', 'an org admin locks notifications');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE notification_templates SET enabled = true WHERE notification_type = 'loan.approved' RETURNING 'ok'$q$), 'error ACB11',
  'a locked notifications area refuses a template change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('notifications', 'Email types review finished')$q$), 'unlocked', 'and unlocks it');
-- A covered table with an id still reads in id order (its versions are unchanged).
SELECT pg_temp.assert_eq(app.policy_setting_snapshot(:A, 'claims')->'claim_types',
  (SELECT coalesce(jsonb_agg(to_jsonb(c) - ARRAY['tenant_id', 'updated_at', 'updated_by', 'version', 'created_at', 'created_by'] ORDER BY c.id), '[]'::jsonb)
     FROM claim_types c WHERE c.tenant_id = :A), 'tables with an id are ordered by id as before');

-- 6. The SMTP test send: nothing without a mailer key.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.app_send_email_test('smtp.acube.example:587')$q$), 'not_configured', 'without a mailer key nothing is queued');
SELECT pg_temp.assert_eq((SELECT count(*) FROM email_test_sends), 0::bigint, 'no test send is recorded');

-- 7. app.notify without a key: not_configured, as before (sending is on for Tenant A now).
UPDATE email_sender_settings SET sending_enabled = false WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format($q$SELECT app.notify('leave.approved', ARRAY[%L]::uuid[], NULL, NULL, true)::text$q$, :uX)), '1', 'notified');
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || d.last_error FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
  WHERE n.recipient_user_id = :uX AND n.notification_type = 'leave.approved'), 'suppressed not_configured', 'no key: not configured comes first');

\i db/tests/_mailer_key.sql
RESET ROLE;

-- 8. With a key and the company's sending off, the email is suppressed (sending_off); on, it is queued.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format($q$SELECT app.notify('loan.rejected', ARRAY[%L]::uuid[], NULL, NULL, true)::text$q$, :uX)), '1', 'notified');
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || d.last_error FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
  WHERE n.recipient_user_id = :uX AND n.notification_type = 'loan.rejected'), 'suppressed sending_off', 'sending off: suppressed, never queued');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format($q$SELECT app.notify('exit.resignation_decided', ARRAY[%L]::uuid[], NULL, NULL, false)::text$q$, :uX)), '1', 'notified');
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || d.last_error FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
  WHERE n.recipient_user_id = :uX AND n.notification_type = 'exit.resignation_decided'), 'suppressed sending_off', 'off means off, for a mandatory email too');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'notification' AND user_id = :uX), 0::bigint, 'nothing was queued');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, 'SELECT string_agg(status || coalesce(''/'' || reason, '''') || ''='' || deliveries, '','' ORDER BY status, reason NULLS FIRST) FROM app.notification_delivery_summary(7)'),
  'suppressed/not_configured=1,suppressed/sending_off=2', 'the summary counts sending_off');
UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format($q$SELECT app.notify('claim.rejected', ARRAY[%L]::uuid[], NULL, NULL, true)::text$q$, :uX)), '1', 'notified');
SELECT pg_temp.assert_eq((SELECT d.status FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
  WHERE n.recipient_user_id = :uX AND n.notification_type = 'claim.rejected'), 'queued', 'sending on: queued');
SELECT n.id AS nq FROM notifications n WHERE n.recipient_user_id = :uX AND n.notification_type = 'claim.rejected' \gset

-- 9. The test send with a key: one encrypted row to the caller alone, recorded and audited.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.app_send_email_test('smtp.acube.example:587')$q$), 'queued', 'a test send is queued');
SELECT pg_temp.assert_eq((SELECT t.requested_by::text || ' ' || t.server || ' ' || (t.accepted_at IS NULL) || ' ' || o.user_id::text || ' ' || o.source_kind
  FROM email_test_sends t JOIN app.auth_email_outbox o ON o.source_id = t.id AND o.kind = 'email_test'),
  :uAdm || ' smtp.acube.example:587 true ' || :uAdm || ' email_test', 'recorded for the server, to the caller alone');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'email_test'
  AND (position(convert_to('Esha', 'UTF8') IN payload_ciphertext) > 0 OR position(convert_to('Tenant A', 'UTF8') IN payload_ciphertext) > 0)), 0::bigint,
  'the payload is not stored in the clear');
SELECT pg_temp.assert_eq((SELECT actor_user_id::text || ' ' || entity_type || ' ' || details::text FROM audit_events WHERE action = 'email.test_requested'),
  :uAdm || ' email_test_send {}', 'audited, with nothing in the details');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.app_send_email_test(E'smtp.acube.example:587\r\nX')$q$), 'error 22023', 'a server is host:port only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.app_send_email_test('user:pw@smtp.acube.example:587')$q$), 'error 22023', 'never credentials');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, $q$SELECT app.app_send_email_test('smtp.acube.example:587')$q$), 'error 42501', 'a branch-limited settings manager is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:person, $q$SELECT app.app_send_email_test('smtp.acube.example:587')$q$), 'error 42501', 'a person without the right is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:badm, 'SELECT count(*)::text FROM email_test_sends'), '0', 'Tenant B sees no test send of Tenant A');
SELECT pg_temp.assert_eq(pg_temp.as_app(:person, 'SELECT count(*)::text FROM email_test_sends'), '0', 'a person sees no test send');

-- 10. The mailer. Rows of Tenant B with its sending off are suppressed at the claim.
INSERT INTO notifications (id, tenant_id, recipient_user_id, notification_type, category, title, link_path) VALUES
  ('00000000-0000-7000-8000-0000000106f1', :B, :uBAdm, 'leave.approved', 'approvals', 'Your leave request was approved', '/leave');
INSERT INTO notification_deliveries (tenant_id, notification_id, channel, status) VALUES (:B, '00000000-0000-7000-8000-0000000106f1', 'email', 'queued');
INSERT INTO app.auth_email_outbox (id, tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id, created_at) VALUES
  ('00000000-0000-7000-8000-0000000106f2', :B, :uBAdm, 'notification', '\x0b', 'notification', '00000000-0000-7000-8000-0000000106f1', now() - interval '1 hour');
UPDATE app.auth_email_outbox SET created_at = now() - interval '30 minutes' WHERE source_id = :'nq';
SET ROLE acube_mailer;
SELECT id AS c1, lease_id AS l1, kind AS k1 FROM app.mailer_claim_next() \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'k1'::text, 'notification', 'Tenant A''s notification is claimed');
SELECT pg_temp.assert_eq((SELECT source_id FROM app.auth_email_outbox WHERE id = :'c1'), :'nq'::uuid, 'the queued one of Tenant A, sending on');
SELECT pg_temp.assert_eq((SELECT (o.failed_at IS NOT NULL) || ' ' || o.last_error || ' ' || d.status || ' ' || d.last_error
  FROM app.auth_email_outbox o JOIN notification_deliveries d ON d.notification_id = o.source_id WHERE o.id = '00000000-0000-7000-8000-0000000106f2'),
  'true sending_off suppressed sending_off', 'Tenant B''s, its sending off, was suppressed at the claim, never claimed');

-- The sender settings, under the lease only.
SET ROLE acube_mailer;
SELECT pg_temp.assert_eq((SELECT sending_enabled || ' ' || from_name || ' ' || from_address || ' ' || reply_to FROM app.mailer_sender_of(:'c1', :'l1')),
  'true Tenant A People Team people@mail.acube.example people-desk@tenant-a.example', 'the company''s sender under the lease');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.mailer_sender_of(:'c1', gen_random_uuid())), 0::bigint, 'nothing without the lease');
SELECT pg_temp.assert_fails($$SELECT * FROM public.email_sender_settings$$, '42501', 'the mailer cannot read the settings table');

-- A retryable failure waits (1 minute after the first attempt), under the lease only.
SELECT pg_temp.assert_eq(app.mailer_mark_failed(:'c1', gen_random_uuid(), 'rcpt_451', false), false, 'another lease cannot mark a failure');
SELECT pg_temp.assert_fails(format($q$SELECT app.mailer_mark_failed(%L, %L, 'Mailbox asha@tenant-a.example full', false)$q$, :'c1', :'l1'), '22023', 'a reason is a code, never text');
SELECT pg_temp.assert_eq(app.mailer_mark_failed(:'c1', :'l1', 'rcpt_451', false), true, 'the lease holder records a retryable failure');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.mailer_claim_next() WHERE id = :'c1'), 0::bigint, 'a row waiting for its retry is not claimed');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT attempts || ' ' || (failed_at IS NULL) || ' ' || (lease_id IS NULL) || ' ' || last_error || ' '
  || (next_attempt_at BETWEEN clock_timestamp() + interval '55 seconds' AND clock_timestamp() + interval '61 seconds')
  FROM app.auth_email_outbox WHERE id = :'c1'), '1 true true rcpt_451 true', 'one attempt, waiting a minute, lease released');
SELECT pg_temp.assert_eq((SELECT status FROM notification_deliveries WHERE notification_id = :'nq'), 'queued', 'the delivery stays queued while it waits');

-- The retry is due; a permanent failure dead-letters it and the delivery reads failed.
UPDATE app.auth_email_outbox SET next_attempt_at = clock_timestamp() - interval '1 second' WHERE id = :'c1';
SET ROLE acube_mailer;
SELECT id AS c2, lease_id AS l2, attempt AS at2 FROM app.mailer_claim_next() WHERE kind = 'notification' \gset
SELECT pg_temp.assert_eq(:'c2'::uuid, :'c1'::uuid, 'the due retry is claimed');
SELECT pg_temp.assert_eq(:at2::int, 2, 'as the second attempt');
SELECT pg_temp.assert_eq(app.mailer_mark_failed(:'c2', :'l2', 'rcpt_550', true), true, 'a permanent failure');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT (failed_at IS NOT NULL) || ' ' || last_error || ' ' || (next_attempt_at IS NULL) FROM app.auth_email_outbox WHERE id = :'c1'),
  'true rcpt_550 true', 'dead-lettered with its reason');
SELECT pg_temp.assert_eq((SELECT status || ' ' || last_error FROM notification_deliveries WHERE notification_id = :'nq'), 'failed rcpt_550', 'the delivery reads failed');
SET ROLE acube_mailer;
SELECT pg_temp.assert_eq(app.mailer_mark_failed(:'c2', :'l2', 'rcpt_550', true), false, 'a dead-lettered row is not marked again');
RESET ROLE;

-- The fifth attempt's retryable failure is final. (The claim above that found no c1 leased the test
-- send; its lease has ended, as after a crashed worker.)
UPDATE app.auth_email_outbox SET attempts = 4, created_at = now() - interval '2 hours', lease_expires_at = clock_timestamp() - interval '1 second'
 WHERE kind = 'email_test';
SET ROLE acube_mailer;
SELECT id AS c3, lease_id AS l3, attempt AS at3, kind AS k3 FROM app.mailer_claim_next() \gset
SELECT pg_temp.assert_eq(:'k3' || ' ' || :at3, 'email_test 5', 'the test send at its fifth attempt');
SELECT pg_temp.assert_eq(app.mailer_mark_failed(:'c3', :'l3', 'timeout', false), true, 'a retryable failure on the fifth attempt');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT (o.failed_at IS NOT NULL) || ' ' || o.last_error || ' ' || (t.failed_at IS NOT NULL) || ' ' || (t.accepted_at IS NULL)
  FROM app.auth_email_outbox o JOIN email_test_sends t ON t.id = o.source_id WHERE o.id = :'c3'), 'true timeout true true',
  'the fifth failure dead-letters the row and the test send reads failed');

-- A test send that the server accepts records its acceptance.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.app_send_email_test('smtp.acube.example:587')$q$), 'queued', 'a second test send');
SET ROLE acube_mailer;
SELECT id AS c4, lease_id AS l4 FROM app.mailer_claim_next() WHERE kind = 'email_test' \gset
SELECT pg_temp.assert_eq(app.mailer_mark_sent(:'c4', :'l4'), true, 'the server accepted it');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT (t.accepted_at IS NOT NULL) || ' ' || (t.failed_at IS NULL) FROM email_test_sends t JOIN app.auth_email_outbox o ON o.source_id = t.id WHERE o.id = :'c4'),
  'true true', 'the test send reads accepted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT count(*)::text FROM email_test_sends WHERE accepted_at IS NOT NULL AND server = 'smtp.acube.example:587'$q$), '1',
  'the org admin reads the accepted test for the server');
