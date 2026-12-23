-- +goose Up
-- Migration 00228 (Z-91b; IMP-369): employee_visas.valid_until is a date, but the schema rule (db
-- test 01) keeps the _until suffix for instants (timestamptz) and dates in _date, _from, _to or _on.
-- 00213 (Z-41d) broke it; caught by the cp22 database run. The column is renamed valid_to, beside
-- valid_from. Its CHECK, index and column grants follow the rename; the two functions that name it
-- (the visa guard and the expiry reminder job) are recreated with the new name. The API field
-- (validUntil) is unchanged.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
ALTER TABLE employee_visas RENAME COLUMN valid_until TO valid_to;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.travel_document_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_expiry_changed boolean;
BEGIN
  IF NEW.document_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.document_id IS DISTINCT FROM OLD.document_id) AND NOT EXISTS (
       SELECT 1 FROM public.employee_documents d
        WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.employee_id = NEW.employee_id AND d.status <> 'rejected') THEN
    RAISE EXCEPTION 'the copy is not one of the employee''s own documents' USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.expiry_reminded_on := NULL;
    IF TG_TABLE_NAME = 'employee_passports' THEN
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'employee_passports' THEN
    v_expiry_changed := NEW.expires_on IS DISTINCT FROM OLD.expires_on;
    IF (NEW.number_ciphertext, NEW.number_last4, NEW.name_on_passport, NEW.place_of_issue, NEW.issued_on, NEW.expires_on, NEW.ecr_status, NEW.document_id)
       IS DISTINCT FROM (OLD.number_ciphertext, OLD.number_last4, OLD.name_on_passport, OLD.place_of_issue, OLD.issued_on, OLD.expires_on, OLD.ecr_status, OLD.document_id) THEN
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.version := OLD.version + 1;
      NEW.updated_at := clock_timestamp();
    END IF;
  ELSE
    v_expiry_changed := NEW.valid_to IS DISTINCT FROM OLD.valid_to;
    IF (NEW.country, NEW.visa_type, NEW.valid_from, NEW.valid_to, NEW.entries, NEW.document_id)
       IS DISTINCT FROM (OLD.country, OLD.visa_type, OLD.valid_from, OLD.valid_to, OLD.entries, OLD.document_id) THEN
      NEW.version := OLD.version + 1;
      NEW.updated_at := clock_timestamp();
    END IF;
  END IF;
  IF v_expiry_changed THEN
    NEW.expiry_reminded_on := NULL;
  END IF;
  RETURN NEW;
