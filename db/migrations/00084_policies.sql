-- +goose Up
-- IMP-176 (owner decision 2026-12-16 item 27; PORT-004): a Policies page. HR uploads the handbook and
-- policy PDFs in versions; employees read them and acknowledge each new version; HR sees who has and
-- who has not. Files are the private uploads of IMP-119 (scanned before they are ready); notices are
-- the in-app notifications of IMP-135 (in-app only: these types never email). Payslips are not
-- touched: they stay unpassworded and are never emailed as attachments (item 27; IMP-172 already sends
-- only "your payslip is ready"). Nothing here is an HR rule or a compliance claim.
-- 1. Permission policies.manage (HR uses it, an org admin assigns it): publish documents and versions,
--    see who has acknowledged, remind, and keep the policies settings. All-branch grants only.
-- 2. policy_settings (area policies of the IMP-152 framework, owner policies.manage, not period-based;
--    the lock also covers policy_documents): acknowledgement_default (on), whether a new document asks
--    for acknowledgement unless HR says otherwise. Versioned, audited, lockable by an org admin.
-- 3. policy_documents: title (unique in the company, case-insensitive), category, description, whether
--    acknowledgement is required (HR's setting per document, versioned with the area) and archived.
--    Read by the company; written by all-branch policies.manage. Never deleted.
-- 4. policy_document_versions: a ready file of purpose policy_document the publisher uploaded (scanned),
--    numbered 1, 2, ... per document by the database, with the effective date, a summary of changes,
--    who published it and when. Append-only. A new version asks everyone again: acknowledgements are
--    per version.
-- 5. policy_acknowledgements: an employee's acknowledgement of one version, once (the key), only of the
--    document's latest version, only while the document asks for it and is not archived, only by the
--    employee themselves; the time is the database's. Append-only. Read by the employee and all-branch
--    policies.manage.
-- 6. policy_reminders: HR's reminders to the people who have not acknowledged the latest version, with
--    the count reminded; append-only (the API allows one a day per document).
-- 7. app.policy_acknowledgement_status(document): for all-branch policies.manage, every employee in post
--    with an active account (as the employees notification audience) and whether they acknowledged the
--    latest version, with the last version they did acknowledge.
-- 8. app.bound_user_reads_file gains its policy_document branch: a published version's file is read by
--    the company while its document is not archived, and always by policies.manage.
-- 9. Notification types policy.published and policy.reminder (category announcements, in-app only).
-- 10. Audit actions policy.created, .updated, .version_published, .acknowledged, .reminded and
--    .settings_updated.

-- 1.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('policies.manage', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'policies.manage', 'use'), ('org_admin', 'policies.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'policies.manage'
ON CONFLICT DO NOTHING;

-- 10.
INSERT INTO app.application_audit_actions (action) VALUES
  ('policy.created'), ('policy.updated'), ('policy.version_published'), ('policy.acknowledged'), ('policy.reminded'),
  ('policy.settings_updated');

-- 2.
CREATE TABLE policy_settings (
  tenant_id              uuid PRIMARY KEY REFERENCES tenants (id),
  acknowledgement_default boolean NOT NULL DEFAULT true,
  updated_at             timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE policy_settings IS 'Per company: the policies settings (IMP-176; owner decision 2026-12-16 item 27, PORT-004). Area policies, which also versions and locks policy_documents (each document''s acknowledgement setting).';
COMMENT ON COLUMN policy_settings.acknowledgement_default IS 'Whether a new policy document asks employees to acknowledge each version, unless HR chooses otherwise for it (on: the owner''s "employee acknowledgement of each new version").';
SELECT app.apply_tenant_policy('policy_settings');
INSERT INTO policy_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER policy_settings_updated_at BEFORE UPDATE ON policy_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER policy_settings_no_delete BEFORE DELETE ON policy_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_policy_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.policy_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_policy_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_policy_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_policy_settings();

REVOKE ALL ON policy_settings FROM acube_app, acube_platform;
GRANT SELECT ON policy_settings TO acube_app;
GRANT UPDATE (acknowledgement_default) ON policy_settings TO acube_app;
CREATE POLICY policy_settings_update ON policy_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('policies.manage')) WITH CHECK (app.bound_user_all_scope('policies.manage'));

-- 3.
CREATE TABLE policy_documents (
  id                       uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                uuid NOT NULL REFERENCES tenants (id),
  title                    text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 150 AND title = btrim(title) AND title !~ '[[:cntrl:]]'),
  category                 text NOT NULL CHECK (category IN ('handbook', 'policy', 'guideline', 'other')),
  description              text CHECK (description IS NULL OR (length(btrim(description)) BETWEEN 1 AND 500)),
  acknowledgement_required boolean NOT NULL,
  archived                 boolean NOT NULL DEFAULT false,
  created_by               uuid,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  version                  integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE policy_documents IS 'A company policy document such as the employee handbook (IMP-176; item 27, PORT-004), published in versions (policy_document_versions). Its settings (acknowledgement required, archived) are versioned with the policies area. Never deleted.';
COMMENT ON COLUMN policy_documents.acknowledgement_required IS 'Whether employees acknowledge each new version (HR''s setting per document; the policies area''s default when created).';
COMMENT ON COLUMN policy_documents.archived IS 'Retired: hidden from employees, asks no acknowledgement; HR still reads it and its versions.';
COMMENT ON COLUMN policy_documents.version IS 'The row version for If-Match; counts every change.';
CREATE UNIQUE INDEX policy_documents_title ON policy_documents (tenant_id, lower(title));
SELECT app.apply_tenant_policy('policy_documents');
CREATE TRIGGER policy_documents_no_delete BEFORE DELETE ON policy_documents FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- Who wrote it and when are the database's; the row version counts each change.
-- +goose StatementBegin
CREATE FUNCTION app.policy_document_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id THEN
      RAISE EXCEPTION 'a policy document keeps its identity' USING ERRCODE = '23514';
    END IF;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.version := OLD.version + 1;
  ELSE
    NEW.created_at := now();
    NEW.version := 1;
    IF app.current_user_id() IS NOT NULL THEN
      NEW.created_by := app.current_user_id();
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_document_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER policy_documents_guard BEFORE INSERT OR UPDATE ON policy_documents FOR EACH ROW EXECUTE FUNCTION app.policy_document_guard();

REVOKE ALL ON policy_documents FROM acube_app, acube_platform;
GRANT SELECT ON policy_documents TO acube_app;
GRANT INSERT (tenant_id, title, category, description, acknowledgement_required),
  UPDATE (title, category, description, acknowledgement_required, archived) ON policy_documents TO acube_app;
-- The company reads its documents (an employee lists the ones published to them); all-branch
-- policies.manage writes them.
-- An archived document is HR's only (Codex): the company reads the documents in use; all-branch
-- policies.manage reads every one.
CREATE POLICY policy_documents_select ON policy_documents AS RESTRICTIVE FOR SELECT TO acube_app
  USING (NOT archived OR app.bound_user_all_scope('policies.manage'));
CREATE POLICY policy_documents_insert ON policy_documents AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('policies.manage'));
CREATE POLICY policy_documents_update ON policy_documents AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('policies.manage')) WITH CHECK (app.bound_user_all_scope('policies.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('policies', 'Policies', 'policy_settings', '{policy_settings,policy_documents}', 'policies.manage', 'none', false,
   'Owner decision 2026-12-16 (item 27): HR publishes the handbook and policy PDFs, and employees acknowledge each new version; provisional default (IMP-176)',
   '/hr/policies', (SELECT max(sort_order) + 1 FROM app.policy_setting_areas));
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'policies', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'policies'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'policies') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON policy_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('policies');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON policy_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('policies');
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON policy_documents
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('policies');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON policy_documents
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('policies');

