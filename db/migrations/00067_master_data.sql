-- Migration 00067 (IMP-144, ORG-005, ORG-006): editable master lists and grades.
-- Provisional defaults under the owner's directive of 2026-12-13 (BUSINESS_RULE_DECISIONS.md,
-- "Master data and grades"); BR-PAY-002 stays open, so grades carry no CTC band.
--
-- 1. app.master_lists: the fixed catalogue of lists (reference data, the same for every company).
--    Four are editable (banks, visa types, countries, family relations) and carry the design's
--    sample values as suggestions. Five mirror a fixed database value set (employee statuses,
--    separation types, document types, help desk categories, bank account types): their values
--    are the CHECK sets, shown read-only; turning one into labels over codes would need its CHECK
--    and branching code migrated (a follow-up).
-- 2. master_values: a company's values of an editable list. Records will reference the value's ID,
--    never its label. Labels are trimmed, 1 to 80 characters, unique per list ignoring case
--    (hidden values included). Added, renamed and hidden or shown by all-branch holders of
--    organization.structure.manage only; never deleted (no DELETE privilege). A hidden value stays
--    on existing records; pickers offer active values only.
-- 3. master_value_labels: each label a value has had and when (valid_from, valid_to), written by
--    the database on add and rename, so a closed record can show the label as at its date.
-- 4. grades (ORG-005): code (unique ignoring case), name, level (orders them), active or inactive;
--    never deleted; all-branch structure managers write. designations.grade_id links one grade of
--    the same company; an inactive grade stays where it is but is not linked anew, and only an
--    all-branch manager changes the link. No CTC band: BR-PAY-002 is open.
-- 5. app.grade_headcounts(): active employees per grade by their current position's designation
--    (counts only), for structure viewers. app.helpdesk_queue_handlers(): the active holders of
--    each help desk queue's handle permission, for structure viewers (routing is read-only).
-- 6. Audit actions.

-- +goose Up
-- Rule 6.
INSERT INTO app.application_audit_actions (action) VALUES
  ('organization.list_value_added'), ('organization.list_value_renamed'), ('organization.list_value_hidden'),
  ('organization.list_value_shown'), ('organization.list_values_suggested_added'), ('grade.created'), ('grade.updated');

