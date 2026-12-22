-- +goose Up
-- Z-38a (owner decision D-29 (1), (2), (6); KL-151): policy acknowledgement due dates.
-- 1. policy_settings (area policies, versioned, lockable): acknowledgement_days (14: a version is due
--    that many days after publishing unless HR chooses a date), reminder_first_days (7) and
--    reminder_last_days (1): the automatic reminders before the due date; 0 turns one off.
--    Provisional operational defaults from D-29.
-- 2. policy_document_versions.due_on: set by the database when HR gives none; from today to a year
--    ahead; none for a document asking for no acknowledgement.
-- 3. An org admin's lock on the policies area also stops publishing a version (D-29 (6)).
-- 4. app.policy_audience(company, version): who is asked to acknowledge a version (here everyone in
--    post with an active account, as before; Z-38b adds chosen audiences). The HR status uses it.
-- 5. policy_reminder_runs and app.policy_reminder_run(day), the worker's: the people still waiting
--    are reminded on the first and last reminder days (policy.due_soon), and on the due date their
--    managers (policy.overdue_team) and HR with all-branch policies.manage (policy.overdue) are told;
--    each once per version. A reminder day on or before the publishing day is skipped. Email under
--    the company's switch and each person's choices (D-29 (5), as Z-45 made the other policy notices).
-- 6. app.team_policy_status(): a manager's direct reports still waiting on a policy, with its due date.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE policy_settings
  ADD COLUMN acknowledgement_days smallint NOT NULL DEFAULT 14 CONSTRAINT policy_settings_acknowledgement_days_check CHECK (acknowledgement_days BETWEEN 1 AND 180),
  ADD COLUMN reminder_first_days smallint NOT NULL DEFAULT 7 CONSTRAINT policy_settings_reminder_first_days_check CHECK (reminder_first_days BETWEEN 0 AND 90),
  ADD COLUMN reminder_last_days smallint NOT NULL DEFAULT 1 CONSTRAINT policy_settings_reminder_last_days_check CHECK (reminder_last_days BETWEEN 0 AND 90),
  ADD CONSTRAINT policy_settings_reminder_order CHECK (reminder_first_days = 0 OR reminder_last_days = 0 OR reminder_first_days > reminder_last_days);
COMMENT ON COLUMN policy_settings.acknowledgement_days IS 'Z-38a (D-29 (1)): a version is due this many days after publishing unless HR chooses a date.';
COMMENT ON COLUMN policy_settings.reminder_first_days IS 'Z-38a (D-29 (2)): the first automatic reminder, this many days before the due date; 0 is off.';
COMMENT ON COLUMN policy_settings.reminder_last_days IS 'Z-38a (D-29 (2)): the last automatic reminder, this many days before the due date; 0 is off.';
GRANT UPDATE (acknowledgement_days, reminder_first_days, reminder_last_days) ON policy_settings TO acube_app;

-- 2.
ALTER TABLE policy_document_versions ADD COLUMN due_on date;
COMMENT ON COLUMN policy_document_versions.due_on IS 'Z-38a (D-29 (1)): when the acknowledgement of this version is due; none when the document asks for none.';
GRANT INSERT (due_on) ON policy_document_versions TO acube_app;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_version_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_required boolean;
  v_today date := app.company_today(NEW.tenant_id);
BEGIN
  -- One publisher at a time per document, so the numbers follow each other.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('policy-version:' || NEW.document_id::text, 0));
  NEW.version_number := coalesce((SELECT max(v.version_number) FROM public.policy_document_versions v
                                   WHERE v.tenant_id = NEW.tenant_id AND v.document_id = NEW.document_id), 0) + 1;
  NEW.published_at := now();
  -- Z-38a (D-29 (1)): a version asking for acknowledgement is due on a day from today to a year
  -- ahead, by default the policies settings' days after publishing; one asking for none has no date.
  SELECT d.acknowledgement_required INTO v_required FROM public.policy_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id;
  IF NOT coalesce(v_required, false) THEN
    IF NEW.due_on IS NOT NULL THEN
      RAISE EXCEPTION 'a document asking for no acknowledgement has no due date' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.due_on IS NULL THEN
    NEW.due_on := v_today + (SELECT s.acknowledgement_days FROM public.policy_settings s WHERE s.tenant_id = NEW.tenant_id);
  ELSIF NEW.due_on < v_today OR NEW.due_on > v_today + 365 THEN
    RAISE EXCEPTION 'a due date is from today to a year ahead' USING ERRCODE = '23514';
  END IF;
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

-- 3.
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT ON policy_document_versions
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('policies');

