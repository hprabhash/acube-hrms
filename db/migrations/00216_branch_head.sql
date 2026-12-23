-- +goose Up
-- Z-51b (IMP-347; KL-72; Organisation.dc.html): a branch's head, an active employee of the company,
-- set by a holder of the structure permissions for all branches through app.app_set_branch_head at
-- the branch's version, audited as branch.updated (fields: head). The branch cards' other figures
-- (active people, holidays this year, geofence radius, Professional Tax registration) are read
-- from the data that already holds them.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
ALTER TABLE branches ADD COLUMN head_employee_id uuid,
  ADD CONSTRAINT branches_head_fk FOREIGN KEY (tenant_id, head_employee_id) REFERENCES employees (tenant_id, id);
COMMENT ON COLUMN branches.head_employee_id IS 'The branch head (Z-51b; Organisation.dc.html), an active employee; set by app.app_set_branch_head.';
CREATE INDEX branches_head_idx ON branches (tenant_id, head_employee_id) WHERE head_employee_id IS NOT NULL;

-- +goose StatementBegin
CREATE FUNCTION app.app_set_branch_head(p_branch_id uuid, p_expected_updated_at timestamptz, p_employee uuid)
RETURNS SETOF branches LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE b record; br public.branches;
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
  IF p_employee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = b.tenant_id AND e.id = p_employee
                                              AND e.status NOT IN ('exited')) THEN
    RAISE EXCEPTION 'the branch head is an active employee of the company' USING ERRCODE = '23503';
  END IF;
  IF br.head_employee_id IS NOT DISTINCT FROM p_employee THEN
    RETURN NEXT br;
    RETURN;
  END IF;
  UPDATE public.branches x SET head_employee_id = p_employee WHERE x.tenant_id = b.tenant_id AND x.id = br.id RETURNING x.* INTO br;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'branch.updated', 'branch', br.id, jsonb_build_object('fields', jsonb_build_array('head')));
  RETURN NEXT br;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.app_set_branch_head(uuid, timestamptz, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_branch_head(uuid, timestamptz, uuid) TO acube_app;

-- The branch cards' figures for a holder of organization.structure.view or .manage, who need not
-- read the employees: counts only, and the head's code and name. Active people are the reports'
-- headcount rule (joined by today, not left before today, a confirmed joiner) placed by their
-- position on the company's today; holidays are those of this year's published calendar of the
-- branch, else the company-wide one; the geofence radius when the geofence is on; Professional
-- Tax is registered when the branch's number is recorded in the legal details.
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00216 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.branch_card_summary();
DROP FUNCTION app.app_set_branch_head(uuid, timestamptz, uuid);
DROP INDEX branches_head_idx;
ALTER TABLE branches DROP CONSTRAINT branches_head_fk, DROP COLUMN head_employee_id;
