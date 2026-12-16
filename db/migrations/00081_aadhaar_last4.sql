-- +goose Up
-- IMP-170 (owner decision 2026-12-16 F6, superseding item 19; F7; BR-DATA-002): the Aadhaar number is
-- never stored. Only its last 4 digits are kept, with the employee's or HR's recorded consent to the
-- purpose notice, and the Aadhaar card only as a restricted employee document. No Aadhaar Data Vault;
-- the UAN carries PF linking. Nothing here is a compliance claim: the legal adviser confirms the notice
-- and the retention rule.
-- 0. No full number to migrate: no column of the schema ever held an Aadhaar number (BR-DATA-002 held
--    it back since 00005) and the demo and test seeds never wrote one. The migration refuses to run if
--    such a column appears, so nothing is left behind unconverted.
-- 1. aadhaar_settings: the purpose notice shown before entry (why the company asks, that giving it is
--    voluntary, what it keeps, for how long, who sees it), area aadhaar of the IMP-152 framework:
--    versioned, audited, lockable by an org admin; employees.records.manage (all branches) changes it.
--    Its version number is the notice version a consent records.
-- 2. app.aadhaar_notice_of(tenant, day) (owner only) and app.aadhaar_notice() (any bound user): the
--    notice in force with its version, source and date.
-- 3. employee_aadhaar: per employee the last 4 digits only (a check refuses anything but exactly four
--    ASCII digits, so a full or masked number can never be stored), the consent's time, the notice
--    version it was given to, whether the employee or HR gave it, and who recorded it, stamped by the
--    database. Written by the employee on their own record or by employees.records.manage covering
--    them, only against the notice in force; read by the employee and employees.records.view or .manage
--    covering them (never managers, who hold neither). Removed by the same writers (consent withdrawn).
-- 4. app.purge_aadhaar_after_exit(tenant) (owner only, for the retention job of IMP-185): deletes the
--    last 4 digits of people who left more than a year ago (F7, regardless of the retention settings),
--    audited per person without the digits; the card goes with them (6).
-- 5. The card: document type aadhaar_card. Attached only by HR holding employees.documents.manage and
--    employees.records.manage covering the employee, never on their own record, and only while the
--    employee's consent is on file; read (the document and its file) only by holders of
--    employees.records.view or .manage covering the employee who also read the employee's documents:
--    not managers, not the employee.
-- 6. One card per employee; the card's document and file go with the digits (see 6 below).

-- 0.
-- +goose StatementBegin
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
               JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
               JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname IN ('public', 'app') AND a.attnum > 0 AND NOT a.attisdropped
                AND a.attname ~* '(aadhaa?r|uidai)') THEN
    RAISE EXCEPTION 'a column already holds Aadhaar data; convert it to the last 4 digits before 00081';
  END IF;
END
$$;
-- +goose StatementEnd

INSERT INTO app.application_audit_actions (action) VALUES
  ('aadhaar.settings_updated'), ('employee.aadhaar_set'), ('employee.aadhaar_removed');
INSERT INTO app.database_audit_actions (action) VALUES ('employee.aadhaar_purged');

