-- +goose Up
-- Z-41c2 (IMP-342; KL-117 in part): certification expiry reminders.
--   1. employee_record_settings, the new policy area employee_records ("Employee records"):
--      certification_reminder_days, 60 by default (the design's "Expiry reminders are sent 60 days
--      ahead"; a provisional operational default the company edits, versioned and lockable like
--      every policy area, IMP-152). HR managing records for all branches changes it.
--   2. employee_certifications.expiry_reminded_on: when app.certification_expiry_run reminded the
--      employee about the present expiry date; a new expiry date clears it (app.certification_guard),
--      so the new date is reminded again.
--   3. app.certification_expiry_run (the worker, hourly): reminds the employee once when a
--      certification's expiry is within the reminder days and not yet past
--      (certification.expiring, to the employee only).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
CREATE TABLE employee_record_settings (
  tenant_id                    uuid PRIMARY KEY REFERENCES tenants (id),
  certification_reminder_days  smallint NOT NULL DEFAULT 60 CHECK (certification_reminder_days BETWEEN 1 AND 365),
  updated_at                   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE employee_record_settings IS 'Per company: the employee records settings (Z-41c2, IMP-342), area employee_records. Provisional defaults the company edits.';
COMMENT ON COLUMN employee_record_settings.certification_reminder_days IS 'How many days before a certification expires the employee is reminded, and from when it shows "Renew soon" (60, from the design).';
SELECT app.apply_tenant_policy('employee_record_settings');
INSERT INTO employee_record_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER employee_record_settings_updated_at BEFORE UPDATE ON employee_record_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER employee_record_settings_no_delete BEFORE DELETE ON employee_record_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_employee_record_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.employee_record_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_employee_record_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_employee_record_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_employee_record_settings();

REVOKE ALL ON employee_record_settings FROM acube_app, acube_platform;
GRANT SELECT ON employee_record_settings TO acube_app;
GRANT UPDATE (certification_reminder_days) ON employee_record_settings TO acube_app;
-- Every bound user of the company reads it (an employee's certifications show "Renew soon" by it).
CREATE POLICY employee_record_settings_update ON employee_record_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('employees.records.manage')) WITH CHECK (app.bound_user_all_scope('employees.records.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('employee_records', 'Employee records', 'employee_record_settings', '{employee_record_settings}', 'employees.records.manage', 'none', false,
   'Design 2026-12-12 (Profile, "Expiry reminders are sent 60 days ahead"); provisional default (IMP-342)', '/hr/employees/settings', 23);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'employee_records', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'employee_records'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'employee_records') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON employee_record_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('employee_records');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON employee_record_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('employee_records');

-- 2. Not granted to acube_app: only the run sets it, and the guard clears it.
ALTER TABLE employee_certifications ADD COLUMN expiry_reminded_on date;
COMMENT ON COLUMN employee_certifications.expiry_reminded_on IS 'When app.certification_expiry_run reminded the employee about the present expiry date; cleared when the date changes.';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.certification_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.document_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.document_id IS DISTINCT FROM OLD.document_id) AND NOT EXISTS (
       SELECT 1 FROM public.employee_documents d
        WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.employee_id = NEW.employee_id AND d.status <> 'rejected') THEN
    RAISE EXCEPTION 'the certificate is not one of the employee''s own documents' USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.name, NEW.issuer, NEW.issued_on, NEW.expires_on, NEW.credential_id, NEW.document_id)
       IS DISTINCT FROM (OLD.name, OLD.issuer, OLD.issued_on, OLD.expires_on, OLD.credential_id, OLD.document_id) THEN
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.version := OLD.version + 1;
      NEW.updated_at := clock_timestamp();
    END IF;
    -- Z-41c2: a new expiry date is reminded again.
    IF NEW.expires_on IS DISTINCT FROM OLD.expires_on THEN
      NEW.expiry_reminded_on := NULL;
    END IF;
  ELSE
    NEW.expiry_reminded_on := NULL;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.certification_expiry_run(p_today date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r record; v_sent integer := 0;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT c.tenant_id, c.id, c.employee_id, c.expires_on
      FROM public.employee_certifications c
      JOIN public.tenants t ON t.id = c.tenant_id AND t.status = 'active'
      JOIN public.employee_record_settings s ON s.tenant_id = c.tenant_id
      JOIN public.employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id AND e.status <> 'exited'
     WHERE c.expires_on IS NOT NULL AND c.expiry_reminded_on IS NULL
       AND c.expires_on >= p_today AND c.expires_on - s.certification_reminder_days <= p_today
     ORDER BY c.tenant_id, c.expires_on, c.id
     FOR UPDATE OF c SKIP LOCKED
  LOOP
    PERFORM app.notify_in(r.tenant_id, 'certification.expiring', NULL, ARRAY[r.employee_id],
      jsonb_build_object('date', to_char(r.expires_on, 'FMDD Mon YYYY')), true);
    UPDATE public.employee_certifications SET expiry_reminded_on = p_today WHERE tenant_id = r.tenant_id AND id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.certification_expiry_run(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.certification_expiry_run(date) TO acube_worker;

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (96, 'certification.expiring', 'system', 'A certification of yours expires on {date}', '/me/profile/skills', true, false, 'People', 'Certification expiring',
     'To the employee when a certification''s expiry is within the reminder days of the employee records settings', 'A certification of yours expires soon', 'Hi {first_name}, a certification on your profile at {company} expires soon. Renew it, then update its dates on your profile.');
INSERT INTO app.application_audit_actions (action) VALUES ('employee_records.settings_updated');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00212 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'employee_records.settings_updated';
DELETE FROM app.notification_types WHERE notification_type = 'certification.expiring';
DROP FUNCTION app.certification_expiry_run(date);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.certification_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.document_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.document_id IS DISTINCT FROM OLD.document_id) AND NOT EXISTS (
       SELECT 1 FROM public.employee_documents d
        WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.employee_id = NEW.employee_id AND d.status <> 'rejected') THEN
    RAISE EXCEPTION 'the certificate is not one of the employee''s own documents' USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.name, NEW.issuer, NEW.issued_on, NEW.expires_on, NEW.credential_id, NEW.document_id)
       IS DISTINCT FROM (OLD.name, OLD.issuer, OLD.issued_on, OLD.expires_on, OLD.credential_id, OLD.document_id) THEN
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
      NEW.version := OLD.version + 1;
      NEW.updated_at := clock_timestamp();
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
ALTER TABLE employee_certifications DROP COLUMN expiry_reminded_on;
DROP TRIGGER a_policy_setting_lock ON employee_record_settings;
DROP TRIGGER zz_policy_setting_version ON employee_record_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'employee_records';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'employee_records';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'employee_records';
DROP TRIGGER tenants_employee_record_settings ON tenants;
DROP FUNCTION app.add_employee_record_settings();
DROP TABLE employee_record_settings;
