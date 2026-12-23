-- Z-41c1 (KL-117 in part; HR-008; IMP-341): skills and certifications, the design's Profile
-- "Skills & certifications" (Profile.dc.html: "Self-declared and endorsed by your manager";
-- "Upload the certificate so HR can verify it"). Provisional defaults, no owner decision:
--
-- 1. employee_skills: a skill's name, category, proficiency (1 beginner to 4 expert) and optional
--    years of experience. The employee and HR managing their records (employees.records.manage
--    covering them) add, change and remove them; records viewers and the person's reporting
--    manager read them. The reporting manager endorses a skill (app.endorse_skill); changing its
--    name, category or proficiency clears the endorsement.
-- 2. employee_certifications: name, issuer, issue date, optional expiry date (not before the issue
--    date), optional credential ID and optional certificate (one of the employee's own documents).
--    The same writers and readers. HR managing their records, never the employee, verifies one
--    (app.verify_certification); any change of it clears the verification.
-- Who endorsed or verified, and when, change only through those functions.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.skill_added'), ('employee.skill_updated'), ('employee.skill_removed'), ('employee.skill_endorsed'),
  ('employee.certification_added'), ('employee.certification_updated'), ('employee.certification_removed'),
  ('employee.certification_verified');

CREATE TABLE employee_skills (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  employee_id uuid NOT NULL,
  name        text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 80),
  category    text NOT NULL CHECK (category IN ('languages_frameworks', 'cloud_devops', 'data', 'spoken_languages', 'other')),
  proficiency integer NOT NULL CHECK (proficiency BETWEEN 1 AND 4),
  years       integer CHECK (years BETWEEN 0 AND 60),
  endorsed_by uuid,
  endorsed_at timestamptz,
  version     integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((endorsed_by IS NULL) = (endorsed_at IS NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, endorsed_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
CREATE UNIQUE INDEX employee_skills_name_key ON employee_skills (tenant_id, employee_id, lower(name));

CREATE TABLE employee_certifications (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  employee_id   uuid NOT NULL,
  name          text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 150),
  issuer        text NOT NULL CHECK (issuer = btrim(issuer) AND length(issuer) BETWEEN 1 AND 150),
  issued_on     date NOT NULL CHECK (issued_on >= date '1950-01-01'),
  expires_on    date,
  credential_id text CHECK (credential_id = btrim(credential_id) AND length(credential_id) BETWEEN 1 AND 100),
  document_id   uuid,
  verified_by   uuid,
  verified_at   timestamptz,
  version       integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by    uuid NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (expires_on IS NULL OR expires_on >= issued_on),
  CHECK ((verified_by IS NULL) = (verified_at IS NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX employee_certifications_employee_idx ON employee_certifications (tenant_id, employee_id, expires_on);

-- The certificate is one of the employee's own documents, not rejected.
-- +goose StatementBegin
CREATE FUNCTION app.certification_guard() RETURNS trigger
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
CREATE FUNCTION app.skill_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.name, NEW.category, NEW.proficiency) IS DISTINCT FROM (OLD.name, OLD.category, OLD.proficiency) THEN
    NEW.endorsed_by := NULL;
    NEW.endorsed_at := NULL;
  END IF;
  IF (NEW.name, NEW.category, NEW.proficiency, NEW.years) IS DISTINCT FROM (OLD.name, OLD.category, OLD.proficiency, OLD.years) THEN
    NEW.version := OLD.version + 1;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.certification_guard(), app.skill_guard() FROM PUBLIC;
CREATE TRIGGER employee_certifications_guard BEFORE INSERT OR UPDATE ON employee_certifications FOR EACH ROW EXECUTE FUNCTION app.certification_guard();
CREATE TRIGGER employee_skills_guard BEFORE UPDATE ON employee_skills FOR EACH ROW EXECUTE FUNCTION app.skill_guard();

SELECT app.apply_tenant_policy('employee_skills');
SELECT app.apply_tenant_policy('employee_certifications');
COMMENT ON TABLE employee_skills IS 'Z-41c1 (IMP-341): the employee''s self-declared skills, endorsed by their reporting manager (app.endorse_skill). The employee and HR managing their records write them; records viewers and the reporting manager read them.';
COMMENT ON TABLE employee_certifications IS 'Z-41c1 (IMP-341): the employee''s certifications, with an optional certificate among their own documents, verified by HR managing their records (app.verify_certification). The employee and HR write them; records viewers and the reporting manager read them.';
REVOKE ALL ON employee_skills, employee_certifications FROM PUBLIC;
GRANT SELECT, DELETE ON employee_skills, employee_certifications TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, name, category, proficiency, years, created_by, updated_by),
      UPDATE (name, category, proficiency, years, updated_by) ON employee_skills TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, name, issuer, issued_on, expires_on, credential_id, document_id, created_by, updated_by),
      UPDATE (name, issuer, issued_on, expires_on, credential_id, document_id, updated_by) ON employee_certifications TO acube_app;
CREATE POLICY employee_skills_select ON employee_skills AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_skills_insert ON employee_skills AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id() AND updated_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_skills_update ON employee_skills AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)))
  WITH CHECK (updated_by = app.current_user_id());