-- 4.
-- +goose StatementBegin
CREATE FUNCTION app.policy_audience(p_tenant uuid, p_version uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id FROM public.employees e
    JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
   WHERE e.tenant_id = p_tenant AND e.status NOT IN ('onboarding', 'exited')
     AND EXISTS (SELECT 1 FROM public.policy_document_versions v WHERE v.tenant_id = p_tenant AND v.id = p_version)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_audience(uuid, uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.policy_audience(uuid, uuid) IS 'Z-38a: the employees asked to acknowledge a policy version (in post, with an active account). Internal.';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_acknowledgement_status(p_document uuid)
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
   WHERE e.tenant_id = v_tenant AND e.id IN (SELECT app.policy_audience(v_tenant, v_current))
     AND EXISTS (SELECT 1 FROM public.policy_documents d WHERE d.tenant_id = v_tenant AND d.id = p_document)
   ORDER BY 5 NULLS FIRST, 3, 2;
END
$$;
-- +goose StatementEnd

-- 5.
CREATE TABLE policy_reminder_runs (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  version_id  uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('first', 'last', 'overdue')),
  run_on      date NOT NULL,
  recipients  integer NOT NULL CHECK (recipients >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, version_id, kind),
  FOREIGN KEY (tenant_id, version_id) REFERENCES policy_document_versions (tenant_id, id)
);
COMMENT ON TABLE policy_reminder_runs IS 'Z-38a (D-29 (2)): the automatic reminders and overdue notices sent for a policy version, each once. Written by the worker only.';
SELECT app.apply_tenant_policy('policy_reminder_runs');
CREATE TRIGGER policy_reminder_runs_append_only BEFORE UPDATE OR DELETE ON policy_reminder_runs FOR EACH ROW EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON policy_reminder_runs FROM acube_app, acube_platform;
GRANT SELECT ON policy_reminder_runs TO acube_app;
CREATE POLICY policy_reminder_runs_select ON policy_reminder_runs AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('policies.manage'));