-- 1.
CREATE TABLE aadhaar_settings (
  tenant_id   uuid PRIMARY KEY REFERENCES tenants (id),
  notice_text text NOT NULL DEFAULT
    'Why we ask: to identify you in payroll and statutory records. Your UAN carries the link to your PF account, so the full Aadhaar number is not needed.' || E'\n' ||
    'Giving it is voluntary. If you prefer not to, HR records another identity document instead.' || E'\n' ||
    'What we keep: only the last 4 digits of your Aadhaar number, and a copy of your Aadhaar card only if HR needs one. The full number is never stored.' || E'\n' ||
    'How long: until one year after you leave the company; then it is deleted.' || E'\n' ||
    'Who sees it: HR with access to employee records. Never your manager, and never in exports, notifications or search.'
    CHECK (length(btrim(notice_text)) BETWEEN 40 AND 4000),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE aadhaar_settings IS 'Per company: the Aadhaar purpose notice shown before the last 4 digits are recorded (IMP-170; owner decision 2026-12-16 F6, BR-DATA-002). Provisional default for the legal adviser; area aadhaar, whose version is the notice version a consent records.';
COMMENT ON COLUMN aadhaar_settings.notice_text IS 'The purpose notice: why the company asks, that giving it is voluntary, what it keeps (the last 4 digits and optionally the card), how long (until exit + 1 year, F7) and who sees it.';
SELECT app.apply_tenant_policy('aadhaar_settings');
INSERT INTO aadhaar_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER aadhaar_settings_updated_at BEFORE UPDATE ON aadhaar_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER aadhaar_settings_no_delete BEFORE DELETE ON aadhaar_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_aadhaar_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.aadhaar_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_aadhaar_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_aadhaar_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_aadhaar_settings();

REVOKE ALL ON aadhaar_settings FROM acube_app, acube_platform;
GRANT SELECT ON aadhaar_settings TO acube_app;
GRANT UPDATE (notice_text) ON aadhaar_settings TO acube_app;
-- Every bound user of the company reads the notice (an employee reads it before giving consent).
CREATE POLICY aadhaar_settings_update ON aadhaar_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('employees.records.manage')) WITH CHECK (app.bound_user_all_scope('employees.records.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('aadhaar', 'Aadhaar notice', 'aadhaar_settings', '{aadhaar_settings}', 'employees.records.manage', 'none', false,
   'Owner decision 2026-12-16 (F6): the last 4 digits only, with consent; provisional default, legal adviser to confirm (BR-DATA-002)', '/hr/employees/aadhaar', 16);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'aadhaar', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'aadhaar'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'aadhaar') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON aadhaar_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('aadhaar');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON aadhaar_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('aadhaar');

-- 2. The notice in force on a day: the highest aadhaar version dated on or before it (the baseline has
--    no date), with its number, source and date. Before any version commits, the row's text as version 0
--    (no consent can be given to version 0).
-- +goose StatementBegin
CREATE FUNCTION app.aadhaar_notice_of(p_tenant uuid, p_day date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_build_object(
           'text', coalesce(v.value->>'notice_text', s.notice_text),
           'version', coalesce(v.version, 0),
           'source', coalesce(v.source, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'aadhaar')),
           'effective_from', coalesce(v.effective_from, (v.changed_at AT TIME ZONE t.timezone)::date, p_day))
    FROM public.aadhaar_settings s
    JOIN public.tenants t ON t.id = s.tenant_id
    LEFT JOIN LATERAL (SELECT x.version, x.value, x.source, x.effective_from, x.changed_at FROM public.policy_setting_versions x
                        WHERE x.tenant_id = s.tenant_id AND x.area = 'aadhaar' AND (x.effective_from IS NULL OR x.effective_from <= p_day)
                        ORDER BY x.version DESC LIMIT 1) v ON true
   WHERE s.tenant_id = p_tenant
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.aadhaar_notice_of(uuid, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.aadhaar_notice_of(uuid, date) IS 'The Aadhaar purpose notice of a company in force on a day (IMP-170): text, version (the notice version a consent records), source and effective_from. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.aadhaar_notice() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.aadhaar_notice_of(app.current_tenant_id(), app.company_today(app.current_tenant_id()))
   WHERE app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.aadhaar_notice() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.aadhaar_notice() TO acube_app;
COMMENT ON FUNCTION app.aadhaar_notice() IS 'The Aadhaar purpose notice of the bound company in force today (IMP-170), as app.aadhaar_notice_of; for any bound user, who reads it before giving consent.';

-- 3.
CREATE TABLE employee_aadhaar (
  tenant_id              uuid NOT NULL REFERENCES tenants (id),
  employee_id            uuid NOT NULL,
  aadhaar_last4          text NOT NULL CONSTRAINT employee_aadhaar_last4_only CHECK (aadhaar_last4 ~ '^[0-9]{4}$'),
  consent_at             timestamptz NOT NULL DEFAULT now(),
  consent_notice_version integer NOT NULL CHECK (consent_notice_version >= 1),
  consent_by             text NOT NULL CHECK (consent_by IN ('employee', 'hr')),
  consent_recorded_by    uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, consent_recorded_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE employee_aadhaar IS 'Sensitive. The last 4 digits of an employee''s Aadhaar number and the consent they were recorded with (IMP-170; F6, BR-DATA-002). The full number is never stored: a check allows exactly four digits. Deleted at exit + 1 year (F7).';
COMMENT ON COLUMN employee_aadhaar.aadhaar_last4 IS 'Exactly four ASCII digits, shown as XXXX XXXX 1234. Never the full or a masked full number.';
COMMENT ON COLUMN employee_aadhaar.consent_notice_version IS 'The aadhaar settings version (the purpose notice) the consent was given to; the one in force when recorded.';
COMMENT ON COLUMN employee_aadhaar.consent_by IS 'employee: the employee gave consent on their own profile; hr: HR recorded the employee''s consent.';
SELECT app.apply_tenant_policy('employee_aadhaar');

-- Who writes, and the consent stamp: the employee on their own record or a records manager covering
-- them, against the notice in force; the time, the giver and the recorder are the database's.
-- +goose StatementBegin
CREATE FUNCTION app.employee_aadhaar_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_own boolean;
  v_version integer;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.tenant_id <> OLD.tenant_id OR NEW.employee_id <> OLD.employee_id) THEN
    RAISE EXCEPTION 'the Aadhaar row belongs to its employee' USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
  END IF;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); the table's checks still hold
  END IF;
  v_own := app.bound_user_is_employee(NEW.employee_id);
  IF NOT (v_own OR app.bound_user_covers_employee('employees.records.manage', NEW.employee_id)) THEN
    RAISE EXCEPTION 'only the employee or a records manager records the Aadhaar digits' USING ERRCODE = '42501';
  END IF;
  v_version := (app.aadhaar_notice_of(NEW.tenant_id, app.company_today(NEW.tenant_id))->>'version')::integer;
  IF v_version IS NULL OR v_version < 1 OR NEW.consent_notice_version IS DISTINCT FROM v_version THEN
    RAISE EXCEPTION 'consent is given to the notice in force' USING ERRCODE = '23514';
  END IF;
  NEW.consent_at := now();
  NEW.consent_by := CASE WHEN v_own THEN 'employee' ELSE 'hr' END;
  NEW.consent_recorded_by := v_user;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_aadhaar_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employee_aadhaar_guard BEFORE INSERT OR UPDATE ON employee_aadhaar FOR EACH ROW EXECUTE FUNCTION app.employee_aadhaar_guard();