-- 4.
CREATE TABLE policy_document_versions (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  document_id    uuid NOT NULL,
  version_number integer NOT NULL CHECK (version_number >= 1),
  file_id        uuid NOT NULL,
  effective_from date NOT NULL,
  change_summary text CHECK (change_summary IS NULL OR (length(btrim(change_summary)) BETWEEN 1 AND 500)),
  published_by   uuid,
  published_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, id, document_id),
  UNIQUE (tenant_id, document_id, version_number),
  UNIQUE (tenant_id, file_id),
  FOREIGN KEY (tenant_id, document_id) REFERENCES policy_documents (tenant_id, id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id),
  FOREIGN KEY (tenant_id, published_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE policy_document_versions IS 'A published version of a policy document (IMP-176): its scanned PDF (a file of purpose policy_document), number, effective date, summary of changes, publisher and time. Append-only; acknowledgements are per version.';
COMMENT ON COLUMN policy_document_versions.version_number IS '1, 2, ... per document, given by the database; the highest is the version employees read and acknowledge.';
SELECT app.apply_tenant_policy('policy_document_versions');

-- The publisher (all-branch policies.manage) adds a ready policy_document file they uploaded to a
-- document not archived; the number, the publisher and the time are the database's.
-- +goose StatementBegin
CREATE FUNCTION app.policy_version_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  -- One publisher at a time per document, so the numbers follow each other.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('policy-version:' || NEW.document_id::text, 0));
  NEW.version_number := coalesce((SELECT max(v.version_number) FROM public.policy_document_versions v
                                   WHERE v.tenant_id = NEW.tenant_id AND v.document_id = NEW.document_id), 0) + 1;
  NEW.published_at := now();
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); the table's checks still hold
  END IF;
  IF NOT app.bound_user_all_scope('policies.manage') THEN
    RAISE EXCEPTION 'only policies.manage for all branches publishes a version' USING ERRCODE = '42501';
  END IF;
  NEW.published_by := v_user;
  IF EXISTS (SELECT 1 FROM public.policy_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.archived) THEN
    RAISE EXCEPTION 'an archived document takes no new version' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'policy_document' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'publish a ready policy_document file you uploaded' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_version_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER policy_document_versions_guard BEFORE INSERT ON policy_document_versions FOR EACH ROW EXECUTE FUNCTION app.policy_version_guard();