END
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.travel_expiry_run(p_today date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; v_sent integer := 0;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT p.tenant_id, p.employee_id, p.expires_on
      FROM public.employee_passports p
      JOIN public.tenants t ON t.id = p.tenant_id AND t.status = 'active'
      JOIN public.employee_record_settings s ON s.tenant_id = p.tenant_id
      JOIN public.employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id AND e.status <> 'exited'
     WHERE p.expiry_reminded_on IS NULL AND p.expires_on >= p_today AND p.expires_on - s.travel_reminder_days <= p_today
     ORDER BY p.tenant_id, p.expires_on, p.employee_id
     FOR UPDATE OF p SKIP LOCKED
  LOOP
    PERFORM app.notify_in(r.tenant_id, 'passport.expiring', NULL, ARRAY[r.employee_id],
      jsonb_build_object('date', to_char(r.expires_on, 'FMDD Mon YYYY')), true);
    UPDATE public.employee_passports SET expiry_reminded_on = p_today WHERE tenant_id = r.tenant_id AND employee_id = r.employee_id;
    v_sent := v_sent + 1;
  END LOOP;
  FOR r IN
    SELECT v.tenant_id, v.id, v.employee_id, v.valid_to
      FROM public.employee_visas v
      JOIN public.tenants t ON t.id = v.tenant_id AND t.status = 'active'
      JOIN public.employee_record_settings s ON s.tenant_id = v.tenant_id
      JOIN public.employees e ON e.tenant_id = v.tenant_id AND e.id = v.employee_id AND e.status <> 'exited'
     WHERE v.expiry_reminded_on IS NULL AND v.valid_to >= p_today AND v.valid_to - s.travel_reminder_days <= p_today
     ORDER BY v.tenant_id, v.valid_to, v.id
     FOR UPDATE OF v SKIP LOCKED
  LOOP
    PERFORM app.notify_in(r.tenant_id, 'visa.expiring', NULL, ARRAY[r.employee_id],
      jsonb_build_object('date', to_char(r.valid_to, 'FMDD Mon YYYY')), true);
    UPDATE public.employee_visas SET expiry_reminded_on = p_today WHERE tenant_id = r.tenant_id AND id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END
$function$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00228 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE employee_visas RENAME COLUMN valid_to TO valid_until;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.travel_document_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_expiry_changed boolean;
BEGIN
  IF NEW.document_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.document_id IS DISTINCT FROM OLD.document_id) AND NOT EXISTS (
       SELECT 1 FROM public.employee_documents d
        WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.employee_id = NEW.employee_id AND d.status <> 'rejected') THEN
    RAISE EXCEPTION 'the copy is not one of the employee''s own documents' USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.expiry_reminded_on := NULL;
    IF TG_TABLE_NAME = 'employee_passports' THEN
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'employee_passports' THEN
    v_expiry_changed := NEW.expires_on IS DISTINCT FROM OLD.expires_on;
    IF (NEW.number_ciphertext, NEW.number_last4, NEW.name_on_passport, NEW.place_of_issue, NEW.issued_on, NEW.expires_on, NEW.ecr_status, NEW.document_id)
       IS DISTINCT FROM (OLD.number_ciphertext, OLD.number_last4, OLD.name_on_passport, OLD.place_of_issue, OLD.issued_on, OLD.expires_on, OLD.ecr_status, OLD.document_id) THEN
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.version := OLD.version + 1;
      NEW.updated_at := clock_timestamp();
    END IF;
  ELSE
    v_expiry_changed := NEW.valid_until IS DISTINCT FROM OLD.valid_until;
    IF (NEW.country, NEW.visa_type, NEW.valid_from, NEW.valid_until, NEW.entries, NEW.document_id)
       IS DISTINCT FROM (OLD.country, OLD.visa_type, OLD.valid_from, OLD.valid_until, OLD.entries, OLD.document_id) THEN
      NEW.version := OLD.version + 1;
      NEW.updated_at := clock_timestamp();
    END IF;
  END IF;
  IF v_expiry_changed THEN
    NEW.expiry_reminded_on := NULL;
  END IF;
  RETURN NEW;
END
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.travel_expiry_run(p_today date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r record; v_sent integer := 0;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT p.tenant_id, p.employee_id, p.expires_on
      FROM public.employee_passports p
      JOIN public.tenants t ON t.id = p.tenant_id AND t.status = 'active'
      JOIN public.employee_record_settings s ON s.tenant_id = p.tenant_id
      JOIN public.employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id AND e.status <> 'exited'
     WHERE p.expiry_reminded_on IS NULL AND p.expires_on >= p_today AND p.expires_on - s.travel_reminder_days <= p_today
     ORDER BY p.tenant_id, p.expires_on, p.employee_id
     FOR UPDATE OF p SKIP LOCKED
  LOOP
    PERFORM app.notify_in(r.tenant_id, 'passport.expiring', NULL, ARRAY[r.employee_id],
      jsonb_build_object('date', to_char(r.expires_on, 'FMDD Mon YYYY')), true);
    UPDATE public.employee_passports SET expiry_reminded_on = p_today WHERE tenant_id = r.tenant_id AND employee_id = r.employee_id;
    v_sent := v_sent + 1;
  END LOOP;
  FOR r IN
    SELECT v.tenant_id, v.id, v.employee_id, v.valid_until
      FROM public.employee_visas v
      JOIN public.tenants t ON t.id = v.tenant_id AND t.status = 'active'
      JOIN public.employee_record_settings s ON s.tenant_id = v.tenant_id
      JOIN public.employees e ON e.tenant_id = v.tenant_id AND e.id = v.employee_id AND e.status <> 'exited'
     WHERE v.expiry_reminded_on IS NULL AND v.valid_until >= p_today AND v.valid_until - s.travel_reminder_days <= p_today
     ORDER BY v.tenant_id, v.valid_until, v.id
     FOR UPDATE OF v SKIP LOCKED
  LOOP
    PERFORM app.notify_in(r.tenant_id, 'visa.expiring', NULL, ARRAY[r.employee_id],
      jsonb_build_object('date', to_char(r.valid_until, 'FMDD Mon YYYY')), true);
    UPDATE public.employee_visas SET expiry_reminded_on = p_today WHERE tenant_id = r.tenant_id AND id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END
$function$;
-- +goose StatementEnd