REVOKE ALL ON employee_aadhaar FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON employee_aadhaar TO acube_app;
GRANT INSERT (tenant_id, employee_id, aadhaar_last4, consent_notice_version),
  UPDATE (aadhaar_last4, consent_notice_version) ON employee_aadhaar TO acube_app;
CREATE POLICY employee_aadhaar_select ON employee_aadhaar AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id)
         OR app.bound_user_covers_employee('employees.records.view', employee_id)
         OR app.bound_user_covers_employee('employees.records.manage', employee_id));
CREATE POLICY employee_aadhaar_insert ON employee_aadhaar AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.records.manage', employee_id));
CREATE POLICY employee_aadhaar_update ON employee_aadhaar AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.records.manage', employee_id))
  WITH CHECK (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.records.manage', employee_id));
CREATE POLICY employee_aadhaar_delete ON employee_aadhaar AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.records.manage', employee_id));

-- 4.
-- +goose StatementBegin
CREATE FUNCTION app.purge_aadhaar_after_exit(p_tenant uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN DELETE FROM public.employee_aadhaar a USING public.employees e
            WHERE a.tenant_id = p_tenant AND e.tenant_id = a.tenant_id AND e.id = a.employee_id
              AND e.status = 'exited' AND e.exit_date IS NOT NULL
              AND (e.exit_date + interval '1 year')::date <= app.company_today(p_tenant)
           RETURNING a.employee_id LOOP
    PERFORM app.write_audit(p_tenant, 'system', NULL, 'employee.aadhaar_purged', 'employee', r.employee_id, '{}'::jsonb);
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.purge_aadhaar_after_exit(uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.purge_aadhaar_after_exit(uuid) IS 'Deletes the Aadhaar last 4 digits of a company''s people who left a year or more ago (IMP-170; F7, a fixed rule regardless of the retention settings), audited employee.aadhaar_purged per person without the digits, the Aadhaar card going with them (employee_aadhaar_removed); the number deleted. Owner only, for the retention job (IMP-185).';

-- 5. The card.
ALTER TABLE employee_documents DROP CONSTRAINT employee_documents_type;
ALTER TABLE employee_documents ADD CONSTRAINT employee_documents_type CHECK (document_type IN ('offer_letter', 'appointment_letter', 'pan_card', 'passport',
  'degree_certificate', 'experience_letter', 'relieving_letter', 'address_proof', 'bank_proof', 'other', 'aadhaar_card'));

-- Who reads an employee's Aadhaar card: records view or manage covering the employee, with documents
-- access (HR). Not the employee, not a manager.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_reads_aadhaar_card(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL
     AND NOT app.bound_user_is_employee(p_employee)
     AND (app.bound_user_covers_employee('employees.records.view', p_employee)
          OR app.bound_user_covers_employee('employees.records.manage', p_employee))
     AND (app.bound_user_covers_employee('employees.documents.view', p_employee)
          OR app.bound_user_covers_employee('employees.documents.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_reads_aadhaar_card(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_reads_aadhaar_card(uuid) TO acube_app;
COMMENT ON FUNCTION app.bound_user_reads_aadhaar_card(uuid) IS 'Whether the bound user reads the employee''s Aadhaar card (IMP-170): employees.records.view or .manage and employees.documents.view or .manage covering the employee, never their own record.';

-- An Aadhaar card is attached by HR (documents and records manager covering the employee, not their
-- own record) while the employee's consent is on file.
-- +goose StatementBegin
CREATE FUNCTION app.employee_document_aadhaar_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.document_type <> 'aadhaar_card' OR app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF app.bound_user_is_employee(NEW.employee_id)
     OR NOT app.bound_user_covers_employee('employees.documents.manage', NEW.employee_id)
     OR NOT app.bound_user_covers_employee('employees.records.manage', NEW.employee_id) THEN
    RAISE EXCEPTION 'only HR attaches an Aadhaar card, never to their own record' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_aadhaar a WHERE a.tenant_id = NEW.tenant_id AND a.employee_id = NEW.employee_id) THEN
    RAISE EXCEPTION 'record the employee''s consent before attaching the card' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_document_aadhaar_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employee_documents_aadhaar BEFORE INSERT ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.employee_document_aadhaar_guard();

DROP POLICY employee_documents_select ON employee_documents;
CREATE POLICY employee_documents_select ON employee_documents AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_reads_employee_documents(employee_id)
         AND (document_type <> 'aadhaar_card' OR app.bound_user_reads_aadhaar_card(employee_id)));

-- As 00079 made it, with the Aadhaar card restricted.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id)
         AND (d.document_type <> 'aadhaar_card' OR app.bound_user_reads_aadhaar_card(d.employee_id)))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'claim_bill' THEN EXISTS (
      SELECT 1 FROM public.reimbursement_claim_files x
        JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR (c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id))
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    ELSE false END
$$;
-- +goose StatementEnd

-- 6. The card goes with the digits (Codex, IMP-170): one card per employee at most, and when the
--    employee's digits are deleted (consent withdrawn, or the purge at exit + 1 year) their card's
--    document and file rows are deleted with them by a definer trigger. Documents and files stay
--    append-only for everyone else: their delete guard lets only the owner's code through, and only for
--    the one file it names in a transaction-local setting; acube_app has no DELETE grant on either.
--    The stored object's key is queued in file_object_purges for the storage sweeper (IMP-185).
CREATE UNIQUE INDEX employee_documents_one_aadhaar_card ON employee_documents (tenant_id, employee_id) WHERE document_type = 'aadhaar_card';

CREATE TABLE file_object_purges (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  object_key text NOT NULL,
  queued_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, object_key)
);
COMMENT ON TABLE file_object_purges IS 'Stored objects whose file rows were deleted (an Aadhaar card at consent withdrawal or exit + 1 year; IMP-170), queued for the storage sweeper of the retention job (IMP-185). Owner only.';
SELECT app.apply_tenant_policy('file_object_purges');
REVOKE ALL ON file_object_purges FROM acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.reject_delete_except_aadhaar_card() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_marker text := current_setting('app.aadhaar_card_delete', true);
  v_file   text;
BEGIN
  IF TG_TABLE_NAME = 'employee_documents' THEN
    v_file := OLD.file_id::text;
  ELSE
    v_file := OLD.id::text;
  END IF;
  IF current_user NOT IN ('acube_app', 'acube_platform') AND coalesce(v_marker, '') <> '' AND v_marker = v_file THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reject_delete_except_aadhaar_card() FROM PUBLIC, acube_app, acube_platform;
DROP TRIGGER employee_documents_no_delete ON employee_documents;
CREATE TRIGGER employee_documents_no_delete BEFORE DELETE ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.reject_delete_except_aadhaar_card();
DROP TRIGGER files_no_delete ON files;
CREATE TRIGGER files_no_delete BEFORE DELETE ON files FOR EACH ROW EXECUTE FUNCTION app.reject_delete_except_aadhaar_card();

-- +goose StatementBegin
CREATE FUNCTION app.delete_aadhaar_cards(p_tenant uuid, p_employee uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN SELECT d.id, d.file_id, f.object_key
             FROM public.employee_documents d
             JOIN public.files f ON f.tenant_id = d.tenant_id AND f.id = d.file_id
            WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = 'aadhaar_card'
              FOR UPDATE OF d LOOP
    INSERT INTO public.file_object_purges (tenant_id, object_key) VALUES (p_tenant, r.object_key) ON CONFLICT DO NOTHING;
    PERFORM set_config('app.aadhaar_card_delete', r.file_id::text, true);
    DELETE FROM public.employee_documents WHERE tenant_id = p_tenant AND id = r.id;
    DELETE FROM public.files WHERE tenant_id = p_tenant AND id = r.file_id;
    PERFORM set_config('app.aadhaar_card_delete', '', true);
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.delete_aadhaar_cards(uuid, uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.delete_aadhaar_cards(uuid, uuid) IS 'Deletes an employee''s Aadhaar card document and file rows and queues the stored object (IMP-170). Owner only; run when the digits are deleted.';

-- +goose StatementBegin
CREATE FUNCTION app.employee_aadhaar_removed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.delete_aadhaar_cards(OLD.tenant_id, OLD.employee_id);
  RETURN OLD;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_aadhaar_removed() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employee_aadhaar_removed AFTER DELETE ON employee_aadhaar FOR EACH ROW EXECUTE FUNCTION app.employee_aadhaar_removed();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00081 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- The file readers as 00079 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'claim_bill' THEN EXISTS (
      SELECT 1 FROM public.reimbursement_claim_files x
        JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR (c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id))
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    ELSE false END
$$;
-- +goose StatementEnd
DROP TRIGGER employee_aadhaar_removed ON employee_aadhaar;
DROP FUNCTION app.employee_aadhaar_removed();
DROP FUNCTION app.delete_aadhaar_cards(uuid, uuid);
DROP TRIGGER employee_documents_no_delete ON employee_documents;
CREATE TRIGGER employee_documents_no_delete BEFORE DELETE ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.reject_change();
DROP TRIGGER files_no_delete ON files;
CREATE TRIGGER files_no_delete BEFORE DELETE ON files FOR EACH ROW EXECUTE FUNCTION app.reject_change();
DROP FUNCTION app.reject_delete_except_aadhaar_card();
DROP TABLE file_object_purges;
DROP INDEX employee_documents_one_aadhaar_card;
DROP POLICY employee_documents_select ON employee_documents;
CREATE POLICY employee_documents_select ON employee_documents AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_reads_employee_documents(employee_id));
DROP TRIGGER employee_documents_aadhaar ON employee_documents;
DROP FUNCTION app.employee_document_aadhaar_guard();
DROP FUNCTION app.bound_user_reads_aadhaar_card(uuid);
ALTER TABLE employee_documents DISABLE TRIGGER employee_documents_no_delete;
DELETE FROM employee_documents WHERE document_type = 'aadhaar_card';
ALTER TABLE employee_documents ENABLE TRIGGER employee_documents_no_delete;
ALTER TABLE employee_documents DROP CONSTRAINT employee_documents_type;
ALTER TABLE employee_documents ADD CONSTRAINT employee_documents_type CHECK (document_type IN ('offer_letter', 'appointment_letter', 'pan_card', 'passport',
  'degree_certificate', 'experience_letter', 'relieving_letter', 'address_proof', 'bank_proof', 'other'));
DROP FUNCTION app.purge_aadhaar_after_exit(uuid);
DROP TABLE employee_aadhaar;
DROP FUNCTION app.employee_aadhaar_guard();
DROP FUNCTION app.aadhaar_notice();
DROP FUNCTION app.aadhaar_notice_of(uuid, date);
DROP TRIGGER a_policy_setting_lock ON aadhaar_settings;
DROP TRIGGER zz_policy_setting_version ON aadhaar_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'aadhaar';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'aadhaar';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'aadhaar';
DROP TRIGGER tenants_aadhaar_settings ON tenants;
DROP FUNCTION app.add_aadhaar_settings();
DROP TABLE aadhaar_settings;
DELETE FROM app.database_audit_actions WHERE action = 'employee.aadhaar_purged';
DELETE FROM app.application_audit_actions WHERE action IN ('aadhaar.settings_updated', 'employee.aadhaar_set', 'employee.aadhaar_removed');
