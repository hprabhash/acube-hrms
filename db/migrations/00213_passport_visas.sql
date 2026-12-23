-- +goose Up
-- Z-41d (IMP-343; KL-117 in part): passport and visas (Profile.dc.html "Passport", "Visas").
--   1. employee_passports: one per employee. The number is sealed by the API with the field cipher
--      bound to the company and employee (as PAN is, IMP-096); only its last 4 characters are kept in
--      clear. Name as on the passport, place and date of issue, valid until, the ECR status (ECR or
--      ECNR, optional) and an optional scan among the person's own documents. HR managing the
--      records verifies it (app.verify_passport), never the person; a change clears it.
--   2. employee_visas: country, visa type, valid from and until, entries (single, double or
--      multiple) and an optional copy among the person's own documents.
--   3. Who: the person and HR managing their records write both; records viewers read them too.
--      The design says "Visible to you, HR and the travel desk": not the manager. No travel desk
--      role exists, so HR's records permissions stand for it.
--   4. Reminders: employee_record_settings.travel_reminder_days (60, the design's "We'll remind you
--      60 days before it expires"; a provisional default in the employee_records area, versioned
--      and lockable). app.travel_expiry_run (the worker, hourly) reminds the person once for each
--      expiry date of their passport (passport.expiring) and of each visa (visa.expiring).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
CREATE TABLE employee_passports (
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  employee_id        uuid NOT NULL,
  number_ciphertext  bytea NOT NULL,
  number_last4       text NOT NULL CHECK (number_last4 ~ '^[A-Z0-9]{4}$'),
  name_on_passport   text NOT NULL CHECK (length(btrim(name_on_passport)) BETWEEN 1 AND 120),
  place_of_issue     text NOT NULL CHECK (length(btrim(place_of_issue)) BETWEEN 1 AND 80),
  issued_on          date NOT NULL,
  expires_on         date NOT NULL CHECK (expires_on > issued_on),
  ecr_status         text CHECK (ecr_status IN ('ecr', 'ecnr')),
  document_id        uuid,
  verified_by        uuid,
  verified_at        timestamptz,
  expiry_reminded_on date,
  version            integer NOT NULL DEFAULT 1,
  created_by         uuid NOT NULL,
  updated_by         uuid NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
-- 2.
CREATE TABLE employee_visas (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  employee_id        uuid NOT NULL,
  country            text NOT NULL CHECK (length(btrim(country)) BETWEEN 1 AND 80),
  visa_type          text NOT NULL CHECK (length(btrim(visa_type)) BETWEEN 1 AND 80),
  valid_from         date NOT NULL,
  valid_until        date NOT NULL CHECK (valid_until >= valid_from),
  entries            text NOT NULL CHECK (entries IN ('single', 'double', 'multiple')),
  document_id        uuid,
  expiry_reminded_on date,
  version            integer NOT NULL DEFAULT 1,
  created_by         uuid NOT NULL,
  updated_by         uuid NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX employee_visas_employee ON employee_visas (tenant_id, employee_id);
COMMENT ON TABLE employee_passports IS 'Z-41d (IMP-343): the employee''s passport. The number is sealed by the API (field cipher bound to company and employee); only the last 4 characters are in clear. Verified by HR managing the records (app.verify_passport); a change clears it.';
COMMENT ON TABLE employee_visas IS 'Z-41d (IMP-343): the employee''s visas. The person and HR managing their records write them; records viewers read them; not the manager.';

-- A scan is one of the person's own documents that is not rejected; a change clears the
-- verification and counts a version; a new expiry date is reminded again.
-- +goose StatementBegin
CREATE FUNCTION app.travel_document_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.travel_document_guard() FROM PUBLIC;
CREATE TRIGGER employee_passports_guard BEFORE INSERT OR UPDATE ON employee_passports FOR EACH ROW EXECUTE FUNCTION app.travel_document_guard();
CREATE TRIGGER employee_visas_guard BEFORE INSERT OR UPDATE ON employee_visas FOR EACH ROW EXECUTE FUNCTION app.travel_document_guard();

-- 3.
SELECT app.apply_tenant_policy('employee_passports');
SELECT app.apply_tenant_policy('employee_visas');
REVOKE ALL ON employee_passports, employee_visas FROM PUBLIC;
GRANT SELECT, DELETE ON employee_passports, employee_visas TO acube_app;
GRANT INSERT (tenant_id, employee_id, number_ciphertext, number_last4, name_on_passport, place_of_issue, issued_on, expires_on, ecr_status, document_id, created_by, updated_by),
      UPDATE (number_ciphertext, number_last4, name_on_passport, place_of_issue, issued_on, expires_on, ecr_status, document_id, updated_by) ON employee_passports TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, country, visa_type, valid_from, valid_until, entries, document_id, created_by, updated_by),
      UPDATE (country, visa_type, valid_from, valid_until, entries, document_id, updated_by) ON employee_visas TO acube_app;
CREATE POLICY employee_passports_select ON employee_passports AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_passports_insert ON employee_passports AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id() AND updated_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_passports_update ON employee_passports AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)))
  WITH CHECK (updated_by = app.current_user_id());
