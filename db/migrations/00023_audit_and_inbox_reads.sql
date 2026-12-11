-- S4 migration 00023 (IMP-065): who reads the audit log and the notification inbox.
-- The audit log is read through listAuditEvents (permission audit.view, scope all): the
-- application role sees a company's events only with an all-branch use grant of audit.view
-- (00022's app.bound_user_all_scope). Definer functions still read and write it as before.
-- Notifications belong to their recipient: the application role reads only the bound user's
-- own notifications and their deliveries, changes only read_at, and never inserts or deletes
-- them (definer functions such as app.notify_admins write them).

-- +goose Up
CREATE POLICY audit_reader ON public.audit_events AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('audit.view'));

REVOKE INSERT, UPDATE, DELETE ON public.notifications, public.notification_deliveries FROM acube_app;
GRANT UPDATE (read_at) ON public.notifications TO acube_app;
CREATE POLICY notification_recipient_select ON public.notifications AS RESTRICTIVE FOR SELECT TO acube_app
  USING (recipient_user_id = (SELECT app.current_user_id()));
CREATE POLICY notification_recipient_update ON public.notifications AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (recipient_user_id = (SELECT app.current_user_id()));
CREATE POLICY delivery_recipient_select ON public.notification_deliveries AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.notifications n
                  WHERE n.tenant_id = notification_deliveries.tenant_id AND n.id = notification_deliveries.notification_id
                    AND n.recipient_user_id = (SELECT app.current_user_id())));

-- The notification type catalogue (names and titles only) lists the preferences a person has.
GRANT SELECT ON app.security_notification_types TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00023 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE SELECT ON app.security_notification_types FROM acube_app;
DROP POLICY delivery_recipient_select ON public.notification_deliveries;
DROP POLICY notification_recipient_update ON public.notifications;
DROP POLICY notification_recipient_select ON public.notifications;
GRANT INSERT, UPDATE, DELETE ON public.notifications, public.notification_deliveries TO acube_app;
DROP POLICY audit_reader ON public.audit_events;
