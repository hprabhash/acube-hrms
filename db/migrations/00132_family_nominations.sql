-- Z-22c (KL-103 and KL-117 in part; owner decisions D-10 and D-38, the gratuity research of
-- 2026-12-14 section 7): family members and nominations, the design's Profile "Family" tab
-- (Profile.dc.html "Family members", "Nominations"; DESIGN_SPEC_PROFILE_CHANGES.md).
--
-- 1. employee_family_members: the employee's family (name, relation, date of birth, and the design's
--    optional gender, blood group, profession, nationality, mobile and address). The employee and HR
--    managing their records (employees.records.manage covering them) add, change and remove them,
--    saved at once as the design does; records viewers read them; payroll does not.
-- 2. employee_nominations: who is nominated for EPF, gratuity and group insurance, each purpose's
--    shares adding up to 100% (a statement trigger refuses any other total but none), only among the
--    employee's own family (SS Code s.55: with a family, nominees are family members), with a guardian
--    (name and relation) for a nominee under 18. Replaced as a whole, never edited.
-- 3. employee_nomination_filings: when each purpose's nomination was submitted, and when HR verified
--    the form (Central Rules r.32: Form III in duplicate, the employer verifies and returns it within
--    30 days). Saving the nomination again clears the verification.
-- 4. app.gratuity_nominees(employee): the gratuity nominees for a settlement (on death the gratuity is
--    paid to them, SS Code s.53(2) third proviso), to payroll and exit managers, never the employee.
--
-- DEFAULT (D-10, for the adviser): the nominee's Aadhaar is not collected here (Form III carries it
-- on paper, filed by HR); a nomination is not invalidated automatically when a family is acquired
-- (s.55: HR asks for a new form).

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.family_added'), ('employee.family_updated'), ('employee.family_removed'),
  ('employee.nomination_saved'), ('employee.nomination_verified');

CREATE TABLE employee_family_members (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  employee_id uuid NOT NULL,
  full_name   text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  relation    text NOT NULL CHECK (relation IN ('spouse', 'child', 'father', 'mother', 'sibling', 'other')),
  birth_date  date NOT NULL CHECK (birth_date >= date '1900-01-01'),
  gender      text CHECK (gender IN ('female', 'male', 'other')),
  blood_group text CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  profession  text CHECK (length(btrim(profession)) BETWEEN 1 AND 80),
  nationality text CHECK (length(btrim(nationality)) BETWEEN 1 AND 60),
  mobile      text CHECK (mobile ~ '^\+?[0-9 ()-]{6,20}$'),
  address     text CHECK (length(btrim(address)) BETWEEN 1 AND 500),
  version     integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by  uuid NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX employee_family_members_employee_idx ON employee_family_members (tenant_id, employee_id, birth_date);
SELECT app.apply_tenant_policy('employee_family_members');
COMMENT ON TABLE employee_family_members IS 'Z-22c: the employee''s family members, for nominations, insurance and emergencies (Profile "Family"). The employee and HR managing their records write them; records viewers read them.';
REVOKE ALL ON employee_family_members FROM PUBLIC;
GRANT SELECT, DELETE ON employee_family_members TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, full_name, relation, birth_date, gender, blood_group, profession, nationality, mobile, address, created_by, updated_by)
  ON employee_family_members TO acube_app;
GRANT UPDATE (full_name, relation, birth_date, gender, blood_group, profession, nationality, mobile, address, version, updated_by, updated_at)
  ON employee_family_members TO acube_app;
CREATE POLICY employee_family_members_select ON employee_family_members AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_family_members_insert ON employee_family_members AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id() AND updated_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_family_members_update ON employee_family_members AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)))
  WITH CHECK (updated_by = app.current_user_id());
CREATE POLICY employee_family_members_delete ON employee_family_members AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));

CREATE TABLE employee_nominations (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  employee_id       uuid NOT NULL,
  purpose           text NOT NULL CHECK (purpose IN ('epf', 'gratuity', 'group_insurance')),
  family_member_id  uuid NOT NULL,
  share_percent     numeric(5, 2) NOT NULL CHECK (share_percent > 0 AND share_percent <= 100),
  guardian_name     text CHECK (length(btrim(guardian_name)) BETWEEN 1 AND 120),
  guardian_relation text CHECK (length(btrim(guardian_relation)) BETWEEN 1 AND 60),
  created_by        uuid NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((guardian_name IS NULL) = (guardian_relation IS NULL)),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, purpose, family_member_id),
  FOREIGN KEY (tenant_id, employee_id, family_member_id) REFERENCES employee_family_members (tenant_id, employee_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX employee_nominations_member_idx ON employee_nominations (tenant_id, family_member_id);
SELECT app.apply_tenant_policy('employee_nominations');
COMMENT ON TABLE employee_nominations IS 'Z-22c: nominees for EPF, gratuity and group insurance among the employee''s family, each purpose''s shares adding up to 100% (SS Code s.55), with a guardian for a minor. Replaced as a whole.';
REVOKE ALL ON employee_nominations FROM PUBLIC;
GRANT SELECT, DELETE ON employee_nominations TO acube_app;
GRANT INSERT (tenant_id, employee_id, purpose, family_member_id, share_percent, guardian_name, guardian_relation, created_by) ON employee_nominations TO acube_app;
CREATE POLICY employee_nominations_select ON employee_nominations AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_nominations_insert ON employee_nominations AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND created_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_nominations_delete ON employee_nominations AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));

