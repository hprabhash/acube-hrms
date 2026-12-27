-- Job openings and the head office (UX-B-026; owner decisions D-79 and D-80 (5), 2026-12-27):
-- * recruitment.manage: a new permission for job openings only (title, department, branch,
--   designation, positions, open or closed, target date). HR uses it and an org admin may assign
--   it, like organization.structure.manage; it is not sensitive (no personal data).
-- * job_openings: one row an opening. A holder reads, adds and changes the openings of the
--   branches they cover (row-level security, as assets); the API audits each change. Never
--   deleted: an opening is closed, and may be opened again.
-- * branches.is_head_office: at most one a company, moved by app.app_set_head_office at the
--   branch's version (organization.structure.manage for all branches, as the branch head),
--   audited as branch.updated (fields: head_office). No branch is marked by this migration: the
--   company says which it is.
-- * app.branch_card_summary also gives each branch's open positions (the sum of positions of
--   its open openings): a count only, for those who read the branch cards.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('recruitment.manage', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'recruitment.manage', 'use'),
  ('org_admin', 'recruitment.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'recruitment.manage'
ON CONFLICT DO NOTHING;

CREATE TABLE job_openings (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  title          text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120 AND title = btrim(title)),
  department_id  uuid NOT NULL,
  branch_id      uuid NOT NULL,
  designation_id uuid,
  positions      integer NOT NULL CHECK (positions BETWEEN 1 AND 999),
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  target_date    date,
  created_by     uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  closed_at      timestamptz,
  UNIQUE (tenant_id, id),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, designation_id) REFERENCES designations (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE job_openings IS 'D-80 (5): the company''s job openings (recruitment.manage, by branch); closed, never deleted. No candidate or applicant data.';
COMMENT ON COLUMN job_openings.positions IS 'How many people the opening is for; the branch card counts those of open openings.';
COMMENT ON COLUMN job_openings.target_date IS 'When the company would like the positions filled; optional.';
CREATE INDEX job_openings_branch_idx ON job_openings (tenant_id, branch_id, status);
CREATE TRIGGER job_openings_updated_at BEFORE UPDATE ON job_openings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('job_openings');
REVOKE ALL ON job_openings FROM acube_app;
GRANT SELECT, INSERT (tenant_id, title, department_id, branch_id, designation_id, positions, target_date, created_by),
  UPDATE (title, department_id, branch_id, designation_id, positions, status, target_date, closed_at) ON job_openings TO acube_app;
CREATE POLICY job_openings_select ON job_openings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_branch('recruitment.manage', branch_id));
CREATE POLICY job_openings_insert ON job_openings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_branch('recruitment.manage', branch_id) AND created_by = app.current_user_id());
CREATE POLICY job_openings_update ON job_openings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_branch('recruitment.manage', branch_id))
  WITH CHECK (app.bound_user_covers_branch('recruitment.manage', branch_id));

INSERT INTO app.application_audit_actions (action) VALUES ('job_opening.created'), ('job_opening.updated');

ALTER TABLE branches ADD COLUMN is_head_office boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN branches.is_head_office IS 'UX-B-026 (D-79): the company''s head office, at most one; moved by app.app_set_head_office.';
CREATE UNIQUE INDEX branches_one_head_office ON branches (tenant_id) WHERE is_head_office;

