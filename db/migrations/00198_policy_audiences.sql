-- +goose Up
-- Z-38b (owner decision D-29 (3), (4); KL-151): policy audiences and effective dates.
-- 1. policy_document_versions.audience and audience_ids: everyone, or chosen branches, departments
--    or roles of the company, fixed at publication (versions are append-only). Who belongs is read
--    at the time: a person's current branch and department, or a role they hold now.
-- 2. app.policy_audience reads them; so do HR's status, the reminders, the team list, and the
--    acknowledgement guard (only someone asked acknowledges). app.bound_user_in_policy_audience(version)
--    tells the API whether the caller is asked (an employee sees a document only then).
-- 3. app.policy_audience_names(version) and app.policy_audience_options() (all-branch
--    policies.manage): the names HR reads and chooses from, as employees may not read roles.
-- 4. app.policy_version_in_force(document, day): the newest version whose effective date has come,
--    else the first; a version published ahead takes effect on its date and is asked for at once.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE policy_document_versions
  ADD COLUMN audience text NOT NULL DEFAULT 'everyone' CONSTRAINT policy_document_versions_audience_check CHECK (audience IN ('everyone', 'branches', 'departments', 'roles')),
  ADD COLUMN audience_ids uuid[] NOT NULL DEFAULT '{}' CONSTRAINT policy_document_versions_audience_ids_check CHECK (cardinality(audience_ids) <= 100),
  ADD CONSTRAINT policy_document_versions_audience_named CHECK ((audience = 'everyone') = (cardinality(audience_ids) = 0));
COMMENT ON COLUMN policy_document_versions.audience IS 'Z-38b (D-29 (3)): who is asked: everyone, or the chosen branches, departments or roles (audience_ids), fixed at publication.';
GRANT INSERT (audience, audience_ids) ON policy_document_versions TO acube_app;
-- +goose StatementBegin
CREATE FUNCTION app.policy_version_audience_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_known integer;
BEGIN
  IF NEW.audience = 'everyone' THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO v_known FROM (SELECT DISTINCT x FROM unnest(NEW.audience_ids) x) ids
   WHERE CASE NEW.audience
     WHEN 'branches' THEN EXISTS (SELECT 1 FROM public.branches b WHERE b.tenant_id = NEW.tenant_id AND b.id = ids.x)
     WHEN 'departments' THEN EXISTS (SELECT 1 FROM public.departments d WHERE d.tenant_id = NEW.tenant_id AND d.id = ids.x)
     ELSE EXISTS (SELECT 1 FROM public.roles r WHERE r.tenant_id = NEW.tenant_id AND r.id = ids.x) END;
  IF v_known <> cardinality(NEW.audience_ids) THEN
    RAISE EXCEPTION 'the audience names the company''s own %, each once', NEW.audience USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_version_audience_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER policy_document_versions_audience BEFORE INSERT ON policy_document_versions FOR EACH ROW EXECUTE FUNCTION app.policy_version_audience_guard();

