-- +goose Up
-- IMP-185 (owner decision 2026-12-16 F7, amending item 18; BR-DATA-001; SEC-007, AUD-002): data
-- retention settings per data category, the daily retention job, the storage sweeper's queue, and
-- HR's erasure of a former employee's non-statutory personal data, approved by a second person.
-- Keeping data indefinitely is the default: every category is off until an org admin turns it on.
-- Statutory records (payroll, tax, PF/ESI, settlements, the audit log) have no erase option. The
-- Aadhaar last 4 digits and card go at exit + 1 year whatever the settings (00081's purge, now run
-- daily). Nothing here is a compliance claim: the DPDP Act's erasure principle (s.8(7)) conflicts with
-- the default, and the legal adviser confirms every category, period and what is kept (BR-DATA-001).
-- 1. Audit actions: retention.settings_updated and employee.erasure_requested, _approved, _rejected,
--    _cancelled (the API's, details without personal data); employee.personal_data_erased and
--    retention.purged (the database's, counts only, never an erased value).
-- 2. Permission employees.erasure.manage (tenant, admin-assignable, sensitive): request, approve,
--    reject and see erasures, for all branches only. HR uses it; an org admin assigns it.
-- 3. app.retention_categories: the catalogue the screen shows: the categories a company may turn on
--    (with the date each counts from), the statutory ones kept with no erase option, and the fixed
--    Aadhaar rule, each with what it covers, its legal basis note and its source.
-- 4. retention_settings: per company one row, a period in months (1 to 1200) per category, null =
--    keep indefinitely (the default). Area retention of IMP-152 (org admin's organization.settings.
--    manage, all branches): versioned, audited by the API, lockable.
-- 5. Deletion while purging: the append-only delete guards of help desk tickets, messages and events,
--    leave refusals, employee documents and files, and the timesheet entry guard, let through owner
--    code that has set the transaction-local mark app.retention_purge (never a runtime role; acube_app
--    has no DELETE grant on any of them but timesheet entries, whose guard still refuses it). The
--    Aadhaar card's own mark (00081) keeps working.
-- 6. app.retention_purge(tenant, category, cutoff, limit): one category's rows older than the cutoff,
--    never in an open payroll month (attendance, leave) or an open leave year (leave); objects of
--    deleted files queued for the sweeper.
-- 7. The erasure: app.erasure_counts (what would be erased and what is kept, counts only),
--    app.erase_personal_data (does it, audited employee.personal_data_erased with counts),
--    app.erasure_preview (the bound HR's preview).
-- 8. erasure_requests: maker-checker. HR (all branches) asks with a reason; another holder approves
--    (which erases, in the same statement) or rejects with a note; the asker may cancel. Only a
--    former employee (exited); one pending request per person; never deleted.
-- 9. retention_runs and the job: app.retention_due_companies and app.retention_run_company (acube_worker
--    only). A period applies only once it has been in force for 7 days (a safety delay: a mistaken
--    change can be undone before anything goes), at the longer of the two periods; each run is
--    limited per category and finishes on the next hourly pass of the same day.
-- 10. The storage sweeper's queue: file_object_purges gains attempts; app.file_object_purges_due,
--     app.file_object_purge_done and app.file_object_purge_failed (acube_worker only);
--     app.file_object_purges_waiting() tells the bound company how many objects wait.

-- 1.
INSERT INTO app.application_audit_actions (action) VALUES
  ('retention.settings_updated'), ('employee.erasure_requested'), ('employee.erasure_approved'),
  ('employee.erasure_rejected'), ('employee.erasure_cancelled');
INSERT INTO app.database_audit_actions (action) VALUES ('employee.personal_data_erased'), ('retention.purged');

-- 2.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('employees.erasure.manage', 'tenant', 'admin_assignable', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'employees.erasure.manage', 'use'), ('org_admin', 'employees.erasure.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'employees.erasure.manage'
ON CONFLICT DO NOTHING;

-- 3.
CREATE TABLE app.retention_categories (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{1,39}$'),
  kind        text NOT NULL CHECK (kind IN ('setting', 'kept', 'fixed')),
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  covers      text NOT NULL CHECK (length(covers) BETWEEN 1 AND 500),
  counts_from text CHECK (length(counts_from) BETWEEN 1 AND 200),
  legal_basis text NOT NULL CHECK (length(legal_basis) BETWEEN 1 AND 600),
  source      text NOT NULL CHECK (length(source) BETWEEN 1 AND 300),
  sort_order  smallint NOT NULL UNIQUE,
  CHECK ((kind = 'setting') = (counts_from IS NOT NULL))
);
COMMENT ON TABLE app.retention_categories IS 'The data categories of the retention settings (IMP-185; F7, BR-DATA-001): those a company may turn on (setting), the statutory ones kept with no erase option (kept), and the fixed Aadhaar rule (fixed). Platform catalogue, read-only to acube_app. Provisional texts for the legal adviser; no compliance is claimed.';
INSERT INTO app.retention_categories (key, kind, title, covers, counts_from, legal_basis, source, sort_order) VALUES
  ('attendance', 'setting', 'Attendance',
   'Check-in and check-out times and decided attendance corrections. No location is collected. Only days in a payroll month already approved are removed.',
   'The day worked',
   'No period is set by the owner. Attendance may be a register labour law asks the company to keep for some years; the legal adviser to confirm before turning this on (BR-DATA-001).',
   'Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm', 10),
  ('leave', 'setting', 'Leave requests',
   'Decided leave requests and their refusal records, once their leave year is closed and their payroll month approved. Balances carried into later years stay.',
   'The last day of leave',
   'No period is set by the owner. Leave may be a register labour law asks the company to keep for some years; the legal adviser to confirm before turning this on (BR-DATA-001).',
   'Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm', 20),
  ('timesheets', 'setting', 'Timesheets',
   'Timesheet weeks and their entries, except weeks still waiting for approval. Project hours reports for those weeks change.',
   'The last day of the week',
   'No statutory period is known to the project; project or client contracts may ask for longer. The legal adviser to confirm (BR-DATA-001).',
   'Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm', 30),
  ('helpdesk', 'setting', 'Help desk tickets',
   'Closed tickets with their conversation and history.',
   'The day the ticket was closed',
   'No statutory period is known to the project. The legal adviser to confirm (BR-DATA-001).',
   'Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm', 40),
  ('notifications', 'setting', 'Notifications',
   'In-app notifications and their delivery records, except one whose email is still waiting to go.',
   'The day it was sent',
   'Operational messages; no statutory period is known to the project. The legal adviser to confirm (BR-DATA-001).',
   'Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm', 50),
  ('documents', 'setting', 'Former employees'' documents',
   'Documents uploaded to a former employee''s record: PAN card, passport, certificates, experience letters, address and bank proofs and other files. Offer, appointment and relieving letters, and a proof kept with a bank or PAN change, stay.',
   'The exit date',
   'Personal documents of people who have left; no statutory period is known to the project. The legal adviser to confirm (BR-DATA-001).',
   'Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm', 60),
  ('former_employee_details', 'setting', 'Former employees'' contact details',
   'Personal email, mobile, preferred name, current and permanent address and the emergency contact of people who have left. Names, employee code, work email, dates and positions stay: payroll, tax and PF/ESI records name them.',
   'The exit date',
   'Personal data of people who have left; no statutory period is known to the project. The legal adviser to confirm (BR-DATA-001).',
   'Owner decision 2026-12-16 (F7): off by default; provisional, legal adviser to confirm', 70),
  ('payroll', 'kept', 'Payroll and wage records',
   'Salaries, payroll runs, payslips, loans, reimbursements and bank payment advices.',
   NULL,
   'Statutory: labour and tax law require wage records to be kept. No erase option; the period is for the CA and the legal adviser to confirm.',
   'Owner decision 2026-12-16 (F7): statutory records are not erased', 110),
  ('tax', 'kept', 'Tax records',
   'PAN, tax declarations and proofs, TDS figures and the Form 130 drafts.',
   NULL,
   'Statutory: income-tax law requires these to be kept. No erase option; the period is for the CA to confirm.',
   'Owner decision 2026-12-16 (F7): statutory records are not erased', 120),
  ('pf_esi', 'kept', 'PF and ESI records',
   'UAN, ESI insurance number, EPS membership and the ECR and ESI outputs of approved runs.',
   NULL,
   'Statutory: the EPF and ESI schemes require these to be kept. No erase option; the period is for the CA to confirm.',
   'Owner decision 2026-12-16 (F7): statutory records are not erased', 130),
  ('settlements', 'kept', 'Exits and settlements',
   'Exit cases and full and final settlements.',
   NULL,
   'Statutory: settlement, gratuity and tax records. No erase option; the period is for the CA and the legal adviser to confirm.',
   'Owner decision 2026-12-16 (F7): statutory records are not erased', 140),
  ('audit', 'kept', 'Audit log',
   'Who did what and when. It never holds erased values: an erasure is recorded with counts only.',
   NULL,
   'Kept as the evidence of every change, erasures included. No erase option; the legal adviser to confirm the period.',
   'Owner decision 2026-12-16 (F7); the audit log is append-only (AUD-002)', 150),
  ('aadhaar', 'fixed', 'Aadhaar last 4 digits and card',
   'The last 4 digits and the Aadhaar card copy of people who have left.',
   NULL,
   'Deleted one year after the exit date, whatever the settings say, as the purpose notice tells employees. The legal adviser to confirm (BR-DATA-002).',
   'Owner decision 2026-12-16 (F6, F7)', 210);
REVOKE ALL ON app.retention_categories FROM PUBLIC;
GRANT SELECT ON app.retention_categories TO acube_app;

-- 4.
CREATE TABLE retention_settings (
  tenant_id                      uuid PRIMARY KEY REFERENCES tenants (id),
  attendance_months              smallint CHECK (attendance_months BETWEEN 1 AND 1200),
  leave_months                   smallint CHECK (leave_months BETWEEN 1 AND 1200),
  timesheets_months              smallint CHECK (timesheets_months BETWEEN 1 AND 1200),
  helpdesk_months                smallint CHECK (helpdesk_months BETWEEN 1 AND 1200),
  notifications_months           smallint CHECK (notifications_months BETWEEN 1 AND 1200),
  documents_months               smallint CHECK (documents_months BETWEEN 1 AND 1200),
  former_employee_details_months smallint CHECK (former_employee_details_months BETWEEN 1 AND 1200),
  updated_at                     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE retention_settings IS 'Per company: how long each data category is kept (IMP-185; owner decision 2026-12-16 F7, BR-DATA-001). Null is keep indefinitely, the default for every category; a number is months from the date the category counts from. Area retention: versioned, audited, lockable by an org admin. A period applies once in force for 7 days. Provisional; the legal adviser confirms.';
SELECT app.apply_tenant_policy('retention_settings');
INSERT INTO retention_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER retention_settings_updated_at BEFORE UPDATE ON retention_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER retention_settings_no_delete BEFORE DELETE ON retention_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER retention_settings_no_truncate BEFORE TRUNCATE ON retention_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_retention_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.retention_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_retention_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_retention_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_retention_settings();

REVOKE ALL ON retention_settings FROM acube_app, acube_platform;
GRANT SELECT ON retention_settings TO acube_app;
GRANT UPDATE (attendance_months, leave_months, timesheets_months, helpdesk_months, notifications_months, documents_months,
  former_employee_details_months) ON retention_settings TO acube_app;
CREATE POLICY retention_settings_update ON retention_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage')) WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('retention', 'Data retention', 'retention_settings', '{retention_settings}', 'organization.settings.manage', 'none', false,
   'Owner decision 2026-12-16 (F7, amending item 18): keep indefinitely; each category off until turned on; provisional, legal adviser to confirm (BR-DATA-001)',
   '/admin/settings/retention', (SELECT max(sort_order) + 1 FROM app.policy_setting_areas));
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'retention', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'retention'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'retention') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON retention_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('retention');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON retention_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('retention');

-- 5. One delete guard for the append-only tables the retention job and the erasure may empty: it
--    refuses unless owner code has set the purge mark (or, for documents and files, 00081's mark for
--    the one Aadhaar card file it names). A runtime role is never let through, whatever it sets.
-- +goose StatementBegin
CREATE FUNCTION app.reject_delete_unless_purging() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_card text := current_setting('app.aadhaar_card_delete', true);
  v_file text;
BEGIN
  IF current_user NOT IN ('acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer') THEN
    IF coalesce(current_setting('app.retention_purge', true), '') = 'on' THEN
      RETURN OLD;
    END IF;
    IF coalesce(v_card, '') <> '' AND TG_TABLE_NAME IN ('employee_documents', 'files') THEN
      IF TG_TABLE_NAME = 'employee_documents' THEN
        v_file := OLD.file_id::text;
      ELSE
        v_file := OLD.id::text;
      END IF;
      IF v_card = v_file THEN
        RETURN OLD;
      END IF;
    END IF;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reject_delete_unless_purging() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.reject_delete_unless_purging() IS 'Delete guard of append-only tables the retention job and the erasure empty (IMP-185): refuses unless owner code set app.retention_purge (or 00081''s Aadhaar card mark names the file). Never lets a runtime role through.';
DROP TRIGGER employee_documents_no_delete ON employee_documents;
CREATE TRIGGER employee_documents_no_delete BEFORE DELETE ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
DROP TRIGGER files_no_delete ON files;
CREATE TRIGGER files_no_delete BEFORE DELETE ON files FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
DROP FUNCTION app.reject_delete_except_aadhaar_card();
DROP TRIGGER helpdesk_tickets_no_delete ON helpdesk_tickets;
CREATE TRIGGER helpdesk_tickets_no_delete BEFORE DELETE ON helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
DROP TRIGGER helpdesk_messages_no_delete ON helpdesk_messages;
CREATE TRIGGER helpdesk_messages_no_delete BEFORE DELETE ON helpdesk_messages FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
DROP TRIGGER helpdesk_ticket_events_no_delete ON helpdesk_ticket_events;
CREATE TRIGGER helpdesk_ticket_events_no_delete BEFORE DELETE ON helpdesk_ticket_events FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
DROP TRIGGER leave_refusals_append_only ON leave_refusals;
CREATE TRIGGER leave_refusals_no_update BEFORE UPDATE ON leave_refusals FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER leave_refusals_no_delete BEFORE DELETE ON leave_refusals FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();

-- The timesheet entry guard as 00026 made it, letting the purge delete entries of a decided week.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_timesheet_entry() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  w record;
  day_total numeric;
BEGIN
  IF TG_OP = 'DELETE' AND coalesce(current_setting('app.retention_purge', true), '') = 'on'
     AND current_user NOT IN ('acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer') THEN
    RETURN OLD;
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT x.status INTO w FROM public.timesheet_weeks x WHERE x.tenant_id = OLD.tenant_id AND x.id = OLD.week_id;
    IF w.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'timesheet week % is %; its entries cannot change', OLD.week_id, w.status USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    IF NEW.week_id <> OLD.week_id OR NEW.employee_id <> OLD.employee_id THEN
      RAISE EXCEPTION 'a timesheet entry stays in its week' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT x.employee_id, x.week_start, x.status INTO w FROM public.timesheet_weeks x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.week_id;
  IF w.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'timesheet week % is %; its entries cannot change', NEW.week_id, w.status USING ERRCODE = '23514';
  END IF;
  IF w.employee_id <> NEW.employee_id OR NEW.work_date NOT BETWEEN w.week_start AND w.week_start + 6 THEN
    RAISE EXCEPTION 'timesheet entry is outside its week' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_assignments a
                   JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.status <> 'closed'
                  WHERE a.tenant_id = NEW.tenant_id AND a.employee_id = NEW.employee_id AND a.project_id = NEW.project_id
                    AND a.start_date <= NEW.work_date AND (a.end_date IS NULL OR a.end_date >= NEW.work_date)) THEN
    RAISE EXCEPTION 'not assigned to project % on %', NEW.project_id, NEW.work_date USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(e.actual_hours), 0) INTO day_total FROM public.timesheet_entries e
   WHERE e.tenant_id = NEW.tenant_id AND e.employee_id = NEW.employee_id AND e.work_date = NEW.work_date AND e.id <> NEW.id;
  IF day_total + NEW.actual_hours > 12 THEN
    RAISE EXCEPTION 'more than 12 hours on %', NEW.work_date USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Whether owner code is purging now (the transaction-local mark, never for a runtime role): the
-- onboarding guards stand aside for it, so an erasure replaces the onboarding's personal email.
-- +goose StatementBegin
CREATE FUNCTION app.retention_purging() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(current_setting('app.retention_purge', true), '') = 'on'
     AND current_user NOT IN ('acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_purging() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.retention_purging() TO acube_app;
COMMENT ON FUNCTION app.retention_purging() IS 'True while owner code purges or erases (app.retention_purge set by a non-runtime role) (IMP-185). The onboarding triggers'' WHEN; false for every runtime role.';

-- +goose StatementBegin
CREATE FUNCTION app.erased_email() RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$ SELECT 'erased@erased.invalid' $$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erased_email() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.erased_email() IS 'The placeholder an erasure puts in place of a NOT NULL personal email (IMP-185): the reserved .invalid domain (RFC 2606), so nothing is ever sent to it. Internal.';

DROP TRIGGER onboardings_guard ON onboardings;
CREATE TRIGGER onboardings_guard BEFORE INSERT OR UPDATE ON onboardings FOR EACH ROW WHEN (NOT app.retention_purging()) EXECUTE FUNCTION app.onboarding_guard();
DROP TRIGGER onboardings_verify ON onboardings;
CREATE TRIGGER onboardings_verify BEFORE INSERT OR UPDATE ON onboardings FOR EACH ROW WHEN (NOT app.retention_purging()) EXECUTE FUNCTION app.onboarding_check();

-- 6. Shared pieces: the personal document types an erasure or the documents category removes, and
--    deleting documents with their files (the stored objects queued for the sweeper).
-- +goose StatementBegin
CREATE FUNCTION app.personal_document_types() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ARRAY['pan_card', 'passport', 'degree_certificate', 'experience_letter', 'address_proof', 'bank_proof', 'other']
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.personal_document_types() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.personal_document_types() IS 'The employee document types an erasure or the documents retention category removes (IMP-185, agent default for the legal adviser): not the letters the company issued (offer, appointment, relieving), not the Aadhaar card (its own rule). Internal.';

-- +goose StatementBegin
CREATE FUNCTION app.delete_employee_documents(p_tenant uuid, p_documents uuid[]) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  PERFORM set_config('app.retention_purge', 'on', true);
  FOR r IN SELECT d.id, d.file_id, f.object_key, f.purpose
             FROM public.employee_documents d
             JOIN public.files f ON f.tenant_id = d.tenant_id AND f.id = d.file_id
            WHERE d.tenant_id = p_tenant AND d.id = ANY (p_documents)
              AND NOT EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id)
              FOR UPDATE OF d LOOP
    DELETE FROM public.employee_documents WHERE tenant_id = p_tenant AND id = r.id;
    IF r.purpose = 'employee_document'
       AND NOT EXISTS (SELECT 1 FROM public.employee_documents x WHERE x.tenant_id = p_tenant AND x.file_id = r.file_id) THEN
      INSERT INTO public.file_object_purges (tenant_id, object_key) VALUES (p_tenant, r.object_key) ON CONFLICT DO NOTHING;
      DELETE FROM public.files WHERE tenant_id = p_tenant AND id = r.file_id;
    END IF;
    n := n + 1;
  END LOOP;
  PERFORM set_config('app.retention_purge', '', true);
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.delete_employee_documents(uuid, uuid[]) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.delete_employee_documents(uuid, uuid[]) IS 'Deletes the given employee documents of a company and their files, queueing the stored objects in file_object_purges (IMP-185). A document kept as the proof of a bank or PAN change is left. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.clear_employee_contact(p_tenant uuid, p_employee uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n integer;
  o integer;
  v_prev text;
BEGIN
  SELECT num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                      e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                      e.emergency_contact_relation, e.emergency_contact_phone)
    INTO n FROM public.employees e WHERE e.tenant_id = p_tenant AND e.id = p_employee;
  n := coalesce(n, 0);
  IF n > 0 THEN
    UPDATE public.employees SET preferred_name = NULL, mobile_phone = NULL, personal_email = NULL, current_address = NULL,
           current_city = NULL, current_pin = NULL, permanent_address = NULL, permanent_city = NULL, permanent_pin = NULL,
           emergency_contact_name = NULL, emergency_contact_relation = NULL, emergency_contact_phone = NULL
     WHERE tenant_id = p_tenant AND id = p_employee;
  END IF;
  -- The personal email the onboarding was sent to (NOT NULL there): replaced by a placeholder that
  -- never reaches anyone, past the onboarding guards (app.retention_purging).
  SELECT count(*) INTO o FROM public.onboardings x
   WHERE x.tenant_id = p_tenant AND x.employee_id = p_employee AND x.personal_email <> app.erased_email();
  IF o > 0 THEN
    v_prev := coalesce(current_setting('app.retention_purge', true), '');
    PERFORM set_config('app.retention_purge', 'on', true);
    UPDATE public.onboardings SET personal_email = app.erased_email()
     WHERE tenant_id = p_tenant AND employee_id = p_employee AND personal_email <> app.erased_email();
    PERFORM set_config('app.retention_purge', v_prev, true);
  END IF;
  RETURN n + o;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.clear_employee_contact(uuid, uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.clear_employee_contact(uuid, uuid) IS 'Clears an employee''s personal contact fields (preferred name, mobile, personal email, addresses, emergency contact) and the onboarding''s personal email (replaced by app.erased_email()), and returns how many were filled (IMP-185). Names, code, work email, birth date, gender, dates and positions stay. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.delete_helpdesk_tickets(p_tenant uuid, p_tickets uuid[]) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  PERFORM set_config('app.retention_purge', 'on', true);
  DELETE FROM public.helpdesk_ticket_events WHERE tenant_id = p_tenant AND ticket_id = ANY (p_tickets);
  DELETE FROM public.helpdesk_messages WHERE tenant_id = p_tenant AND ticket_id = ANY (p_tickets);
  DELETE FROM public.helpdesk_tickets WHERE tenant_id = p_tenant AND id = ANY (p_tickets);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.retention_purge', '', true);
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.delete_helpdesk_tickets(uuid, uuid[]) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.delete_helpdesk_tickets(uuid, uuid[]) IS 'Deletes help desk tickets of a company with their messages and events (IMP-185). Owner only.';

-- One category's rows older than the cutoff (a day in the company's calendar), at most p_limit of the
-- category's main rows; returns how many. Attendance and leave never touch a day after the last
-- approved payroll month, nor leave a year not yet closed; a pending request or an unsent email stays.
-- +goose StatementBegin
CREATE FUNCTION app.retention_purge(p_tenant uuid, p_key text, p_cutoff date, p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n integer := 0;
  m integer := 0;
  v_ids uuid[];
  v_closed date;
  v_from timestamptz;
  v_tz text;
BEGIN
  IF p_cutoff IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100000 THEN
    RAISE EXCEPTION 'give a cutoff and a limit of 1 to 100000' USING ERRCODE = '22023';
  END IF;
  SELECT tn.timezone INTO v_tz FROM public.tenants tn WHERE tn.id = p_tenant;
  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'no such company' USING ERRCODE = '22023';
  END IF;
  v_from := p_cutoff::timestamp AT TIME ZONE v_tz;
  v_closed := app.policy_closed_through_of(p_tenant, 'payroll');
  -- Never past a month without an approved or disbursed regular run (an open run, or one not made, before
  -- a later approved month): attendance and leave stay until every month up to them is paid.
  SELECT least(v_closed, min(m.m)::date - 1) INTO v_closed
    FROM generate_series((SELECT min(r.period) FROM public.payroll_runs r WHERE r.tenant_id = p_tenant AND r.kind = 'regular')::timestamp,
                         date_trunc('month', v_closed)::timestamp, interval '1 month') m(m)
   WHERE NOT EXISTS (SELECT 1 FROM public.payroll_runs r
                      WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.period = m.m::date AND r.status IN ('approved', 'disbursed'));
  PERFORM set_config('app.retention_purge', 'on', true);
  CASE p_key
    WHEN 'attendance' THEN
      IF v_closed IS NOT NULL THEN
        WITH d AS (DELETE FROM public.attendance_punches x
                    WHERE x.tenant_id = p_tenant AND x.id IN (
                      SELECT y.id FROM public.attendance_punches y
                       WHERE y.tenant_id = p_tenant AND y.work_date < p_cutoff AND y.work_date <= v_closed
                       ORDER BY y.work_date LIMIT p_limit)
                   RETURNING 1)
        SELECT count(*) INTO n FROM d;
        IF n < p_limit THEN
          WITH d AS (DELETE FROM public.attendance_corrections x
                      WHERE x.tenant_id = p_tenant AND x.id IN (
                        SELECT y.id FROM public.attendance_corrections y
                         WHERE y.tenant_id = p_tenant AND y.status <> 'pending' AND y.work_date < p_cutoff AND y.work_date <= v_closed
                         ORDER BY y.work_date LIMIT p_limit - n)
                     RETURNING 1)
          SELECT count(*) INTO m FROM d;
          n := n + m;
        END IF;
      END IF;
    WHEN 'leave' THEN
      IF v_closed IS NOT NULL THEN
        SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
          SELECT r.id FROM public.leave_requests r
           WHERE r.tenant_id = p_tenant AND r.status <> 'pending' AND r.end_date < p_cutoff AND r.end_date <= v_closed
             AND EXISTS (SELECT 1 FROM public.leave_year_closings c
                          WHERE c.tenant_id = r.tenant_id AND c.year >= extract(year FROM r.end_date)::integer)
           ORDER BY r.end_date LIMIT p_limit) y;
        DELETE FROM public.leave_refusals WHERE tenant_id = p_tenant AND leave_request_id = ANY (v_ids);
        DELETE FROM public.leave_requests WHERE tenant_id = p_tenant AND id = ANY (v_ids);
        GET DIAGNOSTICS n = ROW_COUNT;
      END IF;
    WHEN 'timesheets' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT w.id FROM public.timesheet_weeks w
         WHERE w.tenant_id = p_tenant AND w.status <> 'submitted' AND w.week_start + 6 < p_cutoff
         ORDER BY w.week_start LIMIT p_limit) y;
      DELETE FROM public.timesheet_entries WHERE tenant_id = p_tenant AND week_id = ANY (v_ids);
      DELETE FROM public.timesheet_weeks WHERE tenant_id = p_tenant AND id = ANY (v_ids);
      GET DIAGNOSTICS n = ROW_COUNT;
    WHEN 'helpdesk' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT t.id FROM public.helpdesk_tickets t
         WHERE t.tenant_id = p_tenant AND t.status = 'closed' AND t.closed_at < v_from
         ORDER BY t.closed_at LIMIT p_limit) y;
      n := app.delete_helpdesk_tickets(p_tenant, v_ids);
      PERFORM set_config('app.retention_purge', 'on', true);
    WHEN 'notifications' THEN
      WITH d AS (DELETE FROM public.notifications x
                  WHERE x.tenant_id = p_tenant AND x.id IN (
                    SELECT y.id FROM public.notifications y
                     WHERE y.tenant_id = p_tenant AND y.created_at < v_from
                       AND NOT EXISTS (SELECT 1 FROM public.notification_deliveries q
                                        WHERE q.tenant_id = y.tenant_id AND q.notification_id = y.id AND q.status = 'queued')
                     ORDER BY y.created_at LIMIT p_limit)
                 RETURNING 1)
      SELECT count(*) INTO n FROM d;
    WHEN 'documents' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT d.id FROM public.employee_documents d
          JOIN public.employees e ON e.tenant_id = d.tenant_id AND e.id = d.employee_id
         WHERE d.tenant_id = p_tenant AND e.status = 'exited' AND e.exit_date < p_cutoff
           AND d.document_type = ANY (app.personal_document_types())
           AND NOT EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id)
         ORDER BY e.exit_date, d.id LIMIT p_limit) y;
      n := app.delete_employee_documents(p_tenant, v_ids);
      PERFORM set_config('app.retention_purge', 'on', true);
    WHEN 'former_employee_details' THEN
      FOR v_ids IN SELECT ARRAY[e.id] FROM public.employees e
                    WHERE e.tenant_id = p_tenant AND e.status = 'exited' AND e.exit_date < p_cutoff
                      AND (num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                                       e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                                       e.emergency_contact_relation, e.emergency_contact_phone) > 0
                          OR EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = e.tenant_id AND o.employee_id = e.id
                                       AND o.personal_email <> app.erased_email()))
                    ORDER BY e.exit_date, e.id LIMIT p_limit LOOP
        PERFORM app.clear_employee_contact(p_tenant, v_ids[1]);
        n := n + 1;
      END LOOP;
    ELSE
      PERFORM set_config('app.retention_purge', '', true);
      RAISE EXCEPTION 'unknown retention category %', p_key USING ERRCODE = '22023';
  END CASE;
  PERFORM set_config('app.retention_purge', '', true);
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_purge(uuid, text, date, integer) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.retention_purge(uuid, text, date, integer) IS 'Deletes up to p_limit of one retention category''s rows of a company older than the cutoff day (IMP-185): attendance and leave only in approved payroll months (leave also in closed leave years), decided requests and weeks only, closed tickets, sent notifications, former employees'' personal documents and contact details. Never a statutory record. Owner only; the job calls it.';