-- Rule 1.
CREATE TABLE app.master_lists (
  list_key     text PRIMARY KEY CHECK (list_key ~ '^[a-z][a-z_]{1,40}$'),
  position     integer NOT NULL UNIQUE,
  group_name   text NOT NULL,
  name         text NOT NULL,
  description  text NOT NULL,
  editable     boolean NOT NULL,
  fixed_values jsonb CHECK (fixed_values IS NULL OR jsonb_typeof(fixed_values) = 'array'),
  fixed_note   text,
  suggested    text[],
  CHECK (editable = (fixed_values IS NULL)),
  CHECK (editable = (suggested IS NOT NULL)),
  CHECK (editable = (fixed_note IS NULL))
);
COMMENT ON TABLE app.master_lists IS 'The lists of master data (IMP-144, ORG-006): editable lists hold each company''s values (master_values); fixed lists mirror a database value set and are read-only.';
COMMENT ON COLUMN app.master_lists.fixed_values IS 'A fixed list''s codes and labels, the same set as its CHECK constraint.';
COMMENT ON COLUMN app.master_lists.fixed_note IS 'Why a fixed list cannot be edited here.';
COMMENT ON COLUMN app.master_lists.suggested IS 'An editable list''s suggested values (the design''s samples, Organisation.dc.html), added only when a company asks.';
INSERT INTO app.master_lists (list_key, position, group_name, name, description, editable, fixed_values, fixed_note, suggested) VALUES
  ('employee_statuses', 1, 'People & HR', 'Employee statuses', 'Shown on profiles and used in filters', false,
     '[{"code":"probation","label":"Probation"},{"code":"active","label":"Active"},{"code":"on_notice","label":"On notice"},{"code":"exited","label":"Exited"}]',
     'Set by the system: the employee lifecycle drives probation, notice and exit.', NULL),
  ('separation_types', 2, 'People & HR', 'Separation types', 'Picked when an exit is recorded', false,
     '[{"code":"resignation","label":"Resignation"},{"code":"termination","label":"Termination"},{"code":"retirement","label":"Retirement"},{"code":"end_of_contract","label":"End of contract"},{"code":"absconding","label":"Absconding"},{"code":"medical","label":"Medical"},{"code":"death","label":"Death"}]',
     'Set by the system: exits and settlements branch on the separation type.', NULL),
  ('family_relations', 3, 'People & HR', 'Family relations', 'For family members and nominees', true, NULL, NULL,
     ARRAY['Spouse', 'Child', 'Father', 'Mother', 'Sibling', 'Other']),
  ('document_types', 4, 'People & HR', 'Document categories', 'The types on each employee''s Documents tab', false,
     '[{"code":"offer_letter","label":"Offer letter"},{"code":"appointment_letter","label":"Appointment letter"},{"code":"pan_card","label":"PAN card"},{"code":"passport","label":"Passport"},{"code":"degree_certificate","label":"Degree certificate"},{"code":"experience_letter","label":"Experience letter"},{"code":"relieving_letter","label":"Relieving letter"},{"code":"address_proof","label":"Address proof"},{"code":"bank_proof","label":"Bank proof"},{"code":"other","label":"Other"}]',
     'Set by the system: document review and change requests branch on the type.', NULL),
  ('banks', 5, 'Payroll & banking', 'Banks', 'For salary accounts and the bank file', true, NULL, NULL,
     ARRAY['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank', 'Kotak Mahindra Bank', 'Indian Bank', 'Canara Bank']),
  ('bank_account_types', 6, 'Payroll & banking', 'Bank account types', 'Shown when people add a bank account', false,
     '[{"code":"savings","label":"Savings"},{"code":"current","label":"Current"},{"code":"salary","label":"Salary"}]',
     'Set by the system: bank accounts and change requests check the type.', NULL),
  ('visa_types', 7, 'Travel & immigration', 'Visa types', 'Used on the passport & visa section', true, NULL, NULL,
     ARRAY['B1/B2 business', 'H-1B', 'L-1', 'UK Standard visitor', 'UK Skilled worker', 'Schengen Type C', 'Dubai employment']),
  ('countries', 8, 'Travel & immigration', 'Countries', 'For passports, visas and client locations', true, NULL, NULL,
     ARRAY['India', 'United States', 'United Kingdom', 'Germany', 'UAE', 'Singapore', 'Australia']),
  ('helpdesk_categories', 9, 'Help desk', 'Help desk categories', 'The queues a ticket goes to', false,
     '[{"code":"it","label":"IT"},{"code":"hr","label":"HR"},{"code":"payroll","label":"Payroll"},{"code":"facilities","label":"Facilities"}]',
     'Set by the system: each category is a queue with its own handle permission.', NULL);
REVOKE ALL ON app.master_lists FROM PUBLIC;
GRANT SELECT ON app.master_lists TO acube_app;

-- Rule 2.
CREATE TABLE master_values (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  list_key           text NOT NULL REFERENCES app.master_lists (list_key),
  label              text NOT NULL CHECK (label = btrim(label) AND length(label) BETWEEN 1 AND 80),
  active             boolean NOT NULL DEFAULT true,
  sort_order         integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_by_user_id uuid,
  updated_by_user_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by_user_id) REFERENCES users (tenant_id, id)
);
CREATE UNIQUE INDEX master_values_label_key ON master_values (tenant_id, list_key, lower(label));
CREATE INDEX master_values_list_idx ON master_values (tenant_id, list_key, sort_order);
SELECT app.apply_tenant_policy('master_values');
COMMENT ON TABLE master_values IS 'A company''s values of an editable master list (IMP-144, ORG-006). Records reference the ID, never the label; hidden (inactive), never deleted.';
COMMENT ON COLUMN master_values.list_key IS 'The list (app.master_lists), an editable one; never changes.';
COMMENT ON COLUMN master_values.label IS 'The current label: trimmed, 1 to 80 characters, unique in the list ignoring case, hidden values included.';
COMMENT ON COLUMN master_values.active IS 'False when hidden: kept on existing records, not offered for new ones.';
COMMENT ON COLUMN master_values.sort_order IS 'The order in the list; a new value goes last.';
COMMENT ON COLUMN master_values.created_by_user_id IS 'Who added it (stamped by the database).';
COMMENT ON COLUMN master_values.updated_by_user_id IS 'Who changed it last (stamped by the database).';

