-- +goose Up
-- IMP-150: the Integrations page (ADM-001). The registry itself is a fixed catalogue in code; the
-- database adds what the page counts and the template test email.
-- 1. app.notification_delivery_summary(days): the bound company's email deliveries of the last
--    days by state, with a suppression's reason code only; no recipient, subject, body or provider
--    text. All-branch organization.settings.manage only.
-- 2. app.google_linked_user_count(): how many of the company's active users have a Google link
--    (a count only). All-branch organization.settings.manage only.
-- 3. app.app_send_template_test(type): queues one email of a template, with fictional sample values,
--    to the caller's own sign-in email through the encrypted outbox (kind template_test); creates
--    no notification. 'queued', or 'not_configured' when no mailer key is installed. Audited
--    notification.template_tested with the type only. The rate limit (5 an hour) is in the API.

INSERT INTO app.database_audit_actions (action) VALUES ('notification.template_tested');

ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset', 'notification', 'template_test'));

-- +goose StatementBegin
CREATE FUNCTION app.notification_delivery_summary(p_days integer)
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
         CASE WHEN d.status = 'suppressed' AND d.last_error IN ('company_switch', 'template_switch', 'preference', 'not_configured')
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
REVOKE EXECUTE ON FUNCTION app.notification_delivery_summary(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.notification_delivery_summary(integer) TO acube_app;
COMMENT ON FUNCTION app.notification_delivery_summary(integer) IS 'The bound company''s email deliveries of the last 1-31 days by state, with a suppression''s reason code only (IMP-150); all-branch organization.settings.manage.';

-- +goose StatementBegin
CREATE FUNCTION app.google_linked_user_count() RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id(); v_n bigint;
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_n
    FROM public.external_identities x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
   WHERE x.tenant_id = v_tenant;
  RETURN v_n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.google_linked_user_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.google_linked_user_count() TO acube_app;
COMMENT ON FUNCTION app.google_linked_user_count() IS 'How many of the bound company''s active users have a Google link (IMP-150), a count only; all-branch organization.settings.manage.';

-- Sample values: fictional, the same for every company, except {company} (the company's own name).
-- +goose StatementBegin
CREATE FUNCTION app.app_send_template_test(p_type text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  t record; v_company text; v_subject text; v_intro text; v_title text;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM app.notification_types nt WHERE nt.notification_type = p_type AND nt.email;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown notification type' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RETURN 'not_configured';
  END IF;
  SELECT x.name INTO v_company FROM public.tenants x WHERE x.id = v_tenant;
  SELECT coalesce(x.subject, t.default_subject), coalesce(x.intro, t.default_intro) INTO v_subject, v_intro
    FROM (SELECT 1) one LEFT JOIN public.notification_templates x ON x.tenant_id = v_tenant AND x.notification_type = p_type;
  v_subject := '[Test] ' || replace(replace(replace(v_subject, '{first_name}', 'Divya'), '{company}', v_company), '{link}', t.link_path);
  v_intro := replace(replace(replace(v_intro, '{first_name}', 'Divya'), '{company}', v_company), '{link}', t.link_path);
  v_subject := regexp_replace(v_subject, '[\r\n\t]+', ' ', 'g');
  v_title := replace(replace(replace(replace(t.title, '{month}', 'November 2026'), '{date}', '24 Dec 2026'), '{year}', '2026'),
                     '{ticket}', 'HD-2026-0001');
  -- Every outbox row names its source (00012): a test is its own source, with a fresh ID.
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
  VALUES (v_tenant, v_user, 'template_test',
          app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', v_subject, 'intro', v_intro, 'title', v_title, 'link', t.link_path)::text),
          'template_test', uuidv7());
  PERFORM app.write_audit(v_tenant, 'user', v_user, 'notification.template_tested', 'notification_type', NULL,
                          pg_catalog.jsonb_build_object('notificationType', p_type));
  RETURN 'queued';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_send_template_test(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_send_template_test(text) TO acube_app;
COMMENT ON FUNCTION app.app_send_template_test(text) IS 'Queues one test email of a template, with fictional sample values, to the caller''s own sign-in email (IMP-150); no notification; audited with the type only. all-branch organization.settings.manage.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00070 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.app_send_template_test(text);
DROP FUNCTION app.google_linked_user_count();
DROP FUNCTION app.notification_delivery_summary(integer);
DELETE FROM app.auth_email_outbox WHERE kind = 'template_test';
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset', 'notification'));
DELETE FROM audit_events WHERE action = 'notification.template_tested';
DELETE FROM app.database_audit_actions WHERE action IN ('notification.template_tested');