CREATE TRIGGER policy_document_versions_append_only BEFORE UPDATE OR DELETE ON policy_document_versions FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER policy_document_versions_no_truncate BEFORE TRUNCATE ON policy_document_versions FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON policy_document_versions FROM acube_app, acube_platform;
GRANT SELECT ON policy_document_versions TO acube_app;
GRANT INSERT (tenant_id, document_id, file_id, effective_from, change_summary) ON policy_document_versions TO acube_app;
-- So are an archived document's versions (Codex): the document must be readable (the policy above).
CREATE POLICY policy_document_versions_select ON policy_document_versions AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('policies.manage') OR EXISTS (SELECT 1 FROM policy_documents d
    WHERE d.tenant_id = policy_document_versions.tenant_id AND d.id = policy_document_versions.document_id));
CREATE POLICY policy_document_versions_insert ON policy_document_versions AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('policies.manage'));

-- 5.
CREATE TABLE policy_acknowledgements (
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  version_id      uuid NOT NULL,
  document_id     uuid NOT NULL,
  employee_id     uuid NOT NULL,
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, version_id, employee_id),
  FOREIGN KEY (tenant_id, version_id, document_id) REFERENCES policy_document_versions (tenant_id, id, document_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE policy_acknowledgements IS 'An employee''s acknowledgement that they read a version of a policy document (IMP-176; item 27): once per version, of the latest version only, by the employee themselves, timed by the database. Append-only.';
CREATE INDEX policy_acknowledgements_by_employee ON policy_acknowledgements (tenant_id, employee_id, document_id);
SELECT app.apply_tenant_policy('policy_acknowledgements');

-- +goose StatementBegin
CREATE FUNCTION app.policy_acknowledgement_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_doc record;
BEGIN
  NEW.acknowledged_at := now();
  IF app.current_user_id() IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds)
  END IF;
  IF NOT app.bound_user_is_employee(NEW.employee_id) THEN
    RAISE EXCEPTION 'only the employee acknowledges for themselves' USING ERRCODE = '42501';
  END IF;
  SELECT d.acknowledgement_required, d.archived INTO v_doc
    FROM public.policy_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id;
  IF NOT FOUND OR v_doc.archived OR NOT v_doc.acknowledgement_required THEN
    RAISE EXCEPTION 'this document asks for no acknowledgement' USING ERRCODE = '23514';
  END IF;
  IF NEW.version_id IS DISTINCT FROM (SELECT v.id FROM public.policy_document_versions v
                                       WHERE v.tenant_id = NEW.tenant_id AND v.document_id = NEW.document_id
                                       ORDER BY v.version_number DESC LIMIT 1) THEN
    RAISE EXCEPTION 'acknowledge the latest version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_acknowledgement_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER policy_acknowledgements_guard BEFORE INSERT ON policy_acknowledgements FOR EACH ROW EXECUTE FUNCTION app.policy_acknowledgement_guard();