-- Rule 3.
CREATE TABLE master_value_labels (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  value_id           uuid NOT NULL,
  label              text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  valid_from         timestamptz NOT NULL,
  valid_to           timestamptz CHECK (valid_to IS NULL OR valid_to >= valid_from),
  changed_by_user_id uuid,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, value_id) REFERENCES master_values (tenant_id, id),
  FOREIGN KEY (tenant_id, changed_by_user_id) REFERENCES users (tenant_id, id)
);
CREATE UNIQUE INDEX master_value_labels_current ON master_value_labels (tenant_id, value_id) WHERE valid_to IS NULL;
CREATE INDEX master_value_labels_value_idx ON master_value_labels (tenant_id, value_id, valid_from);
SELECT app.apply_tenant_policy('master_value_labels');
COMMENT ON TABLE master_value_labels IS 'Each label a master value has had and when (IMP-144), written by the database on add and rename, so a closed record can show the label as at its date.';
COMMENT ON COLUMN master_value_labels.valid_to IS 'When the label was replaced; null for the current one.';
COMMENT ON COLUMN master_value_labels.changed_by_user_id IS 'Who set the label.';

-- +goose StatementBegin
CREATE FUNCTION app.master_value_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  NEW.label := btrim(NEW.label);
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM app.master_lists l WHERE l.list_key = NEW.list_key AND l.editable) THEN
      RAISE EXCEPTION 'list % is fixed and takes no values', NEW.list_key USING ERRCODE = '23514';
    END IF;
    NEW.created_by_user_id := v_user; NEW.updated_by_user_id := v_user;
    NEW.created_at := now(); NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.tenant_id, NEW.list_key, NEW.created_by_user_id, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.list_key, OLD.created_by_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'a value stays in its list' USING ERRCODE = '42501';
  END IF;
  NEW.updated_by_user_id := coalesce(v_user, OLD.updated_by_user_id);
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.master_value_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_at timestamptz := clock_timestamp();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.label IS NOT DISTINCT FROM OLD.label THEN
      RETURN NULL;
    END IF;
    -- Never before the current label began (a clock stepped back): history stays in order (Codex, IMP-144).
    SELECT greatest(v_at, max(l.valid_from)) INTO v_at FROM public.master_value_labels l
     WHERE l.tenant_id = NEW.tenant_id AND l.value_id = NEW.id AND l.valid_to IS NULL;
    v_at := coalesce(v_at, clock_timestamp());
    UPDATE public.master_value_labels l SET valid_to = v_at
     WHERE l.tenant_id = NEW.tenant_id AND l.value_id = NEW.id AND l.valid_to IS NULL;
  END IF;
  INSERT INTO public.master_value_labels (tenant_id, value_id, label, valid_from, changed_by_user_id)
  VALUES (NEW.tenant_id, NEW.id, NEW.label, v_at, NEW.updated_by_user_id);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.master_value_guard(), app.master_value_history() FROM PUBLIC;
CREATE TRIGGER master_values_guard BEFORE INSERT OR UPDATE ON master_values FOR EACH ROW EXECUTE FUNCTION app.master_value_guard();
CREATE TRIGGER master_values_history AFTER INSERT OR UPDATE OF label ON master_values FOR EACH ROW EXECUTE FUNCTION app.master_value_history();
CREATE TRIGGER master_values_no_delete BEFORE DELETE ON master_values FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER master_values_no_truncate BEFORE TRUNCATE ON master_values FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER master_value_labels_no_delete BEFORE DELETE ON master_value_labels FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER master_value_labels_no_truncate BEFORE TRUNCATE ON master_value_labels FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON master_values, master_value_labels FROM acube_app;
GRANT SELECT ON master_values, master_value_labels TO acube_app;
GRANT INSERT (id, tenant_id, list_key, label, active, sort_order), UPDATE (label, active, sort_order) ON master_values TO acube_app;
CREATE POLICY write_permission_insert ON master_values AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.structure.manage')));
CREATE POLICY write_permission_update ON master_values AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_all_scope('organization.structure.manage')))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.structure.manage')));

-- Rule 4.
CREATE TABLE grades (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  code       text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$'),
  name       text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 100),
  level      integer NOT NULL CHECK (level BETWEEN 0 AND 99),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX grades_code_key ON grades (tenant_id, lower(code));
CREATE TRIGGER grades_updated_at BEFORE UPDATE ON grades FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER grades_no_delete BEFORE DELETE ON grades FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER grades_no_truncate BEFORE TRUNCATE ON grades FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('grades');
COMMENT ON TABLE grades IS 'A company''s job grades (IMP-144, ORG-005): code, name and level; inactive, never deleted. No CTC band while BR-PAY-002 is open.';
COMMENT ON COLUMN grades.code IS 'A short code such as G3, unique in the company ignoring case.';
COMMENT ON COLUMN grades.name IS 'The band name, such as Senior.';
COMMENT ON COLUMN grades.level IS 'Orders the grades, lowest first.';
COMMENT ON COLUMN grades.status IS 'active or inactive: an inactive grade stays on its designations but is not linked anew.';
REVOKE ALL ON grades FROM acube_app;
GRANT SELECT ON grades TO acube_app;
GRANT INSERT (id, tenant_id, code, name, level, status), UPDATE (code, name, level, status) ON grades TO acube_app;
CREATE POLICY write_permission_insert ON grades AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.structure.manage')));
CREATE POLICY write_permission_update ON grades AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_all_scope('organization.structure.manage')))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.structure.manage')));

