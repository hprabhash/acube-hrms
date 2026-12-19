-- +goose Up
-- Z-10 (owner decision D-09, 2026-12-20; KL-44): at send time the mailer skips a message to a
-- user whose sign-in is disabled, and every message of a suspended company. The account owner's
-- security notices are sent anyway (a password reset, the email-change messages, the account's
-- security notices). A suspended company's suspension, reactivation and billing notices to its
-- admins are kept by D-09 too; none is sent by email today (the suspension request notice is in
-- the app only), so there is nothing more to exempt. Each skipped message is recorded as not
-- sent with its reason: the outbox row fails with user_disabled or company_suspended, and a
-- notification's email delivery is suppressed with the same reason, which the company's email
-- delivery summary counts. Exited employees' documents are delivered on request, outside the
-- outbox, and are not affected.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- The account owner's security notices, sent whatever the user's or the company's status (D-09):
-- a password reset, the email-change confirmation and notice, and the account's security notices.
-- +goose StatementBegin
CREATE FUNCTION app.mail_always_sent(p_kind text, p_tenant uuid, p_source uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_kind IN ('password_reset', 'email_change_confirmation', 'email_changed_notice')
      OR (p_kind = 'notification' AND EXISTS (
            SELECT 1 FROM public.notifications n
             WHERE n.tenant_id = p_tenant AND n.id = p_source
               AND n.notification_type IN ('security.email_changed', 'security.authenticator_reset', 'security.two_step_enabled',
                                           'security.google_linked', 'security.google_unlinked', 'security.account_contained')))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.mail_always_sent(text, uuid, uuid) FROM PUBLIC;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_claim_next()
RETURNS TABLE (id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint,
               lease_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  -- Rows at 5 attempts whose lease has ended are failed (their delivery or test send too).
  WITH f AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL,
           last_error = coalesce(o.last_error, 'gave_up')
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts >= 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
    RETURNING o.tenant_id, o.kind, o.source_id
  ), t AS (
    UPDATE public.email_test_sends x SET failed_at = clock_timestamp()
      FROM f WHERE f.kind = 'email_test' AND x.tenant_id = f.tenant_id AND x.id = f.source_id
       AND x.accepted_at IS NULL AND x.failed_at IS NULL
    RETURNING x.id
  )
  UPDATE public.notification_deliveries d SET status = 'failed', last_error = 'gave_up'
    FROM f WHERE f.kind = 'notification' AND d.tenant_id = f.tenant_id AND d.notification_id = f.source_id
     AND d.channel = 'email' AND d.status = 'queued';
  -- IMP-172: the notification emails of a company whose sending is off are not sent.
  WITH s AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL, last_error = 'sending_off'
     WHERE o.kind = 'notification' AND o.sent_at IS NULL AND o.failed_at IS NULL
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND NOT EXISTS (SELECT 1 FROM public.email_sender_settings x WHERE x.tenant_id = o.tenant_id AND x.sending_enabled)
    RETURNING o.tenant_id, o.source_id
  )
  UPDATE public.notification_deliveries d SET status = 'suppressed', last_error = 'sending_off'
    FROM s WHERE d.tenant_id = s.tenant_id AND d.notification_id = s.source_id AND d.channel = 'email' AND d.status = 'queued';
  -- D-09 (Z-10): a disabled user's mail and a suspended company's mail are not sent, except the
  -- account owner's security notices (app.mail_always_sent). Recorded as not sent, with the reason.
  WITH k AS (
    UPDATE app.auth_email_outbox o
       SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL,
           last_error = CASE WHEN tn.status = 'suspended' THEN 'company_suspended' ELSE 'user_disabled' END
      FROM public.tenants tn, public.users u
     WHERE tn.id = o.tenant_id AND u.tenant_id = o.tenant_id AND u.id = o.user_id
       AND o.sent_at IS NULL AND o.failed_at IS NULL
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND (tn.status = 'suspended' OR u.status = 'disabled')
       AND NOT app.mail_always_sent(o.kind, o.tenant_id, o.source_id)
    RETURNING o.tenant_id, o.kind, o.source_id, o.last_error
  )
  UPDATE public.notification_deliveries d SET status = 'suppressed', last_error = k.last_error
    FROM k WHERE k.kind = 'notification' AND d.tenant_id = k.tenant_id AND d.notification_id = k.source_id
     AND d.channel = 'email' AND d.status = 'queued';
  RETURN QUERY
  WITH c AS (
    SELECT o.id FROM app.auth_email_outbox o
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts < 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND (o.next_attempt_at IS NULL OR o.next_attempt_at <= clock_timestamp())
     ORDER BY o.created_at, o.id
     LIMIT 1
     FOR UPDATE SKIP LOCKED
  ), u AS (
    UPDATE app.auth_email_outbox o
       SET attempts = o.attempts + 1, lease_id = pg_catalog.gen_random_uuid(),
           lease_expires_at = clock_timestamp() + interval '300 seconds'
      FROM c WHERE o.id = c.id
    RETURNING o.id, o.lease_id, o.kind, o.tenant_id, o.user_id, o.payload_ciphertext, o.attempts, o.lease_expires_at, o.source_id, o.recipient_email
  ), d AS (
    UPDATE public.notification_deliveries d SET attempt_count = u.attempts
      FROM u WHERE u.kind = 'notification' AND d.tenant_id = u.tenant_id AND d.notification_id = u.source_id AND d.channel = 'email'
    RETURNING d.id
  )
  SELECT u.id, u.lease_id, u.kind, coalesce(u.recipient_email, x.email), u.payload_ciphertext, u.attempts, u.lease_expires_at
    FROM u JOIN public.users x ON x.tenant_id = u.tenant_id AND x.id = u.user_id;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.notification_delivery_summary(p_days integer)
