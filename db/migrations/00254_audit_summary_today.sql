-- UX-B-039 (audit docs/quality/audit/02-people-org-admin.md), performance (the 75 ms target):
-- GET /audit-events/summary counts the bound company's audit events of its business day and the
-- failed sign-ins among them. Read through the table, the audit_reader policy (00023) calls
-- app.bound_user_all_scope('audit.view') once for every row counted: about 0.08 ms a row, 88 ms at
-- the 95th percentile with 900 events in the day, and rising with the day.
--
-- app.audit_summary_today() answers the same three values with that check made once: the company's
-- date and the two counts for a caller holding audit.view for all branches (the audit_reader rule,
-- unchanged), and no row for anyone else, an unbound caller included. It reads the bound company
-- only. No policy changes; the event list still reads through audit_reader.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.audit_summary_today()
RETURNS TABLE (today date, events bigint, failed_sign_ins bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT d.today, count(a.id), count(a.id) FILTER (WHERE a.action IN ('auth.sign_in_failed', 'auth.oidc_sign_in_failed'))
    FROM (SELECT t.id, (now() AT TIME ZONE t.timezone)::date AS today, t.timezone
            FROM public.tenants t
           WHERE t.id = app.current_tenant_id() AND app.bound_user_all_scope('audit.view')) d
    LEFT JOIN public.audit_events a ON a.tenant_id = d.id
         AND a.occurred_at >= (d.today::timestamp AT TIME ZONE d.timezone)
         AND a.occurred_at < ((d.today + 1)::timestamp AT TIME ZONE d.timezone)
   GROUP BY d.today
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.audit_summary_today() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.audit_summary_today() TO acube_app;
COMMENT ON FUNCTION app.audit_summary_today() IS 'UX-B-039: the bound company''s date and its audit events and failed sign-ins of that day, for a caller holding audit.view for all branches; no row for anyone else. The audit_reader check made once, not per row.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00254 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.audit_summary_today();
