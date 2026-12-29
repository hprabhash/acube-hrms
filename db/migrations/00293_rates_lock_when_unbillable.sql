-- +goose Up
-- Migration 00293 (IMP-417): a billing rate is not left open on an assignment made non-billable meanwhile.
--   Setting a rate no longer locks the assignment's row: that needs the permission to change
--   assignments, which the holder of the billing permission need not have (BR-PRJ-001). It takes an
--   advisory lock instead, and app.close_rates_when_unbillable (00191) now takes the same one.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.close_rates_when_unbillable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_today date; a record; v_changed int;
BEGIN
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  -- The lock of setting a rate (projects/billing.go), before the row locks: a rate being set holds
  -- it and then needs its assignment's row. Whoever comes second sees what the first one did.
  FOR a IN SELECT x.id FROM public.project_assignments x
            WHERE x.tenant_id = NEW.tenant_id AND (CASE WHEN TG_TABLE_NAME = 'projects' THEN x.project_id ELSE x.id END) = NEW.id
            ORDER BY x.id LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('assignment-rates:' || a.id::text, 0));
  END LOOP;
  FOR a IN SELECT x.id FROM public.project_assignments x
            WHERE x.tenant_id = NEW.tenant_id AND (CASE WHEN TG_TABLE_NAME = 'projects' THEN x.project_id ELSE x.id END) = NEW.id
            ORDER BY x.id FOR UPDATE LOOP
    DELETE FROM public.project_assignment_rates r
     WHERE r.tenant_id = NEW.tenant_id AND r.project_assignment_id = a.id AND r.effective_from >= v_today;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    UPDATE public.project_assignment_rates r SET effective_to = v_today
     WHERE r.tenant_id = NEW.tenant_id AND r.project_assignment_id = a.id
       AND r.effective_from < v_today AND (r.effective_to IS NULL OR r.effective_to > v_today);
    IF v_changed > 0 OR FOUND THEN
      PERFORM app.write_audit(NEW.tenant_id, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
        'project.billing_rates_closed', 'project_assignment', a.id, jsonb_build_object('endedOn', v_today, 'removedLater', v_changed));
    END IF;
  END LOOP;
  RETURN NULL;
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
    RAISE EXCEPTION '00293 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.close_rates_when_unbillable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_today date; a record; v_changed int;
BEGIN
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  FOR a IN SELECT x.id FROM public.project_assignments x
            WHERE x.tenant_id = NEW.tenant_id AND (CASE WHEN TG_TABLE_NAME = 'projects' THEN x.project_id ELSE x.id END) = NEW.id
            ORDER BY x.id FOR UPDATE LOOP
    DELETE FROM public.project_assignment_rates r
     WHERE r.tenant_id = NEW.tenant_id AND r.project_assignment_id = a.id AND r.effective_from >= v_today;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    UPDATE public.project_assignment_rates r SET effective_to = v_today
     WHERE r.tenant_id = NEW.tenant_id AND r.project_assignment_id = a.id
       AND r.effective_from < v_today AND (r.effective_to IS NULL OR r.effective_to > v_today);
    IF v_changed > 0 OR FOUND THEN
      PERFORM app.write_audit(NEW.tenant_id, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
        'project.billing_rates_closed', 'project_assignment', a.id, jsonb_build_object('endedOn', v_today, 'removedLater', v_changed));
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
