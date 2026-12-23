-- +goose Up
-- Migration 00227 (Z-91a; KL-172; IMP-364): a stored object the sweeper has failed to remove ten
-- times is no longer retried (app.file_object_purges_due), so the failure that reaches ten raises a
-- platform alert, once: platform_audit_events, action platform.security_alert, kind
-- stored_file_stuck, the company and the attempts. Never the object key, which names a file. The
-- platform console counts and lists it with the other alerts; the company's retention screen still
-- shows how many objects need the operator.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.file_object_purge_failed(p_tenant uuid, p_key text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_attempts integer;
BEGIN
  UPDATE public.file_object_purges SET attempts = attempts + 1, last_attempt_at = now()
   WHERE tenant_id = p_tenant AND object_key = p_key
  RETURNING attempts INTO v_attempts;
  IF v_attempts = 10 THEN
    PERFORM app.alert_platform('stored_file_stuck', p_tenant, v_attempts, NULL, false);
  END IF;
  RETURN v_attempts;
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
    RAISE EXCEPTION '00227 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.file_object_purge_failed(p_tenant uuid, p_key text) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  UPDATE public.file_object_purges SET attempts = attempts + 1, last_attempt_at = now()
   WHERE tenant_id = p_tenant AND object_key = p_key
  RETURNING attempts
$$;
-- +goose StatementEnd