-- 7. The erasure of one former employee: what goes and what stays, counted.
-- +goose StatementBegin
CREATE FUNCTION app.erasure_counts(p_tenant uuid, p_employee uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_build_object(
    'erase', pg_catalog.jsonb_build_object(
      'contact_details', num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                                      e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                                      e.emergency_contact_relation, e.emergency_contact_phone)
                         + (SELECT count(*) FROM public.onboardings o WHERE o.tenant_id = e.tenant_id AND o.employee_id = e.id
                              AND o.personal_email <> app.erased_email()),
      'aadhaar', (SELECT count(*) FROM public.employee_aadhaar a WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_documents d WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type = 'aadhaar_card'
                      AND NOT EXISTS (SELECT 1 FROM public.employee_aadhaar a WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id)),
      'personal_documents', (SELECT count(*) FROM public.employee_documents d
                              WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type = ANY (app.personal_document_types())
                                AND NOT EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id)),
      'notifications', (SELECT count(*) FROM public.notifications n WHERE n.tenant_id = e.tenant_id AND e.user_id IS NOT NULL AND n.recipient_user_id = e.user_id),
      'helpdesk_tickets', (SELECT count(*) FROM public.helpdesk_tickets t
                            WHERE t.tenant_id = e.tenant_id AND (t.requester_employee_id = e.id OR (e.user_id IS NOT NULL AND t.requester_user_id = e.user_id))),
      'exit_interview', (SELECT count(*) FROM public.exit_interviews i JOIN public.exit_cases c ON c.tenant_id = i.tenant_id AND c.id = i.case_id
                          WHERE i.tenant_id = e.tenant_id AND c.employee_id = e.id AND c.status <> 'withdrawn' AND (i.notes IS NOT NULL OR i.rehire IS NOT NULL))),
    'keep', pg_catalog.jsonb_build_object(
      'identity', 1,
      'payroll', (SELECT count(*) FROM public.payroll_run_lines l WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_bank_accounts b WHERE b.tenant_id = e.tenant_id AND b.employee_id = e.id),
      'tax', (SELECT count(*) FROM public.employee_tax_ids x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_declarations x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_proofs x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'pf_esi', (SELECT count(*) FROM public.employee_statutory_numbers x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'settlements', (SELECT count(*) FROM public.exit_cases x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                     + (SELECT count(*) FROM public.settlements x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'employment_letters', (SELECT count(*) FROM public.employee_documents d
                              WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type <> 'aadhaar_card'
                                AND (NOT (d.document_type = ANY (app.personal_document_types()))
                                     OR EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id))),
      'work_records', (SELECT count(*) FROM public.attendance_punches x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.leave_requests x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.timesheet_weeks x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'audit', (SELECT count(*) FROM public.audit_events x WHERE x.tenant_id = e.tenant_id AND x.entity_id = e.id),
      'sign_in_account', CASE WHEN e.user_id IS NULL THEN 0 ELSE 1 END))
    FROM public.employees e
   WHERE e.tenant_id = p_tenant AND e.id = p_employee
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erasure_counts(uuid, uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.erasure_counts(uuid, uuid) IS 'What an erasure of an employee would erase and what it keeps, as counts only (IMP-185): never a value. Owner only.';

-- Does the erasure: contact details cleared; the Aadhaar digits deleted (the card goes with them,
-- 00081); personal documents and their files deleted (objects queued); the person's notifications and
-- the help desk tickets they raised deleted; the exit interview's notes and rehire answer cleared.
-- Audited employee.personal_data_erased with the request and the counts, never a value.
-- +goose StatementBegin
CREATE FUNCTION app.erase_personal_data(p_tenant uuid, p_employee uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  e record;
  v_contact integer;
  v_aadhaar integer;
  v_docs integer;
  v_notes integer;
  v_tickets integer;
  v_interview integer;
  v_ids uuid[];
  v_result jsonb;
BEGIN
  SELECT x.id, x.user_id, x.status INTO e FROM public.employees x WHERE x.tenant_id = p_tenant AND x.id = p_employee FOR UPDATE;
  IF e.id IS NULL OR e.status <> 'exited' THEN
    RAISE EXCEPTION 'only a former employee''s data is erased' USING ERRCODE = '23514';
  END IF;
  v_contact := app.clear_employee_contact(p_tenant, p_employee);
  DELETE FROM public.employee_aadhaar WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_aadhaar = ROW_COUNT;
  -- A card left without its digits (00081 removes it with them) goes too, counted with them.
  SELECT coalesce(array_agg(d.id), '{}') INTO v_ids FROM public.employee_documents d
   WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = 'aadhaar_card';
  v_aadhaar := v_aadhaar + app.delete_employee_documents(p_tenant, v_ids);
  SELECT coalesce(array_agg(d.id), '{}') INTO v_ids FROM public.employee_documents d
   WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = ANY (app.personal_document_types());
  v_docs := app.delete_employee_documents(p_tenant, v_ids);
  v_notes := 0;
  IF e.user_id IS NOT NULL THEN
    DELETE FROM public.notifications WHERE tenant_id = p_tenant AND recipient_user_id = e.user_id;
    GET DIAGNOSTICS v_notes = ROW_COUNT;
  END IF;
  SELECT coalesce(array_agg(t.id), '{}') INTO v_ids FROM public.helpdesk_tickets t
   WHERE t.tenant_id = p_tenant AND (t.requester_employee_id = p_employee OR (e.user_id IS NOT NULL AND t.requester_user_id = e.user_id));
  v_tickets := app.delete_helpdesk_tickets(p_tenant, v_ids);
  UPDATE public.exit_interviews i SET notes = NULL, rehire = NULL
    FROM public.exit_cases c
   WHERE i.tenant_id = p_tenant AND c.tenant_id = i.tenant_id AND c.id = i.case_id AND c.employee_id = p_employee
     AND c.status <> 'withdrawn' AND (i.notes IS NOT NULL OR i.rehire IS NOT NULL);
  GET DIAGNOSTICS v_interview = ROW_COUNT;
  v_result := pg_catalog.jsonb_build_object('contact_details', v_contact, 'aadhaar', v_aadhaar, 'personal_documents', v_docs,
                                            'notifications', v_notes, 'helpdesk_tickets', v_tickets, 'exit_interview', v_interview);
  PERFORM app.write_audit(p_tenant, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
                          'employee.personal_data_erased', 'employee', p_employee,
                          v_result || pg_catalog.jsonb_build_object('requestId', p_request::text));
  RETURN v_result;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erase_personal_data(uuid, uuid, uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.erase_personal_data(uuid, uuid, uuid) IS 'Erases a former employee''s non-statutory personal data (IMP-185; F7): contact details, Aadhaar digits and card, personal documents and files, their notifications and help desk tickets, the exit interview''s notes. Payroll, tax, PF/ESI, settlement, work records and the audit log stay. Audited employee.personal_data_erased with counts only. Owner only; an approved erasure request runs it.';

-- The bound HR's preview: all-branch employees.erasure.manage; an employee of another company is ACB04.
-- +goose StatementBegin
CREATE FUNCTION app.erasure_preview(p_employee uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  e record;
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('employees.erasure.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT x.status, x.employee_code, concat_ws(' ', x.first_name, x.last_name) AS name, x.exit_date
    INTO e FROM public.employees x WHERE x.tenant_id = v_tenant AND x.id = p_employee;
  IF e.status IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN app.erasure_counts(v_tenant, p_employee)
         || pg_catalog.jsonb_build_object('status', e.status, 'employeeCode', e.employee_code, 'name', e.name, 'exitDate', e.exit_date);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erasure_preview(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.erasure_preview(uuid) TO acube_app;
COMMENT ON FUNCTION app.erasure_preview(uuid) IS 'What erasing an employee of the bound company would erase and keep, counts only, with the employee''s status (IMP-185). All-branch employees.erasure.manage (42501 otherwise); another company''s employee is ACB04.';

-- 8.
CREATE TABLE erasure_requests (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  employee_id   uuid NOT NULL,
  reason        text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000 AND reason !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by  uuid NOT NULL,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  preview       jsonb NOT NULL CHECK (jsonb_typeof(preview) = 'object'),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text CHECK (length(btrim(decision_note)) BETWEEN 3 AND 1000 AND decision_note !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'),
  result        jsonb CHECK (jsonb_typeof(result) = 'object'),
  version       integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK ((status = 'pending') = (decided_at IS NULL) AND (decided_at IS NULL) = (decided_by IS NULL)),
  CHECK (status NOT IN ('approved', 'rejected') OR decided_by <> requested_by),
  CHECK (status <> 'cancelled' OR decided_by = requested_by),
  CHECK ((status = 'approved') = (result IS NOT NULL)),
  CHECK (status <> 'rejected' OR decision_note IS NOT NULL)
);
COMMENT ON TABLE erasure_requests IS 'Requests to erase a former employee''s non-statutory personal data (IMP-185; F7, BR-DATA-001): maker-checker. All-branch employees.erasure.manage asks with a reason; another holder approves, which erases in the same statement, or rejects with a note; the asker may cancel. Counts only, never an erased value. Never deleted.';
COMMENT ON COLUMN erasure_requests.preview IS 'What the erasure would erase and keep when asked (app.erasure_counts): counts only.';
COMMENT ON COLUMN erasure_requests.result IS 'What the approved erasure erased: counts only.';
COMMENT ON COLUMN erasure_requests.version IS 'The row version for If-Match; counts every change.';
CREATE UNIQUE INDEX erasure_requests_one_pending ON erasure_requests (tenant_id, employee_id) WHERE status = 'pending';
CREATE INDEX erasure_requests_by_employee ON erasure_requests (tenant_id, employee_id);
SELECT app.apply_tenant_policy('erasure_requests');
CREATE TRIGGER erasure_requests_no_delete BEFORE DELETE ON erasure_requests FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER erasure_requests_no_truncate BEFORE TRUNCATE ON erasure_requests FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Who asks and decides, the stamps and the erasure itself are the database's.
-- +goose StatementBegin
CREATE FUNCTION app.erasure_request_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  e record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_user IS NOT NULL AND NOT app.bound_user_all_scope('employees.erasure.manage') THEN
      RAISE EXCEPTION 'only employees.erasure.manage for all branches asks for an erasure' USING ERRCODE = '42501';
    END IF;
    SELECT x.status, x.user_id INTO e FROM public.employees x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.employee_id;
    IF e.status IS DISTINCT FROM 'exited' THEN
      RAISE EXCEPTION 'only a former employee''s data is erased' USING ERRCODE = '23514';
    END IF;
    IF v_user IS NOT NULL THEN
      IF e.user_id = v_user THEN
        RAISE EXCEPTION 'nobody asks to erase their own record' USING ERRCODE = '42501';
      END IF;
      NEW.requested_by := v_user;
    END IF;
    NEW.reason := btrim(NEW.reason);
    NEW.status := 'pending';
    NEW.requested_at := now();
    NEW.preview := app.erasure_counts(NEW.tenant_id, NEW.employee_id);
    NEW.decided_by := NULL;
    NEW.decided_at := NULL;
    NEW.decision_note := NULL;
    NEW.result := NULL;
    NEW.version := 1;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.employee_id <> OLD.employee_id THEN
    RAISE EXCEPTION 'an erasure request keeps its identity' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'a decided erasure request never changes' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'pending' THEN
    RAISE EXCEPTION 'approve, reject or cancel the request' USING ERRCODE = '23514';
  END IF;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'a person decides an erasure request' USING ERRCODE = '42501';
  END IF;
  NEW.reason := OLD.reason;
  NEW.requested_by := OLD.requested_by;
  NEW.requested_at := OLD.requested_at;
  NEW.preview := OLD.preview;
  IF NEW.status = 'cancelled' THEN
    IF v_user <> OLD.requested_by THEN
      RAISE EXCEPTION 'only the person who asked cancels the request' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT app.bound_user_all_scope('employees.erasure.manage') THEN
      RAISE EXCEPTION 'only employees.erasure.manage for all branches decides an erasure' USING ERRCODE = '42501';
    END IF;
    IF v_user = OLD.requested_by THEN
      RAISE EXCEPTION 'another person approves or rejects the request' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.employees x WHERE x.tenant_id = OLD.tenant_id AND x.id = OLD.employee_id AND x.user_id = v_user) THEN
      RAISE EXCEPTION 'nobody decides the erasure of their own record' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.decision_note := nullif(btrim(NEW.decision_note), '');
  NEW.decided_by := v_user;
  NEW.decided_at := now();
  NEW.version := OLD.version + 1;
  IF NEW.status = 'approved' THEN
    NEW.result := app.erase_personal_data(NEW.tenant_id, NEW.employee_id, NEW.id);
  ELSE
    NEW.result := NULL;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erasure_request_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER erasure_requests_guard BEFORE INSERT OR UPDATE ON erasure_requests FOR EACH ROW EXECUTE FUNCTION app.erasure_request_guard();

REVOKE ALL ON erasure_requests FROM acube_app, acube_platform;
GRANT SELECT ON erasure_requests TO acube_app;
GRANT INSERT (tenant_id, employee_id, reason), UPDATE (status, decision_note) ON erasure_requests TO acube_app;
CREATE POLICY erasure_requests_select ON erasure_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('employees.erasure.manage'));
CREATE POLICY erasure_requests_insert ON erasure_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('employees.erasure.manage'));
CREATE POLICY erasure_requests_update ON erasure_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('employees.erasure.manage')) WITH CHECK (app.bound_user_all_scope('employees.erasure.manage'));

-- What the erasure screen lists, for all-branch employees.erasure.manage only (42501 otherwise): the
-- company's former employees, and its requests with the names of the people involved. Definer, so a
-- holder without the directory still sees whom a request is about; names and codes only.
-- +goose StatementBegin
CREATE FUNCTION app.erasure_former_employees() RETURNS TABLE (id uuid, employee_code text, name text, exit_date date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('employees.erasure.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT e.id, e.employee_code, concat_ws(' ', e.first_name, e.last_name), e.exit_date
      FROM public.employees e
     WHERE e.tenant_id = app.current_tenant_id() AND e.status = 'exited'
     ORDER BY e.exit_date DESC NULLS LAST, e.employee_code
     LIMIT 1000;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erasure_former_employees() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.erasure_former_employees() TO acube_app;
COMMENT ON FUNCTION app.erasure_former_employees() IS 'The bound company''s former employees (exited), latest first, at most 1000: id, code, name and exit date, for all-branch employees.erasure.manage (IMP-185).';

-- +goose StatementBegin
CREATE FUNCTION app.erasure_requests_view() RETURNS TABLE (id uuid, employee_id uuid, employee_code text, employee_name text, exit_date date,
  reason text, status text, requested_by uuid, requested_by_name text, requested_at timestamptz, decided_by_name text, decided_at timestamptz,
  decision_note text, preview jsonb, result jsonb, version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('employees.erasure.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT r.id, r.employee_id, e.employee_code, concat_ws(' ', e.first_name, e.last_name), e.exit_date, r.reason, r.status,
           r.requested_by, ru.display_name, r.requested_at, du.display_name, r.decided_at, r.decision_note, r.preview, r.result, r.version
      FROM public.erasure_requests r
      JOIN public.employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
      JOIN public.users ru ON ru.tenant_id = r.tenant_id AND ru.id = r.requested_by
      LEFT JOIN public.users du ON du.tenant_id = r.tenant_id AND du.id = r.decided_by
     WHERE r.tenant_id = app.current_tenant_id()
     ORDER BY (r.status = 'pending') DESC, r.requested_at DESC
     LIMIT 500;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erasure_requests_view() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.erasure_requests_view() TO acube_app;
COMMENT ON FUNCTION app.erasure_requests_view() IS 'The bound company''s erasure requests, pending first then newest, at most 500, with the names of the former employee, the asker and the decider (IMP-185). All-branch employees.erasure.manage only.';

-- 9.
CREATE TABLE retention_runs (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  run_on       date NOT NULL,
  first_ran_at timestamptz NOT NULL,
  last_ran_at  timestamptz NOT NULL,
  passes       integer NOT NULL DEFAULT 1 CHECK (passes >= 1),
  counts       jsonb NOT NULL CHECK (jsonb_typeof(counts) = 'object'),
  complete     boolean NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, run_on),
  CHECK (last_ran_at >= first_ran_at)
);
COMMENT ON TABLE retention_runs IS 'One row per company per day the retention job ran (IMP-185): how many rows each category and the Aadhaar rule removed, counts only; complete once nothing was left by the batch limit. Read by the company''s settings viewers; written by the job only. Never deleted.';
SELECT app.apply_tenant_policy('retention_runs');
CREATE TRIGGER retention_runs_no_delete BEFORE DELETE ON retention_runs FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER retention_runs_no_truncate BEFORE TRUNCATE ON retention_runs FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON retention_runs FROM acube_app, acube_platform;
GRANT SELECT ON retention_runs TO acube_app;
CREATE POLICY retention_runs_select ON retention_runs AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('organization.settings.view') OR app.bound_user_all_scope('organization.settings.manage'));

-- The months a category is kept for on a company day: the current setting and the version in force 7
-- days before (the safety delay), the longer of the two; null (keep) when either is off.
-- +goose StatementBegin
CREATE FUNCTION app.retention_months_in_force(p_tenant uuid, p_key text, p_day date) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN x.cur IS NULL OR x.old IS NULL THEN NULL ELSE greatest(x.cur, x.old) END
    FROM (SELECT (pg_catalog.to_jsonb(s) ->> (p_key || '_months'))::integer AS cur,
                 (SELECT (v.value ->> (p_key || '_months'))::integer FROM public.policy_setting_versions v
                   WHERE v.tenant_id = s.tenant_id AND v.area = 'retention' AND (v.effective_from IS NULL OR v.effective_from <= p_day - 7)
                   ORDER BY v.version DESC LIMIT 1) AS old
            FROM public.retention_settings s WHERE s.tenant_id = p_tenant) x
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_months_in_force(uuid, text, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.retention_months_in_force(uuid, text, date) IS 'The months a retention category is kept on a company day (IMP-185): null (keep) unless both the current setting and the version in force 7 days earlier turn it on; then the longer period. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.retention_due_companies(p_now timestamptz) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT tn.id FROM public.tenants tn
   WHERE tn.status = 'active'
     AND NOT EXISTS (SELECT 1 FROM public.retention_runs r
                      WHERE r.tenant_id = tn.id AND r.run_on = (p_now AT TIME ZONE tn.timezone)::date AND r.complete)
   ORDER BY tn.id
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_due_companies(timestamptz) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.retention_due_companies(timestamptz) TO acube_worker;
COMMENT ON FUNCTION app.retention_due_companies(timestamptz) IS 'The active companies whose retention run for their day is not complete (IMP-185). acube_worker only.';

-- One company's run: the Aadhaar rule (00081), then each category in force, at most p_limit rows each;
-- recorded in retention_runs (a second pass the same day adds to the counts) and audited retention.purged
-- with the counts. Returns the counts, or null when there is nothing to do.
-- +goose StatementBegin
CREATE FUNCTION app.retention_run_company(p_tenant uuid, p_now timestamptz, p_limit integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_day date;
  v_key text;
  v_months integer;
  v_n integer;
  v_more boolean := false;
  v_counts jsonb;
  v_run uuid;
BEGIN
  IF p_now IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100000 THEN
    RAISE EXCEPTION 'give the time of the run and a limit of 1 to 100000' USING ERRCODE = '22023';
  END IF;
  SELECT (p_now AT TIME ZONE tn.timezone)::date INTO v_day FROM public.tenants tn WHERE tn.id = p_tenant AND tn.status = 'active';
  IF v_day IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('retention_run:' || p_tenant::text, 0));
  IF EXISTS (SELECT 1 FROM public.retention_runs r WHERE r.tenant_id = p_tenant AND r.run_on = v_day AND r.complete) THEN
    RETURN NULL;
  END IF;
  v_counts := pg_catalog.jsonb_build_object('aadhaar', app.purge_aadhaar_after_exit(p_tenant));
  FOREACH v_key IN ARRAY ARRAY['attendance', 'leave', 'timesheets', 'helpdesk', 'notifications', 'documents', 'former_employee_details'] LOOP
    v_months := app.retention_months_in_force(p_tenant, v_key, v_day);
    IF v_months IS NOT NULL THEN
      v_n := app.retention_purge(p_tenant, v_key, (v_day - make_interval(months => v_months))::date, p_limit);
      v_counts := v_counts || pg_catalog.jsonb_build_object(v_key, v_n);
      v_more := v_more OR v_n >= p_limit;
    END IF;
  END LOOP;
  INSERT INTO public.retention_runs AS r (tenant_id, run_on, first_ran_at, last_ran_at, passes, counts, complete)
  VALUES (p_tenant, v_day, p_now, p_now, 1, v_counts, NOT v_more)
  ON CONFLICT (tenant_id, run_on) DO UPDATE
     SET last_ran_at = greatest(r.last_ran_at, EXCLUDED.last_ran_at), passes = r.passes + 1, complete = EXCLUDED.complete,
         counts = (SELECT pg_catalog.jsonb_object_agg(k, coalesce((r.counts ->> k)::integer, 0) + coalesce((EXCLUDED.counts ->> k)::integer, 0))
                     FROM (SELECT pg_catalog.jsonb_object_keys(r.counts) UNION SELECT pg_catalog.jsonb_object_keys(EXCLUDED.counts)) ks(k))
  RETURNING r.id INTO v_run;
  PERFORM app.write_audit(p_tenant, 'system', NULL, 'retention.purged', 'retention_run', v_run, v_counts);
  RETURN v_counts;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_run_company(uuid, timestamptz, integer) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.retention_run_company(uuid, timestamptz, integer) TO acube_worker;
COMMENT ON FUNCTION app.retention_run_company(uuid, timestamptz, integer) IS 'The retention job for one company (IMP-185): the Aadhaar rule at exit + 1 year (always), then each category in force for 7 days, at most p_limit rows each; recorded in retention_runs and audited retention.purged with counts. Once complete for the company''s day it does nothing. acube_worker only.';

-- 10. The sweeper's queue.
ALTER TABLE file_object_purges
  ADD COLUMN attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 1000),
  ADD COLUMN last_attempt_at timestamptz;
COMMENT ON TABLE file_object_purges IS 'Stored objects whose file rows were deleted (an Aadhaar card at consent withdrawal or exit + 1 year, IMP-170; documents removed by the retention job or an erasure, IMP-185), queued for the worker''s storage sweeper, which removes each object and then its row. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.file_object_purges_due(p_limit integer) RETURNS TABLE (tenant_id uuid, object_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT q.tenant_id, q.object_key FROM public.file_object_purges q
   WHERE q.attempts < 10 AND (q.last_attempt_at IS NULL OR q.last_attempt_at < now() - interval '1 hour')
   ORDER BY q.queued_at, q.object_key
   LIMIT greatest(least(coalesce(p_limit, 0), 1000), 0)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.file_object_purges_due(integer) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.file_object_purges_due(integer) TO acube_worker;
COMMENT ON FUNCTION app.file_object_purges_due(integer) IS 'Queued stored objects the sweeper removes next (IMP-185): fewer than 10 attempts, none in the last hour, oldest first, at most 1000. acube_worker only.';

-- +goose StatementBegin
CREATE FUNCTION app.file_object_purge_done(p_tenant uuid, p_key text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  DELETE FROM public.file_object_purges WHERE tenant_id = p_tenant AND object_key = p_key;
  RETURN FOUND;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.file_object_purge_done(uuid, text) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.file_object_purge_done(uuid, text) TO acube_worker;
COMMENT ON FUNCTION app.file_object_purge_done(uuid, text) IS 'Removes a queued object''s row once the sweeper deleted the object from storage (IMP-185). acube_worker only.';

-- +goose StatementBegin
CREATE FUNCTION app.file_object_purge_failed(p_tenant uuid, p_key text) RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  UPDATE public.file_object_purges SET attempts = attempts + 1, last_attempt_at = now()
   WHERE tenant_id = p_tenant AND object_key = p_key
  RETURNING attempts
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.file_object_purge_failed(uuid, text) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.file_object_purge_failed(uuid, text) TO acube_worker;
COMMENT ON FUNCTION app.file_object_purge_failed(uuid, text) IS 'Counts a failed attempt to remove a queued object (IMP-185); after 10 the object waits for an operator. acube_worker only.';

-- +goose StatementBegin
CREATE FUNCTION app.file_object_purges_waiting() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_build_object('waiting', count(*), 'stuck', count(*) FILTER (WHERE q.attempts >= 10))
    FROM public.file_object_purges q
   WHERE q.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.file_object_purges_waiting() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.file_object_purges_waiting() TO acube_app;
COMMENT ON FUNCTION app.file_object_purges_waiting() IS 'How many of the bound company''s deleted files still wait for their stored object to be removed, and how many failed 10 times (IMP-185): counts only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.1/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00089 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.file_object_purges_waiting();
DROP FUNCTION app.file_object_purge_failed(uuid, text);
DROP FUNCTION app.file_object_purge_done(uuid, text);
DROP FUNCTION app.file_object_purges_due(integer);
ALTER TABLE file_object_purges DROP COLUMN last_attempt_at, DROP COLUMN attempts;
COMMENT ON TABLE file_object_purges IS 'Stored objects whose file rows were deleted (an Aadhaar card at consent withdrawal or exit + 1 year; IMP-170), queued for the storage sweeper of the retention job (IMP-185). Owner only.';
DROP FUNCTION app.retention_run_company(uuid, timestamptz, integer);
DROP FUNCTION app.retention_due_companies(timestamptz);
DROP FUNCTION app.retention_months_in_force(uuid, text, date);
DROP TABLE retention_runs;
DROP FUNCTION app.erasure_requests_view();
DROP FUNCTION app.erasure_former_employees();
DROP TABLE erasure_requests;
DROP FUNCTION app.erasure_request_guard();
DROP FUNCTION app.erasure_preview(uuid);
DROP FUNCTION app.erase_personal_data(uuid, uuid, uuid);
DROP FUNCTION app.erasure_counts(uuid, uuid);
DROP FUNCTION app.retention_purge(uuid, text, date, integer);
DROP FUNCTION app.delete_helpdesk_tickets(uuid, uuid[]);
DROP FUNCTION app.clear_employee_contact(uuid, uuid);
DROP FUNCTION app.delete_employee_documents(uuid, uuid[]);
DROP FUNCTION app.personal_document_types();
DROP TRIGGER onboardings_guard ON onboardings;
CREATE TRIGGER onboardings_guard BEFORE INSERT OR UPDATE ON onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_guard();
DROP TRIGGER onboardings_verify ON onboardings;
CREATE TRIGGER onboardings_verify BEFORE INSERT OR UPDATE ON onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_check();
DROP FUNCTION app.erased_email();
DROP FUNCTION app.retention_purging();
-- The timesheet entry guard as 00026 made it.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_timesheet_entry() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  w record;
  day_total numeric;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT x.status INTO w FROM public.timesheet_weeks x WHERE x.tenant_id = OLD.tenant_id AND x.id = OLD.week_id;
    IF w.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'timesheet week % is %; its entries cannot change', OLD.week_id, w.status USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    IF NEW.week_id <> OLD.week_id OR NEW.employee_id <> OLD.employee_id THEN
      RAISE EXCEPTION 'a timesheet entry stays in its week' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT x.employee_id, x.week_start, x.status INTO w FROM public.timesheet_weeks x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.week_id;
  IF w.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'timesheet week % is %; its entries cannot change', NEW.week_id, w.status USING ERRCODE = '23514';
  END IF;
  IF w.employee_id <> NEW.employee_id OR NEW.work_date NOT BETWEEN w.week_start AND w.week_start + 6 THEN
    RAISE EXCEPTION 'timesheet entry is outside its week' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_assignments a
                   JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.status <> 'closed'
                  WHERE a.tenant_id = NEW.tenant_id AND a.employee_id = NEW.employee_id AND a.project_id = NEW.project_id
                    AND a.start_date <= NEW.work_date AND (a.end_date IS NULL OR a.end_date >= NEW.work_date)) THEN
    RAISE EXCEPTION 'not assigned to project % on %', NEW.project_id, NEW.work_date USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(e.actual_hours), 0) INTO day_total FROM public.timesheet_entries e
   WHERE e.tenant_id = NEW.tenant_id AND e.employee_id = NEW.employee_id AND e.work_date = NEW.work_date AND e.id <> NEW.id;
  IF day_total + NEW.actual_hours > 12 THEN
    RAISE EXCEPTION 'more than 12 hours on %', NEW.work_date USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
DROP TRIGGER leave_refusals_no_delete ON leave_refusals;
DROP TRIGGER leave_refusals_no_update ON leave_refusals;
CREATE TRIGGER leave_refusals_append_only BEFORE UPDATE OR DELETE ON leave_refusals FOR EACH ROW EXECUTE FUNCTION app.reject_change();
DROP TRIGGER helpdesk_ticket_events_no_delete ON helpdesk_ticket_events;
CREATE TRIGGER helpdesk_ticket_events_no_delete BEFORE DELETE ON helpdesk_ticket_events FOR EACH ROW EXECUTE FUNCTION app.reject_change();
DROP TRIGGER helpdesk_messages_no_delete ON helpdesk_messages;
CREATE TRIGGER helpdesk_messages_no_delete BEFORE DELETE ON helpdesk_messages FOR EACH ROW EXECUTE FUNCTION app.reject_change();
DROP TRIGGER helpdesk_tickets_no_delete ON helpdesk_tickets;
CREATE TRIGGER helpdesk_tickets_no_delete BEFORE DELETE ON helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.reject_change();
-- 00081's Aadhaar card delete guard.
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
DROP FUNCTION app.reject_delete_unless_purging();
DROP TRIGGER a_policy_setting_lock ON retention_settings;
DROP TRIGGER zz_policy_setting_version ON retention_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'retention';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'retention';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'retention';
DROP TRIGGER tenants_retention_settings ON tenants;
DROP FUNCTION app.add_retention_settings();
DROP TABLE retention_settings;
DROP TABLE app.retention_categories;
DELETE FROM public.role_permissions WHERE permission_code = 'employees.erasure.manage';
DELETE FROM app.default_role_permissions WHERE permission_code = 'employees.erasure.manage';
DELETE FROM app.permission_codes WHERE code = 'employees.erasure.manage';
DELETE FROM app.database_audit_actions WHERE action IN ('employee.personal_data_erased', 'retention.purged');
DELETE FROM app.application_audit_actions WHERE action IN ('retention.settings_updated', 'employee.erasure_requested',
  'employee.erasure_approved', 'employee.erasure_rejected', 'employee.erasure_cancelled');