CREATE TRIGGER policy_acknowledgements_append_only BEFORE UPDATE OR DELETE ON policy_acknowledgements FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER policy_acknowledgements_no_truncate BEFORE TRUNCATE ON policy_acknowledgements FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON policy_acknowledgements FROM acube_app, acube_platform;
GRANT SELECT ON policy_acknowledgements TO acube_app;
GRANT INSERT (tenant_id, version_id, document_id, employee_id) ON policy_acknowledgements TO acube_app;
CREATE POLICY policy_acknowledgements_select ON policy_acknowledgements AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('policies.manage'));
CREATE POLICY policy_acknowledgements_insert ON policy_acknowledgements AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));

-- 6.
CREATE TABLE policy_reminders (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  version_id  uuid NOT NULL,
  document_id uuid NOT NULL,
  recipients  integer NOT NULL CHECK (recipients >= 1),
  sent_by     uuid,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, version_id, document_id) REFERENCES policy_document_versions (tenant_id, id, document_id),
  FOREIGN KEY (tenant_id, sent_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE policy_reminders IS 'HR''s reminders to the people who have not acknowledged a policy document''s latest version (IMP-176), with the count reminded. Append-only.';
CREATE INDEX policy_reminders_by_document ON policy_reminders (tenant_id, document_id, sent_at DESC);
SELECT app.apply_tenant_policy('policy_reminders');

-- +goose StatementBegin
CREATE FUNCTION app.policy_reminder_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.sent_at := now();
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT app.bound_user_all_scope('policies.manage') THEN
    RAISE EXCEPTION 'only policies.manage for all branches reminds' USING ERRCODE = '42501';
  END IF;
  NEW.sent_by := app.current_user_id();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_reminder_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER policy_reminders_guard BEFORE INSERT ON policy_reminders FOR EACH ROW EXECUTE FUNCTION app.policy_reminder_guard();
CREATE TRIGGER policy_reminders_append_only BEFORE UPDATE OR DELETE ON policy_reminders FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER policy_reminders_no_truncate BEFORE TRUNCATE ON policy_reminders FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON policy_reminders FROM acube_app, acube_platform;
GRANT SELECT ON policy_reminders TO acube_app;
GRANT INSERT (tenant_id, version_id, document_id, recipients) ON policy_reminders TO acube_app;
CREATE POLICY policy_reminders_select ON policy_reminders AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('policies.manage'));
CREATE POLICY policy_reminders_insert ON policy_reminders AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('policies.manage'));