-- +goose StatementBegin
CREATE FUNCTION app.policy_reminder_run(p_today date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r record; v_kind text; v_waiting uuid[]; v_users uuid[]; v_sent integer := 0; v_date jsonb;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    -- Each document's newest version, when it asks for acknowledgement and is due.
    SELECT v.tenant_id, v.id, v.due_on, (v.published_at AT TIME ZONE t.timezone)::date AS published_on,
           s.reminder_first_days, s.reminder_last_days
      FROM public.policy_documents d
      JOIN public.tenants t ON t.id = d.tenant_id AND t.status = 'active'
      JOIN public.policy_settings s ON s.tenant_id = d.tenant_id
      JOIN LATERAL (SELECT x.* FROM public.policy_document_versions x WHERE x.tenant_id = d.tenant_id AND x.document_id = d.id
                     ORDER BY x.version_number DESC LIMIT 1) v ON true
     WHERE d.acknowledgement_required AND NOT d.archived AND v.due_on IS NOT NULL
     ORDER BY v.tenant_id, v.due_on, v.id
  LOOP
    v_kind := CASE
      WHEN p_today >= r.due_on THEN 'overdue'
      WHEN r.reminder_last_days > 0 AND p_today >= r.due_on - r.reminder_last_days AND r.due_on - r.reminder_last_days > r.published_on THEN 'last'
      WHEN r.reminder_first_days > 0 AND p_today >= r.due_on - r.reminder_first_days AND r.due_on - r.reminder_first_days > r.published_on
           AND (r.reminder_last_days = 0 OR p_today < r.due_on - r.reminder_last_days) THEN 'first'
    END;
    CONTINUE WHEN v_kind IS NULL;
    -- Once per version and kind; a later kind makes an earlier one moot.
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.policy_reminder_runs x WHERE x.tenant_id = r.tenant_id AND x.version_id = r.id
                            AND (x.kind = v_kind OR (v_kind = 'first' AND x.kind IN ('last', 'overdue')) OR (v_kind = 'last' AND x.kind = 'overdue')));
    v_waiting := ARRAY(SELECT a.id FROM app.policy_audience(r.tenant_id, r.id) a(id)
                        WHERE NOT EXISTS (SELECT 1 FROM public.policy_acknowledgements k
                                           WHERE k.tenant_id = r.tenant_id AND k.version_id = r.id AND k.employee_id = a.id));
    v_date := jsonb_build_object('date', to_char(r.due_on, 'FMDD Mon YYYY'));
    IF v_kind = 'overdue' THEN
      IF cardinality(v_waiting) > 0 THEN
        v_users := ARRAY(
          SELECT DISTINCT m.user_id FROM public.employee_positions p
            JOIN public.employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id AND m.user_id IS NOT NULL
           WHERE p.tenant_id = r.tenant_id AND p.employee_id = ANY (v_waiting)
             AND p.effective_from <= p_today AND (p.effective_to IS NULL OR p.effective_to > p_today));
        PERFORM app.notify_in(r.tenant_id, 'policy.overdue_team', v_users, NULL, v_date, true);
        v_users := ARRAY(
          SELECT DISTINCT ur.user_id FROM public.user_roles ur
            JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
             AND rp.grant_kind = 'use' AND rp.permission_code = 'policies.manage'
           WHERE ur.tenant_id = r.tenant_id AND ur.all_branches);
        PERFORM app.notify_in(r.tenant_id, 'policy.overdue', v_users, NULL, v_date, true);
      END IF;
    ELSIF cardinality(v_waiting) > 0 THEN
      PERFORM app.notify_in(r.tenant_id, 'policy.due_soon', NULL, v_waiting, v_date, true);
    END IF;
    INSERT INTO public.policy_reminder_runs (tenant_id, version_id, kind, run_on, recipients)
    VALUES (r.tenant_id, r.id, v_kind, p_today, cardinality(v_waiting));
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.policy_reminder_run(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.policy_reminder_run(date) TO acube_worker;

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'policy.due_soon', 'announcements', 'Please acknowledge a policy by {date}', '/policies', true, false, 'Policies', 'Policy due soon',
       'To employees who have not acknowledged a policy, on the reminder days before its due date', 'A policy is waiting for your acknowledgement',
       'Hi {first_name}, a company policy at {company} is waiting for your acknowledgement.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'policy.overdue_team', 'announcements', 'Someone in your team has not acknowledged a policy due {date}', '/policies', true, false, 'Policies', 'Team policy overdue',
       'To the managers of people who have not acknowledged a policy by its due date', 'A policy acknowledgement is overdue in your team',
       'Hi {first_name}, someone in your team at {company} has not acknowledged a company policy by its due date. The Policies page lists who.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'policy.overdue', 'announcements', 'Some people have not acknowledged a policy due {date}', '/hr/policies', true, false, 'Policies', 'Policy overdue',
       'To HR when people have not acknowledged a policy by its due date', 'Policy acknowledgements are overdue',
       'Hi {first_name}, some people at {company} have not acknowledged a company policy by its due date. The Policies page lists who.'
  FROM app.notification_types;

-- 6.
-- +goose StatementBegin
CREATE FUNCTION app.team_policy_status()
RETURNS TABLE(employee_id uuid, employee_code text, full_name text, document_id uuid, title text, version_number integer, due_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id, e.employee_code,
         pg_catalog.concat_ws(' ', coalesce(nullif(pg_catalog.btrim(e.preferred_name), ''), e.first_name), e.last_name),
         d.id, d.title, v.version_number, v.due_on
    FROM public.policy_documents d
    JOIN LATERAL (SELECT x.* FROM public.policy_document_versions x WHERE x.tenant_id = d.tenant_id AND x.document_id = d.id
                   ORDER BY x.version_number DESC LIMIT 1) v ON true
    JOIN public.employees e ON e.tenant_id = d.tenant_id AND e.id IN (SELECT app.policy_audience(d.tenant_id, v.id))
   WHERE d.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND d.acknowledgement_required AND NOT d.archived
     AND app.bound_user_manages_employee(e.id)
     AND NOT EXISTS (SELECT 1 FROM public.policy_acknowledgements k WHERE k.tenant_id = d.tenant_id AND k.version_id = v.id AND k.employee_id = e.id)
   ORDER BY v.due_on NULLS LAST, 3, d.title
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.team_policy_status() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.team_policy_status() TO acube_app;
COMMENT ON FUNCTION app.team_policy_status() IS 'Z-38a (D-29 (2)): the caller''s direct reports who have not acknowledged a policy''s newest version, with its due date. Names only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00197 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.team_policy_status();
DELETE FROM notification_deliveries d USING notifications n WHERE d.notification_id = n.id AND n.notification_type IN ('policy.due_soon', 'policy.overdue_team', 'policy.overdue');
DELETE FROM notifications WHERE notification_type IN ('policy.due_soon', 'policy.overdue_team', 'policy.overdue');
DELETE FROM notification_templates WHERE notification_type IN ('policy.due_soon', 'policy.overdue_team', 'policy.overdue');
DELETE FROM app.notification_types WHERE notification_type IN ('policy.due_soon', 'policy.overdue_team', 'policy.overdue');
DROP FUNCTION app.policy_reminder_run(date);
DROP TABLE policy_reminder_runs;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_acknowledgement_status(p_document uuid)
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
DROP FUNCTION app.policy_audience(uuid, uuid);
DROP TRIGGER a_policy_setting_lock ON policy_document_versions;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_version_guard() RETURNS trigger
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
ALTER TABLE policy_document_versions DISABLE TRIGGER policy_document_versions_append_only;
ALTER TABLE policy_document_versions DROP COLUMN due_on;
ALTER TABLE policy_document_versions ENABLE TRIGGER policy_document_versions_append_only;
ALTER TABLE policy_settings DROP CONSTRAINT policy_settings_reminder_order,
  DROP COLUMN acknowledgement_days, DROP COLUMN reminder_first_days, DROP COLUMN reminder_last_days;