RETURNS TABLE(status text, reason text, deliveries bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'days out of range' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT d.status,
         CASE WHEN d.status = 'suppressed' AND d.last_error IN ('company_switch', 'template_switch', 'preference', 'not_configured', 'sending_off', 'user_disabled', 'company_suspended')
              THEN d.last_error END,
         count(*)
    FROM public.notification_deliveries d
   -- Email only: the card is the email delivery. Today 00007 allows no other channel (Codex, IMP-150).
   WHERE d.tenant_id = v_tenant AND d.channel = 'email' AND d.created_at >= now() - make_interval(days => p_days)
   GROUP BY 1, 2
   ORDER BY 1, 2 NULLS FIRST;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00118 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_claim_next()
RETURNS TABLE (id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint,
               lease_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  -- Rows at 5 attempts whose lease has ended are failed (their delivery or test send too).
  WITH f AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL,
           last_error = coalesce(o.last_error, 'gave_up')
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts >= 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
    RETURNING o.tenant_id, o.kind, o.source_id
  ), t AS (
    UPDATE public.email_test_sends x SET failed_at = clock_timestamp()
      FROM f WHERE f.kind = 'email_test' AND x.tenant_id = f.tenant_id AND x.id = f.source_id
       AND x.accepted_at IS NULL AND x.failed_at IS NULL
    RETURNING x.id
  )
  UPDATE public.notification_deliveries d SET status = 'failed', last_error = 'gave_up'
    FROM f WHERE f.kind = 'notification' AND d.tenant_id = f.tenant_id AND d.notification_id = f.source_id
     AND d.channel = 'email' AND d.status = 'queued';
  -- IMP-172: the notification emails of a company whose sending is off are not sent.
  WITH s AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL, last_error = 'sending_off'
     WHERE o.kind = 'notification' AND o.sent_at IS NULL AND o.failed_at IS NULL
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND NOT EXISTS (SELECT 1 FROM public.email_sender_settings x WHERE x.tenant_id = o.tenant_id AND x.sending_enabled)
    RETURNING o.tenant_id, o.source_id
  )
  UPDATE public.notification_deliveries d SET status = 'suppressed', last_error = 'sending_off'
    FROM s WHERE d.tenant_id = s.tenant_id AND d.notification_id = s.source_id AND d.channel = 'email' AND d.status = 'queued';
  RETURN QUERY
  WITH c AS (
    SELECT o.id FROM app.auth_email_outbox o
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts < 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND (o.next_attempt_at IS NULL OR o.next_attempt_at <= clock_timestamp())
     ORDER BY o.created_at, o.id
     LIMIT 1
     FOR UPDATE SKIP LOCKED
  ), u AS (
    UPDATE app.auth_email_outbox o
       SET attempts = o.attempts + 1, lease_id = pg_catalog.gen_random_uuid(),
           lease_expires_at = clock_timestamp() + interval '300 seconds'
      FROM c WHERE o.id = c.id
    RETURNING o.id, o.lease_id, o.kind, o.tenant_id, o.user_id, o.payload_ciphertext, o.attempts, o.lease_expires_at, o.source_id, o.recipient_email
  ), d AS (
    UPDATE public.notification_deliveries d SET attempt_count = u.attempts
      FROM u WHERE u.kind = 'notification' AND d.tenant_id = u.tenant_id AND d.notification_id = u.source_id AND d.channel = 'email'
    RETURNING d.id
  )
  SELECT u.id, u.lease_id, u.kind, coalesce(u.recipient_email, x.email), u.payload_ciphertext, u.attempts, u.lease_expires_at
    FROM u JOIN public.users x ON x.tenant_id = u.tenant_id AND x.id = u.user_id;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.notification_delivery_summary(p_days integer)
RETURNS TABLE(status text, reason text, deliveries bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'days out of range' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT d.status,
         CASE WHEN d.status = 'suppressed' AND d.last_error IN ('company_switch', 'template_switch', 'preference', 'not_configured', 'sending_off')
              THEN d.last_error END,
         count(*)
    FROM public.notification_deliveries d
   -- Email only: the card is the email delivery. Today 00007 allows no other channel (Codex, IMP-150).
   WHERE d.tenant_id = v_tenant AND d.channel = 'email' AND d.created_at >= now() - make_interval(days => p_days)
   GROUP BY 1, 2
   ORDER BY 1, 2 NULLS FIRST;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.mail_always_sent(text, uuid, uuid);