ALTER TABLE designations ADD COLUMN grade_id uuid,
  ADD CONSTRAINT designations_grade_fkey FOREIGN KEY (tenant_id, grade_id) REFERENCES grades (tenant_id, id);
CREATE INDEX designations_grade_idx ON designations (tenant_id, grade_id) WHERE grade_id IS NOT NULL;
COMMENT ON COLUMN designations.grade_id IS 'The designation''s grade (IMP-144, one per designation), of the same company; changed by all-branch structure managers only.';

-- +goose StatementBegin
CREATE FUNCTION app.designation_grade_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_status text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.grade_id IS NOT DISTINCT FROM OLD.grade_id THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.grade_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF app.current_user_id() IS NOT NULL AND NOT app.bound_user_all_scope('organization.structure.manage') THEN
    RAISE EXCEPTION 'only an all-branch structure manager changes a designation''s grade' USING ERRCODE = '42501';
  END IF;
  IF NEW.grade_id IS NOT NULL THEN
    -- Another company's grade is not visible here; the foreign key refuses it.
    SELECT g.status INTO v_status FROM public.grades g WHERE g.tenant_id = NEW.tenant_id AND g.id = NEW.grade_id;
    IF v_status = 'inactive' THEN
      RAISE EXCEPTION 'an inactive grade is not linked anew' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.designation_grade_guard() FROM PUBLIC;
CREATE TRIGGER designations_grade_guard BEFORE INSERT OR UPDATE ON designations FOR EACH ROW EXECUTE FUNCTION app.designation_grade_guard();

-- Rule 5.
-- +goose StatementBegin
CREATE FUNCTION app.grade_headcounts() RETURNS TABLE (grade_id uuid, people integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT g.id, (SELECT count(DISTINCT e.id)::integer
                  FROM public.employees e
                  JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
                  JOIN public.designations d ON d.tenant_id = p.tenant_id AND d.id = p.designation_id
                 WHERE e.tenant_id = g.tenant_id AND e.status <> 'exited' AND d.grade_id = g.id
                   AND p.effective_from <= app.company_today(g.tenant_id)
                   AND (p.effective_to IS NULL OR p.effective_to > app.company_today(g.tenant_id)))
    FROM public.grades g
   WHERE g.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND app.current_user_has_permission('organization.structure.view')
   ORDER BY g.level, lower(g.code)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.grade_headcounts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.grade_headcounts() TO acube_app;
COMMENT ON FUNCTION app.grade_headcounts() IS 'Active employees per grade by their current position''s designation, counts only (IMP-144), for organization.structure.view holders.';

-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_queue_handlers() RETURNS TABLE (queue text, user_id uuid, display_name text, all_branches boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT split_part(rp.permission_code, '.', 2), u.id, u.display_name, bool_or(ur.all_branches)
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code IN ('helpdesk.it.handle', 'helpdesk.hr.handle', 'helpdesk.payroll.handle', 'helpdesk.facilities.handle')
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND app.current_user_has_permission('organization.structure.view')
   GROUP BY 1, u.id, u.display_name
   ORDER BY 1, lower(u.display_name), u.id
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.helpdesk_queue_handlers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.helpdesk_queue_handlers() TO acube_app;
COMMENT ON FUNCTION app.helpdesk_queue_handlers() IS 'The active users who handle each help desk queue (IMP-144, read-only routing), for organization.structure.view holders.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00067 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.helpdesk_queue_handlers();
DROP FUNCTION app.grade_headcounts();
DROP TRIGGER designations_grade_guard ON designations;
DROP FUNCTION app.designation_grade_guard();
ALTER TABLE designations DROP COLUMN grade_id;
DROP TABLE grades;
DROP TABLE master_value_labels;
DROP TABLE master_values;
DROP FUNCTION app.master_value_history();
DROP FUNCTION app.master_value_guard();
DROP TABLE app.master_lists;
DELETE FROM app.application_audit_actions WHERE action IN ('organization.list_value_added', 'organization.list_value_renamed',
  'organization.list_value_hidden', 'organization.list_value_shown', 'organization.list_values_suggested_added', 'grade.created', 'grade.updated');