-- 7. Who must acknowledge: the employees notification audience (in post, not joining or gone, with an
--    active account), each with the latest version's acknowledgement and the last version they did
--    acknowledge. Names and departments only: nothing else of the employee record.
-- +goose StatementBegin
CREATE FUNCTION app.policy_acknowledgement_status(p_document uuid)
RETURNS TABLE(employee_id uuid, employee_code text, full_name text, department text, acknowledged_at timestamptz, last_version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_current uuid;
  v_today date;
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('policies.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  v_today := app.company_today(v_tenant);
  SELECT v.id INTO v_current FROM public.policy_document_versions v
   WHERE v.tenant_id = v_tenant AND v.document_id = p_document ORDER BY v.version_number DESC LIMIT 1;
  RETURN QUERY
  SELECT e.id, e.employee_code,
         pg_catalog.concat_ws(' ', coalesce(nullif(pg_catalog.btrim(e.preferred_name), ''), e.first_name), e.last_name),
         (SELECT dp.name FROM public.employee_positions p
            JOIN public.departments dp ON dp.tenant_id = p.tenant_id AND dp.id = p.department_id
           WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= v_today
             AND (p.effective_to IS NULL OR p.effective_to > v_today)
           ORDER BY p.effective_from DESC LIMIT 1),
         (SELECT a.acknowledged_at FROM public.policy_acknowledgements a
           WHERE a.tenant_id = e.tenant_id AND a.version_id = v_current AND a.employee_id = e.id),
         (SELECT max(v.version_number) FROM public.policy_acknowledgements a
            JOIN public.policy_document_versions v ON v.tenant_id = a.tenant_id AND v.id = a.version_id
           WHERE a.tenant_id = e.tenant_id AND a.document_id = p_document AND a.employee_id = e.id)
    FROM public.employees e
    JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
   WHERE e.tenant_id = v_tenant AND e.status NOT IN ('onboarding', 'exited')
     AND EXISTS (SELECT 1 FROM public.policy_documents d WHERE d.tenant_id = v_tenant AND d.id = p_document)
   ORDER BY 5 NULLS FIRST, 3, 2;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_acknowledgement_status(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.policy_acknowledgement_status(uuid) TO acube_app;
COMMENT ON FUNCTION app.policy_acknowledgement_status(uuid) IS 'For all-branch policies.manage (IMP-176): each employee in post with an active account, whether they acknowledged the document''s latest version and when, and the last version they acknowledged. Not yet acknowledged first.';

-- 8. As 00081 made it, with the policy_document branch.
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
    WHEN 'policy_document' THEN EXISTS (
      SELECT 1 FROM public.policy_document_versions v
        JOIN public.policy_documents d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
       WHERE v.tenant_id = app.current_tenant_id() AND v.file_id = p_file
         AND (NOT d.archived OR app.bound_user_all_scope('policies.manage')))
    ELSE false END
$$;
-- +goose StatementEnd

-- 9.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'policy.published', 'announcements', 'A policy has a new version to read', '/policies', false, false, 'Policies', 'Policy published',
       'To employees when HR publishes a new version of a policy document', 'A policy has a new version', 'Hi {first_name}, a company policy at {company} has a new version to read.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'policy.reminder', 'announcements', 'Please read and acknowledge a policy', '/policies', false, false, 'Policies', 'Policy reminder',
       'To employees who have not acknowledged the latest version, when HR reminds them', 'Please acknowledge a policy', 'Hi {first_name}, a company policy at {company} is waiting for your acknowledgement.'
  FROM app.notification_types;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00084 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM notification_deliveries d USING notifications n WHERE d.notification_id = n.id AND n.notification_type IN ('policy.published', 'policy.reminder');
DELETE FROM notifications WHERE notification_type IN ('policy.published', 'policy.reminder');
DELETE FROM notification_templates WHERE notification_type IN ('policy.published', 'policy.reminder');
DELETE FROM app.notification_types WHERE notification_type IN ('policy.published', 'policy.reminder');
-- The file readers as 00081 made them.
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
DROP FUNCTION app.policy_acknowledgement_status(uuid);
DROP TABLE policy_reminders;
DROP FUNCTION app.policy_reminder_guard();
DROP TABLE policy_acknowledgements;
DROP FUNCTION app.policy_acknowledgement_guard();
DROP TABLE policy_document_versions;
DROP FUNCTION app.policy_version_guard();
DROP TRIGGER a_policy_setting_lock ON policy_documents;
DROP TRIGGER zz_policy_setting_version ON policy_documents;
DROP TRIGGER a_policy_setting_lock ON policy_settings;
DROP TRIGGER zz_policy_setting_version ON policy_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'policies';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'policies';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'policies';
DROP TABLE policy_documents;
DROP FUNCTION app.policy_document_guard();
DROP TRIGGER tenants_policy_settings ON tenants;
DROP FUNCTION app.add_policy_settings();
DROP TABLE policy_settings;
DELETE FROM app.application_audit_actions WHERE action IN ('policy.created', 'policy.updated', 'policy.version_published', 'policy.acknowledged',
  'policy.reminded', 'policy.settings_updated');
DELETE FROM public.role_permissions WHERE permission_code = 'policies.manage';
DELETE FROM app.default_role_permissions WHERE permission_code = 'policies.manage';
DELETE FROM app.permission_codes WHERE code = 'policies.manage';