CREATE POLICY employee_passports_delete ON employee_passports AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_visas_select ON employee_visas AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_visas_insert ON employee_visas AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id() AND updated_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_visas_update ON employee_visas AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)))
  WITH CHECK (updated_by = app.current_user_id());
CREATE POLICY employee_visas_delete ON employee_visas AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));

-- Verifying a passport: HR managing the employee's records, never the employee.
-- Returns ok, unchanged, not_found or forbidden.
-- +goose StatementBegin
CREATE FUNCTION app.verify_passport(p_employee uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE p public.employee_passports;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not bound' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO p FROM public.employee_passports WHERE tenant_id = app.current_tenant_id() AND employee_id = p_employee FOR UPDATE;
  IF NOT FOUND OR NOT (app.bound_user_is_employee(p.employee_id)
                       OR app.current_user_covers_employee('employees.records.view', p.employee_id)
                       OR app.current_user_covers_employee('employees.records.manage', p.employee_id)) THEN
    RETURN 'not_found';
  END IF;
  IF app.bound_user_is_employee(p.employee_id) OR NOT app.current_user_covers_employee('employees.records.manage', p.employee_id) THEN
    RETURN 'forbidden';
  END IF;
  IF p.verified_by IS NOT NULL THEN
    RETURN 'unchanged';
  END IF;
  UPDATE public.employee_passports SET verified_by = app.current_user_id(), verified_at = clock_timestamp()
   WHERE tenant_id = p.tenant_id AND employee_id = p.employee_id;
  RETURN 'ok';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.verify_passport(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.verify_passport(uuid) TO acube_app;
COMMENT ON FUNCTION app.verify_passport(uuid) IS 'Z-41d: HR managing the employee''s records verifies the passport; never the employee. A change of it clears the verification.';

-- 4.
ALTER TABLE employee_record_settings ADD COLUMN travel_reminder_days smallint NOT NULL DEFAULT 60 CHECK (travel_reminder_days BETWEEN 1 AND 365);
COMMENT ON COLUMN employee_record_settings.travel_reminder_days IS 'How many days before a passport or visa expires the employee is reminded (60, from the design).';
GRANT UPDATE (travel_reminder_days) ON employee_record_settings TO acube_app;
-- +goose StatementBegin
CREATE FUNCTION app.travel_expiry_run(p_today date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.travel_expiry_run(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.travel_expiry_run(date) TO acube_worker;

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (97, 'passport.expiring', 'system', 'Your passport expires on {date}', '/me/profile/bank', true, false, 'People', 'Passport expiring',
     'To the employee when their passport''s expiry is within the travel reminder days of the employee records settings', 'Your passport expires soon', 'Hi {first_name}, the passport on your profile at {company} expires soon. Renew it, then update your passport details.'),
  (98, 'visa.expiring', 'system', 'A visa of yours expires on {date}', '/me/profile/bank', true, false, 'People', 'Visa expiring',
     'To the employee when a visa''s end date is within the travel reminder days of the employee records settings', 'A visa of yours expires soon', 'Hi {first_name}, a visa on your profile at {company} expires soon. Renew it if you still need it, then update your visas.');
INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.passport_set'), ('employee.passport_removed'), ('employee.passport_verified'), ('employee.passport_revealed'),
  ('employee.visa_added'), ('employee.visa_updated'), ('employee.visa_removed');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00213 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('employee.passport_set', 'employee.passport_removed', 'employee.passport_verified',
  'employee.passport_revealed', 'employee.visa_added', 'employee.visa_updated', 'employee.visa_removed');
DELETE FROM app.notification_types WHERE notification_type IN ('passport.expiring', 'visa.expiring');
DROP FUNCTION app.travel_expiry_run(date);
ALTER TABLE employee_record_settings DROP COLUMN travel_reminder_days;
DROP FUNCTION app.verify_passport(uuid);
DROP TABLE employee_visas;
DROP TABLE employee_passports;
DROP FUNCTION app.travel_document_guard();