-- Each purpose's shares add up to 100%, or there is no nomination for it: checked after each
-- statement over the purposes it touched, whoever wrote it.
-- +goose StatementBegin
CREATE FUNCTION app.check_nomination_shares() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE k record;
BEGIN
  FOR k IN
    SELECT c.tenant_id, c.employee_id, c.purpose,
           (SELECT coalesce(sum(n.share_percent), 0) FROM public.employee_nominations n
             WHERE n.tenant_id = c.tenant_id AND n.employee_id = c.employee_id AND n.purpose = c.purpose) AS total
      FROM (SELECT DISTINCT tenant_id, employee_id, purpose FROM changed) c
  LOOP
    IF k.total <> 0 AND k.total <> 100 THEN
      RAISE EXCEPTION 'the % nomination shares add up to %, not 100', k.purpose, k.total USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.check_nomination_shares() FROM PUBLIC;
CREATE TRIGGER employee_nominations_shares_insert AFTER INSERT ON employee_nominations
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION app.check_nomination_shares();
CREATE TRIGGER employee_nominations_shares_delete AFTER DELETE ON employee_nominations
  REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION app.check_nomination_shares();

CREATE TABLE employee_nomination_filings (
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  employee_id  uuid NOT NULL,
  purpose      text NOT NULL CHECK (purpose IN ('epf', 'gratuity', 'group_insurance')),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  submitted_by uuid NOT NULL,
  verified_at  timestamptz,
  verified_by  uuid,
  CHECK ((verified_at IS NULL) = (verified_by IS NULL)),
  PRIMARY KEY (tenant_id, employee_id, purpose),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, submitted_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id)
);
SELECT app.apply_tenant_policy('employee_nomination_filings');
COMMENT ON TABLE employee_nomination_filings IS 'Z-22c: when each purpose''s nomination was submitted and when HR verified the form (Central Rules r.32, Form III; verified within 30 days). Saving again clears the verification.';
REVOKE ALL ON employee_nomination_filings FROM PUBLIC;
GRANT SELECT, DELETE ON employee_nomination_filings TO acube_app;
GRANT INSERT (tenant_id, employee_id, purpose, submitted_by) ON employee_nomination_filings TO acube_app;
GRANT UPDATE (submitted_at, submitted_by, verified_at, verified_by) ON employee_nomination_filings TO acube_app;
CREATE POLICY employee_nomination_filings_select ON employee_nomination_filings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id)
         OR app.current_user_covers_employee('employees.records.view', employee_id)
         OR app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_nomination_filings_insert ON employee_nomination_filings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_id() IS NOT NULL AND submitted_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));
-- Only HR managing the records verifies, in its own name; anyone who may save the nomination may
-- file it again, which clears the verification.
CREATE POLICY employee_nomination_filings_update ON employee_nomination_filings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)))
  WITH CHECK ((verified_by IS NULL AND submitted_by = app.current_user_id())
              OR (verified_by = app.current_user_id() AND NOT app.bound_user_is_employee(employee_id)
                  AND app.current_user_covers_employee('employees.records.manage', employee_id)));
CREATE POLICY employee_nomination_filings_delete ON employee_nomination_filings AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.current_user_id() IS NOT NULL AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage', employee_id)));

-- The gratuity nominees of an employee, for a settlement: payroll (runs, all branches) and exit
-- managers covering the employee; never the employee. A minor is under 18 on the company's today.
-- +goose StatementBegin
CREATE FUNCTION app.gratuity_nominees(p_employee uuid)
RETURNS TABLE (full_name text, relation text, share_percent numeric, minor boolean, guardian_name text, guardian_relation text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT f.full_name, f.relation, n.share_percent, f.birth_date > (app.company_today(n.tenant_id) - interval '18 years')::date,
         n.guardian_name, n.guardian_relation
    FROM public.employee_nominations n
    JOIN public.employee_family_members f ON f.tenant_id = n.tenant_id AND f.id = n.family_member_id
   WHERE n.tenant_id = app.current_tenant_id() AND n.employee_id = p_employee AND n.purpose = 'gratuity'
     AND app.current_user_id() IS NOT NULL AND NOT app.bound_user_is_employee(p_employee)
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve') OR app.current_user_covers_employee('exits.manage', p_employee))
   ORDER BY n.share_percent DESC, f.full_name
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.gratuity_nominees(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.gratuity_nominees(uuid) TO acube_app;
COMMENT ON FUNCTION app.gratuity_nominees(uuid) IS 'Z-22c: the gratuity nominees of an employee with their shares, whether each is a minor and the guardian, for a settlement (SS Code s.53(2), s.55). To payroll and exit managers covering the employee, never the employee.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00132 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.gratuity_nominees(uuid);
DROP TABLE employee_nomination_filings;
DROP TABLE employee_nominations;
DROP FUNCTION app.check_nomination_shares();
DROP TABLE employee_family_members;
DELETE FROM app.application_audit_actions WHERE action IN
  ('employee.family_added', 'employee.family_updated', 'employee.family_removed', 'employee.nomination_saved', 'employee.nomination_verified');