CREATE POLICY employee_skills_delete ON employee_skills AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_certifications_select ON employee_certifications AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_certifications_insert ON employee_certifications AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id() AND updated_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_certifications_update ON employee_certifications AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)))
  WITH CHECK (updated_by = app.current_user_id());
CREATE POLICY employee_certifications_delete ON employee_certifications AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));

-- Endorsing (or withdrawing) a skill: the employee's reporting manager today, never the employee.
-- Returns ok, unchanged, not_found or forbidden.
-- +goose StatementBegin
CREATE FUNCTION app.endorse_skill(p_skill uuid, p_on boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.employee_skills;
BEGIN
  IF app.current_user_id() IS NULL OR p_on IS NULL THEN
    RAISE EXCEPTION 'not bound' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO s FROM public.employee_skills WHERE tenant_id = app.current_tenant_id() AND id = p_skill FOR UPDATE;
  IF NOT FOUND OR NOT (app.bound_user_is_employee(s.employee_id) OR app.bound_user_manages_employee(s.employee_id)
                       OR app.current_user_covers_employee('employees.records.view', s.employee_id)
                       OR app.current_user_covers_employee('employees.records.manage', s.employee_id)) THEN
    RETURN 'not_found';
  END IF;
  IF app.bound_user_is_employee(s.employee_id) OR NOT app.bound_user_manages_employee(s.employee_id) THEN
    RETURN 'forbidden';
  END IF;
  IF p_on = (s.endorsed_by IS NOT NULL) THEN
    RETURN 'unchanged';
  END IF;
  UPDATE public.employee_skills SET endorsed_by = CASE WHEN p_on THEN app.current_user_id() END,
         endorsed_at = CASE WHEN p_on THEN clock_timestamp() END
   WHERE tenant_id = s.tenant_id AND id = s.id;
  RETURN 'ok';
END
$$;
-- Verifying a certification: HR managing the employee's records, never the employee.
-- Returns ok, unchanged, not_found or forbidden.
CREATE FUNCTION app.verify_certification(p_certification uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.employee_certifications;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not bound' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO c FROM public.employee_certifications WHERE tenant_id = app.current_tenant_id() AND id = p_certification FOR UPDATE;
  IF NOT FOUND OR NOT (app.bound_user_is_employee(c.employee_id) OR app.bound_user_manages_employee(c.employee_id)
                       OR app.current_user_covers_employee('employees.records.view', c.employee_id)
                       OR app.current_user_covers_employee('employees.records.manage', c.employee_id)) THEN
    RETURN 'not_found';
  END IF;
  IF app.bound_user_is_employee(c.employee_id) OR NOT app.current_user_covers_employee('employees.records.manage', c.employee_id) THEN
    RETURN 'forbidden';
  END IF;
  IF c.verified_by IS NOT NULL THEN
    RETURN 'unchanged';
  END IF;
  UPDATE public.employee_certifications SET verified_by = app.current_user_id(), verified_at = clock_timestamp()
   WHERE tenant_id = c.tenant_id AND id = c.id;
  RETURN 'ok';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.endorse_skill(uuid, boolean), app.verify_certification(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.endorse_skill(uuid, boolean), app.verify_certification(uuid) TO acube_app;
COMMENT ON FUNCTION app.endorse_skill(uuid, boolean) IS 'Z-41c1: the employee''s reporting manager endorses a skill or withdraws the endorsement; never the employee.';
COMMENT ON FUNCTION app.verify_certification(uuid) IS 'Z-41c1: HR managing the employee''s records verifies a certification; never the employee. A change of it clears the verification.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00211 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.verify_certification(uuid);
DROP FUNCTION app.endorse_skill(uuid, boolean);
DROP TABLE employee_certifications;
DROP TABLE employee_skills;
DROP FUNCTION app.skill_guard();
DROP FUNCTION app.certification_guard();
DELETE FROM app.application_audit_actions WHERE action IN ('employee.skill_added', 'employee.skill_updated', 'employee.skill_removed',
  'employee.skill_endorsed', 'employee.certification_added', 'employee.certification_updated', 'employee.certification_removed',
  'employee.certification_verified');