-- 2.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_audience(p_tenant uuid, p_version uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id FROM public.employees e
    JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
    JOIN public.policy_document_versions v ON v.tenant_id = p_tenant AND v.id = p_version
   WHERE e.tenant_id = p_tenant AND e.status NOT IN ('onboarding', 'exited')
     AND CASE v.audience
       WHEN 'everyone' THEN true
       WHEN 'roles' THEN EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = e.tenant_id AND ur.user_id = e.user_id AND ur.role_id = ANY (v.audience_ids))
       ELSE EXISTS (SELECT 1 FROM public.employee_positions p
                     WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
                       AND p.effective_from <= app.company_today(p_tenant) AND (p.effective_to IS NULL OR p.effective_to > app.company_today(p_tenant))
                       AND CASE v.audience WHEN 'branches' THEN p.branch_id = ANY (v.audience_ids) ELSE p.department_id = ANY (v.audience_ids) END)
     END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_in_policy_audience(p_version uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.employees e
     WHERE e.tenant_id = app.current_tenant_id() AND e.user_id = app.current_user_id()
       AND e.id IN (SELECT app.policy_audience(app.current_tenant_id(), p_version)))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_in_policy_audience(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_in_policy_audience(uuid) TO acube_app;
COMMENT ON FUNCTION app.bound_user_in_policy_audience(uuid) IS 'Z-38b: whether the caller is asked by a policy version (its audience).';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_acknowledgement_guard() RETURNS trigger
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
  -- Z-38b (D-29 (3)): only someone the version asks.
  IF NEW.employee_id NOT IN (SELECT app.policy_audience(NEW.tenant_id, NEW.version_id)) THEN
    RAISE EXCEPTION 'this version does not ask this employee' USING ERRCODE = '23514';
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

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.policy_audience_names(p_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) ORDER BY lower(x.name), x.id), '[]'::jsonb)
    FROM public.policy_document_versions v
    JOIN LATERAL (
      SELECT b.id, b.name FROM public.branches b WHERE v.audience = 'branches' AND b.tenant_id = v.tenant_id AND b.id = ANY (v.audience_ids)
      UNION ALL
      SELECT d.id, d.name FROM public.departments d WHERE v.audience = 'departments' AND d.tenant_id = v.tenant_id AND d.id = ANY (v.audience_ids)
      UNION ALL
      SELECT r.id, r.name FROM public.roles r WHERE v.audience = 'roles' AND r.tenant_id = v.tenant_id AND r.id = ANY (v.audience_ids)) x ON true
   WHERE v.tenant_id = app.current_tenant_id() AND v.id = p_version AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_audience_names(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.policy_audience_names(uuid) TO acube_app;
COMMENT ON FUNCTION app.policy_audience_names(uuid) IS 'Z-38b: a policy version''s chosen branches, departments or roles by name (empty for everyone).';
-- +goose StatementBegin
CREATE FUNCTION app.policy_audience_options() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('policies.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'branches', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) ORDER BY lower(b.name), b.id), '[]') FROM public.branches b WHERE b.tenant_id = v_tenant),
    'departments', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) ORDER BY lower(d.name), d.id), '[]') FROM public.departments d WHERE d.tenant_id = v_tenant),
    'roles', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) ORDER BY lower(r.name), r.id), '[]') FROM public.roles r WHERE r.tenant_id = v_tenant));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_audience_options() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.policy_audience_options() TO acube_app;
COMMENT ON FUNCTION app.policy_audience_options() IS 'Z-38b: for all-branch policies.manage, the company''s branches, departments and roles to choose an audience from.';

-- 4.
-- +goose StatementBegin
CREATE FUNCTION app.policy_version_in_force(p_document uuid, p_day date) RETURNS SETOF policy_document_versions
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT v.* FROM public.policy_document_versions v
   WHERE v.document_id = p_document
   ORDER BY (v.effective_from <= p_day) DESC, CASE WHEN v.effective_from <= p_day THEN -v.version_number ELSE v.version_number END
   LIMIT 1
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_version_in_force(uuid, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.policy_version_in_force(uuid, date) TO acube_app;
COMMENT ON FUNCTION app.policy_version_in_force(uuid, date) IS 'Z-38b (D-29 (4)): a policy document''s version in force on a day: the newest whose effective date has come, else the first. Row security applies (invoker).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00198 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.policy_version_in_force(uuid, date);
DROP FUNCTION app.policy_audience_options();
DROP FUNCTION app.policy_audience_names(uuid);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_acknowledgement_guard() RETURNS trigger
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
DROP FUNCTION app.bound_user_in_policy_audience(uuid);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_audience(p_tenant uuid, p_version uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id FROM public.employees e
    JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
   WHERE e.tenant_id = p_tenant AND e.status NOT IN ('onboarding', 'exited')
     AND EXISTS (SELECT 1 FROM public.policy_document_versions v WHERE v.tenant_id = p_tenant AND v.id = p_version)
$$;
-- +goose StatementEnd
DROP TRIGGER policy_document_versions_audience ON policy_document_versions;
DROP FUNCTION app.policy_version_audience_guard();
ALTER TABLE policy_document_versions DISABLE TRIGGER policy_document_versions_append_only;
ALTER TABLE policy_document_versions DROP CONSTRAINT policy_document_versions_audience_named, DROP COLUMN audience_ids, DROP COLUMN audience;
ALTER TABLE policy_document_versions ENABLE TRIGGER policy_document_versions_append_only;
