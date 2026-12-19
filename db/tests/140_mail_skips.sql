-- Migration 00118 (Z-10; owner decision D-09, 2026-12-20; KL-44): at send time the mailer skips a
-- message to a user whose sign-in is disabled, and every message of a suspended company. Security
-- notices to the account owner are sent anyway: a password reset, the email-change messages and
-- the security notices of the account (email changed, authenticator reset, two-step turned on,
-- Google linked or unlinked, a containment). Each skipped message is recorded as not sent with
-- its reason: the outbox row fails with user_disabled or company_suspended, and a notification's
-- email delivery is suppressed with the same reason, counted by the delivery summary.
\i db/tests/_assertions.sql

\set A '00000000-0000-7000-8000-00000000000a'
\set B '00000000-0000-7000-8000-00000000000b'
\set uD '00000000-0000-7000-8000-0000000140a1'
\set uOk '00000000-0000-7000-8000-0000000140a2'
\set uB '00000000-0000-7000-8000-0000000140b1'
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  (:'uD', :'A', 'off@tenant-a.example', 'Off Person', 'disabled', now()),
  (:'uOk', :'A', 'on@tenant-a.example', 'On Person', 'active', NULL),
  (:'uB', :'B', 'b@tenant-b.example', 'Bee Person', 'active', NULL);
INSERT INTO email_sender_settings (tenant_id, sending_enabled) VALUES (:'A', true), (:'B', true)
  ON CONFLICT (tenant_id) DO UPDATE SET sending_enabled = true;
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :'B';

-- One notification and its queued email delivery for each notification row below.
CREATE TEMP TABLE m (n int, tenant uuid, usr uuid, kind text, ntype text);
INSERT INTO m VALUES
  (1, :'A', :'uD', 'notification', 'loan.rejected'),          -- a disabled user: skipped
  (2, :'A', :'uD', 'password_reset', NULL),                   -- the owner's security notice: sent
  (3, :'A', :'uD', 'notification', 'security.email_changed'), -- the owner's security notice: sent
  (4, :'B', :'uB', 'notification', 'leave.approved'),         -- a suspended company: skipped
  (5, :'B', :'uB', 'email_changed_notice', NULL),             -- the owner's security notice: sent
  (6, :'A', :'uOk', 'notification', 'claim.rejected'),        -- an ordinary message: sent
  (7, :'A', :'uD', 'invitation', NULL),                       -- a disabled user: skipped
  (8, :'B', :'uB', 'notification', 'security.lockouts_alert');-- an alert of a suspended company: skipped
INSERT INTO notifications (id, tenant_id, recipient_user_id, notification_type, category, title, link_path)
SELECT ('00000000-0000-7000-8000-00000014' || lpad(n::text, 4, '0'))::uuid, tenant, usr, ntype, nt.category, nt.title, nt.link_path
  FROM m JOIN app.notification_types nt ON nt.notification_type = m.ntype;
INSERT INTO notification_deliveries (tenant_id, notification_id, channel, status)
SELECT tenant, ('00000000-0000-7000-8000-00000014' || lpad(n::text, 4, '0'))::uuid, 'email', 'queued' FROM m WHERE kind = 'notification';
INSERT INTO app.auth_email_outbox (id, tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id, created_at, recipient_email)
SELECT ('00000000-0000-7000-8000-00000015' || lpad(n::text, 4, '0'))::uuid, tenant, usr, kind, '\x0b',
       CASE WHEN kind = 'notification' THEN 'notification' ELSE 'test_source' END,
       ('00000000-0000-7000-8000-00000014' || lpad(n::text, 4, '0'))::uuid,
       now() - make_interval(mins => 100 - n), CASE WHEN kind = 'email_changed_notice' THEN 'old@tenant-b.example' END
  FROM m;

-- Claim until nothing is left.
CREATE TEMP TABLE claimed (id uuid);
GRANT INSERT, SELECT ON claimed TO acube_mailer;
SET ROLE acube_mailer;
INSERT INTO pg_temp.claimed SELECT id FROM app.mailer_claim_next();
INSERT INTO pg_temp.claimed SELECT id FROM app.mailer_claim_next();
INSERT INTO pg_temp.claimed SELECT id FROM app.mailer_claim_next();
INSERT INTO pg_temp.claimed SELECT id FROM app.mailer_claim_next();
INSERT INTO pg_temp.claimed SELECT id FROM app.mailer_claim_next();
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT string_agg(right(c.id::text, 1), ',' ORDER BY c.id) FROM claimed c), '2,3,5,6',
  'the owner''s security notices and the ordinary message are claimed; the skipped ones never are');
SELECT pg_temp.assert_eq((SELECT string_agg(right(o.id::text, 1) || ':' || o.last_error, ',' ORDER BY o.id) FROM app.auth_email_outbox o
  WHERE o.failed_at IS NOT NULL AND o.tenant_id IN (:'A', :'B')),
  '1:user_disabled,4:company_suspended,7:user_disabled,8:company_suspended', 'each skipped message is recorded as not sent, with its reason');
SELECT pg_temp.assert_eq((SELECT string_agg(right(d.notification_id::text, 1) || ':' || d.status || coalesce('/' || d.last_error, ''), ',' ORDER BY d.notification_id)
  FROM notification_deliveries d WHERE d.tenant_id IN (:'A', :'B') AND d.notification_id::text LIKE '%-00000014%'),
  '1:suppressed/user_disabled,3:queued,4:suppressed/company_suspended,6:queued,8:suppressed/company_suspended',
  'a notification''s email delivery says why it was not sent');

-- The delivery summary counts both reasons for the company's email log (an all-branch settings
-- manager of each company, bound to their own session).
\set sA '00000000-0000-7000-8000-0000000140c1'
\set sB '00000000-0000-7000-8000-0000000140c2'
\set uM '00000000-0000-7000-8000-0000000140a9'
UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = :'B';
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:'uM', :'A', 'mgr@tenant-a.example', 'Mgr Person', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:'sA', :'A', 'mail_skip_test', 'Mail skip test', false, false), (:'sB', :'B', 'mail_skip_test', 'Mail skip test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:'A', :'sA', 'organization.settings.manage', 'use'), (:'B', :'sB', 'organization.settings.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:'A', :'uM', :'sA', true, :'uM'), (:'B', :'uB', :'sB', true, :'uB');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:'A', :'uM', sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:'B', :'uB', sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
CREATE FUNCTION pg_temp.summary(tok text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  SELECT string_agg(s.reason || '=' || s.deliveries, ',' ORDER BY s.reason) INTO v
    FROM app.notification_delivery_summary(7) s WHERE s.status = 'suppressed';
  RESET ROLE;
  RETURN v;
END
$$;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.summary(repeat('e', 64)), 'user_disabled=1', 'Tenant A: one skipped for a disabled user');
ROLLBACK;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.summary(repeat('f', 64)), 'company_suspended=2', 'Tenant B: two skipped while it was suspended');
ROLLBACK;

-- Once enabled again, new mail is sent as usual.
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :'uD';
INSERT INTO app.auth_email_outbox (id, tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id) VALUES
  ('00000000-0000-7000-8000-000000159999', :'A', :'uD', 'invitation', '\x0b', 'test_source', '00000000-0000-7000-8000-000000149999');
SET ROLE acube_mailer;
SELECT id AS again FROM app.mailer_claim_next() \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'again'::uuid, '00000000-0000-7000-8000-000000159999'::uuid, 'an enabled user''s mail is sent again');
