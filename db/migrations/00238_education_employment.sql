-- HR-016 (Profile.dc.html "Education": "Education" and "Previous employment"): the employee's
-- education and previous employment. Provisional defaults (IMP-142's field ownership, IMP-383):
--
-- 1. employee_qualifications: a qualification, the institution, an optional place and an optional
--    year completed (1950 to 2100).
-- 2. employee_previous_employment: the designation, the employer, optional city and address, the
--    start and end dates (the end on or after the start), and optional nature of duty and reason
--    for leaving.
-- Both are HR-owned (IMP-142): HR managing the employee's records (employees.records.manage
-- covering them) adds, changes and removes them; the employee and records viewers read them. The
-- reporting manager and colleagues see none of it: a reason for leaving is personal. A change bumps
-- the version (If-Match). Audited by name only, never a value.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.qualification_added'), ('employee.qualification_updated'), ('employee.qualification_removed'),
  ('employee.previous_employment_added'), ('employee.previous_employment_updated'), ('employee.previous_employment_removed');

CREATE TABLE employee_qualifications (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  employee_id    uuid NOT NULL,
  qualification  text NOT NULL CHECK (qualification = btrim(qualification) AND length(qualification) BETWEEN 1 AND 120),
  institution    text NOT NULL CHECK (institution = btrim(institution) AND length(institution) BETWEEN 1 AND 150),
  place          text CHECK (place = btrim(place) AND length(place) BETWEEN 1 AND 80),
  year_completed integer CHECK (year_completed BETWEEN 1950 AND 2100),
  version        integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by     uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by     uuid NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX employee_qualifications_employee_idx ON employee_qualifications (tenant_id, employee_id);

CREATE TABLE employee_previous_employment (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  employee_id        uuid NOT NULL,
  designation        text NOT NULL CHECK (designation = btrim(designation) AND length(designation) BETWEEN 1 AND 120),
  employer           text NOT NULL CHECK (employer = btrim(employer) AND length(employer) BETWEEN 1 AND 150),
  city               text CHECK (city = btrim(city) AND length(city) BETWEEN 1 AND 80),
  address            text CHECK (address = btrim(address) AND length(address) BETWEEN 1 AND 300),
  started_on         date NOT NULL CHECK (started_on >= date '1950-01-01'),
  ended_on           date NOT NULL,
  duty               text CHECK (duty = btrim(duty) AND length(duty) BETWEEN 1 AND 500),
  reason_for_leaving text CHECK (reason_for_leaving = btrim(reason_for_leaving) AND length(reason_for_leaving) BETWEEN 1 AND 300),
  version            integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by         uuid NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by         uuid NOT NULL,
  updated_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (ended_on >= started_on),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX employee_previous_employment_employee_idx ON employee_previous_employment (tenant_id, employee_id, started_on);

-- A change of what is shown bumps the version.
-- +goose StatementBegin
CREATE FUNCTION app.qualification_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.qualification, NEW.institution, NEW.place, NEW.year_completed)
     IS DISTINCT FROM (OLD.qualification, OLD.institution, OLD.place, OLD.year_completed) THEN
    NEW.version := OLD.version + 1;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
CREATE FUNCTION app.previous_employment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.designation, NEW.employer, NEW.city, NEW.address, NEW.started_on, NEW.ended_on, NEW.duty, NEW.reason_for_leaving)
     IS DISTINCT FROM (OLD.designation, OLD.employer, OLD.city, OLD.address, OLD.started_on, OLD.ended_on, OLD.duty, OLD.reason_for_leaving) THEN
    NEW.version := OLD.version + 1;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.qualification_guard(), app.previous_employment_guard() FROM PUBLIC;
CREATE TRIGGER employee_qualifications_guard BEFORE UPDATE ON employee_qualifications FOR EACH ROW EXECUTE FUNCTION app.qualification_guard();
CREATE TRIGGER employee_previous_employment_guard BEFORE UPDATE ON employee_previous_employment FOR EACH ROW EXECUTE FUNCTION app.previous_employment_guard();

SELECT app.apply_tenant_policy('employee_qualifications');
SELECT app.apply_tenant_policy('employee_previous_employment');
COMMENT ON TABLE employee_qualifications IS 'HR-016 (IMP-383): the employee''s education. HR managing their records writes it; the employee and records viewers read it.';
COMMENT ON TABLE employee_previous_employment IS 'HR-016 (IMP-383): the employee''s previous employment. HR managing their records writes it; the employee and records viewers read it; never the reporting manager.';
REVOKE ALL ON employee_qualifications, employee_previous_employment FROM PUBLIC;
GRANT SELECT, DELETE ON employee_qualifications, employee_previous_employment TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, qualification, institution, place, year_completed, created_by, updated_by),
      UPDATE (qualification, institution, place, year_completed, updated_by) ON employee_qualifications TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, designation, employer, city, address, started_on, ended_on, duty, reason_for_leaving, created_by, updated_by),
      UPDATE (designation, employer, city, address, started_on, ended_on, duty, reason_for_leaving, updated_by) ON employee_previous_employment TO acube_app;
CREATE POLICY employee_qualifications_select ON employee_qualifications AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_qualifications_insert ON employee_qualifications AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id() AND updated_by = app.current_user_id()
              AND app.current_user_covers_employee('employees.records.manage', employee_id));
CREATE POLICY employee_qualifications_update ON employee_qualifications AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND app.current_user_covers_employee('employees.records.manage', employee_id))
  WITH CHECK (updated_by = app.current_user_id());
CREATE POLICY employee_qualifications_delete ON employee_qualifications AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND app.current_user_covers_employee('employees.records.manage', employee_id));
CREATE POLICY employee_previous_employment_select ON employee_previous_employment AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_previous_employment_insert ON employee_previous_employment AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id() AND updated_by = app.current_user_id()
              AND app.current_user_covers_employee('employees.records.manage', employee_id));
CREATE POLICY employee_previous_employment_update ON employee_previous_employment AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND app.current_user_covers_employee('employees.records.manage', employee_id))
  WITH CHECK (updated_by = app.current_user_id());
CREATE POLICY employee_previous_employment_delete ON employee_previous_employment AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND app.current_user_covers_employee('employees.records.manage', employee_id));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00238 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE employee_previous_employment;
DROP TABLE employee_qualifications;
DROP FUNCTION app.previous_employment_guard();
DROP FUNCTION app.qualification_guard();
DELETE FROM app.application_audit_actions WHERE action IN ('employee.qualification_added', 'employee.qualification_updated',
  'employee.qualification_removed', 'employee.previous_employment_added', 'employee.previous_employment_updated',
  'employee.previous_employment_removed');