-- +goose StatementBegin
CREATE FUNCTION app.app_set_head_office(p_branch_id uuid, p_expected_updated_at timestamptz)
RETURNS SETOF branches LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE b record; br public.branches; was uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.structure_manage_all() THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO br FROM public.branches x WHERE x.tenant_id = b.tenant_id AND x.id = p_branch_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF br.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'branch record is stale' USING ERRCODE = 'ACB06';
  END IF;
  IF br.is_head_office THEN
    RETURN NEXT br;
    RETURN;
  END IF;
  IF br.status <> 'active' THEN
    RAISE EXCEPTION 'the head office is an active branch' USING ERRCODE = '23514';
  END IF;
  UPDATE public.branches x SET is_head_office = false WHERE x.tenant_id = b.tenant_id AND x.is_head_office RETURNING x.id INTO was;
  IF was IS NOT NULL THEN
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'branch.updated', 'branch', was, jsonb_build_object('fields', jsonb_build_array('head_office')));
  END IF;
  UPDATE public.branches x SET is_head_office = true WHERE x.tenant_id = b.tenant_id AND x.id = br.id RETURNING x.* INTO br;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'branch.updated', 'branch', br.id, jsonb_build_object('fields', jsonb_build_array('head_office')));
  RETURN NEXT br;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.app_set_head_office(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_head_office(uuid, timestamptz) TO acube_app;

-- The branch cards' figures (00216) with the open positions: the sum of positions of the branch's
-- open openings, a count only (D-80 (5)).
DROP FUNCTION app.branch_card_summary();
-- +goose StatementBegin
CREATE FUNCTION app.branch_card_summary()
RETURNS TABLE (branch_id uuid, active_people integer, holidays_this_year integer, geofence_radius_m integer,
               pt_registered boolean, head_id uuid, head_code text, head_name text, open_positions integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH t AS (SELECT app.current_tenant_id() AS id, app.company_today(app.current_tenant_id()) AS today),
  ok AS (SELECT 1 FROM t WHERE t.id IS NOT NULL AND app.current_user_id() IS NOT NULL
           AND (app.current_user_has_permission('organization.structure.view') OR app.current_user_has_permission('organization.structure.manage'))),
  placed AS (
    SELECT pos.branch_id, count(*)::int AS n
      FROM t, public.employees e
      JOIN LATERAL (SELECT p.branch_id FROM public.employee_positions p
                     WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= (SELECT today FROM t)
                     ORDER BY p.effective_from DESC LIMIT 1) pos ON true
     WHERE e.tenant_id = t.id AND e.joining_date <= t.today AND (e.exit_date IS NULL OR e.exit_date >= t.today)
       AND NOT app.joiner_never_joined(e.id)
     GROUP BY pos.branch_id),
  openings AS (
    SELECT o.branch_id, sum(o.positions)::int AS n
      FROM public.job_openings o, t
     WHERE o.tenant_id = t.id AND o.status = 'open'
     GROUP BY o.branch_id)
  SELECT b.id,
         coalesce((SELECT n FROM placed WHERE placed.branch_id = b.id), 0),
         (SELECT (SELECT count(*)::int FROM public.holidays h WHERE h.tenant_id = c.tenant_id AND h.holiday_calendar_id = c.id)
            FROM public.holiday_calendars c, t
           WHERE c.tenant_id = b.tenant_id AND c.status = 'published' AND c.year = extract(year FROM t.today)::int
             AND (c.branch_id = b.id OR c.branch_id IS NULL)
           ORDER BY c.branch_id IS NULL LIMIT 1),
         (SELECT g.radius_metres FROM public.branch_geofences g WHERE g.tenant_id = b.tenant_id AND g.branch_id = b.id AND g.enabled),
         coalesce((SELECT (l.branch_registrations -> b.id::text ->> 'pt_registration') IS NOT NULL
                     FROM public.organization_legal_details l WHERE l.tenant_id = b.tenant_id), false),
         h.id,
         h.employee_code,
         coalesce(nullif(btrim(h.preferred_name), ''), h.first_name || ' ' || h.last_name),
         coalesce((SELECT n FROM openings WHERE openings.branch_id = b.id), 0)
    FROM public.branches b
    JOIN t ON b.tenant_id = t.id
    LEFT JOIN public.employees h ON h.tenant_id = b.tenant_id AND h.id = b.head_employee_id
   WHERE EXISTS (SELECT 1 FROM ok)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.branch_card_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.branch_card_summary() TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00272 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.branch_card_summary();
-- +goose StatementBegin
CREATE FUNCTION app.branch_card_summary()
RETURNS TABLE (branch_id uuid, active_people integer, holidays_this_year integer, geofence_radius_m integer,
               pt_registered boolean, head_id uuid, head_code text, head_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH t AS (SELECT app.current_tenant_id() AS id, app.company_today(app.current_tenant_id()) AS today),
  ok AS (SELECT 1 FROM t WHERE t.id IS NOT NULL AND app.current_user_id() IS NOT NULL
           AND (app.current_user_has_permission('organization.structure.view') OR app.current_user_has_permission('organization.structure.manage'))),
  placed AS (
    SELECT pos.branch_id, count(*)::int AS n
      FROM t, public.employees e
      JOIN LATERAL (SELECT p.branch_id FROM public.employee_positions p
                     WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= (SELECT today FROM t)
                     ORDER BY p.effective_from DESC LIMIT 1) pos ON true
     WHERE e.tenant_id = t.id AND e.joining_date <= t.today AND (e.exit_date IS NULL OR e.exit_date >= t.today)
       AND NOT app.joiner_never_joined(e.id)
     GROUP BY pos.branch_id)
  SELECT b.id,
         coalesce((SELECT n FROM placed WHERE placed.branch_id = b.id), 0),
         (SELECT (SELECT count(*)::int FROM public.holidays h WHERE h.tenant_id = c.tenant_id AND h.holiday_calendar_id = c.id)
            FROM public.holiday_calendars c, t
           WHERE c.tenant_id = b.tenant_id AND c.status = 'published' AND c.year = extract(year FROM t.today)::int
             AND (c.branch_id = b.id OR c.branch_id IS NULL)
           ORDER BY c.branch_id IS NULL LIMIT 1),
         (SELECT g.radius_metres FROM public.branch_geofences g WHERE g.tenant_id = b.tenant_id AND g.branch_id = b.id AND g.enabled),
         coalesce((SELECT (l.branch_registrations -> b.id::text ->> 'pt_registration') IS NOT NULL
                     FROM public.organization_legal_details l WHERE l.tenant_id = b.tenant_id), false),
         h.id,
         h.employee_code,
         coalesce(nullif(btrim(h.preferred_name), ''), h.first_name || ' ' || h.last_name)
    FROM public.branches b
    JOIN t ON b.tenant_id = t.id
    LEFT JOIN public.employees h ON h.tenant_id = b.tenant_id AND h.id = b.head_employee_id
   WHERE EXISTS (SELECT 1 FROM ok)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.branch_card_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.branch_card_summary() TO acube_app;
DROP FUNCTION app.app_set_head_office(uuid, timestamptz);
DROP INDEX branches_one_head_office;
ALTER TABLE branches DROP COLUMN is_head_office;
DELETE FROM app.application_audit_actions WHERE action IN ('job_opening.created', 'job_opening.updated');
DROP TABLE job_openings;
DELETE FROM public.role_permissions WHERE permission_code = 'recruitment.manage';
DELETE FROM app.default_role_permissions WHERE permission_code = 'recruitment.manage';
DELETE FROM app.permission_codes WHERE code = 'recruitment.manage';
