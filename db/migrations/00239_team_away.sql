-- LVE-006 (PRD: "Employees and managers see who is away this week, limited to their team";
-- Leave.dc.html "Who's away this week · Your team"): any employee sees who on their team is away.
-- Provisional defaults (IMP-384):
--
-- 1. The team is the caller's reporting manager today, the colleagues who report to that manager,
--    and the caller's own direct reports; the caller is in it too. Exited people are left out.
-- 2. Others' approved leave and work from home show; the caller's own pending requests show too
--    (the design's "waiting for approval"). Rejected and cancelled requests never show.
-- 3. Only who, the kind (leave or work from home), the status and the dates: never the leave type,
--    the reason or a decision comment, so a colleague's sick leave is not told apart.
-- 4. A window of 1 to 14 days.
-- Row-level security keeps colleagues' requests private; app.team_away (SECURITY DEFINER) answers
-- only these columns, for the bound user's company.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.team_away(p_from date, p_to date)
RETURNS TABLE (employee_id uuid, display_name text, relation text, kind text, status text, start_date date, end_date date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_t     uuid := app.current_tenant_id();
  v_u     uuid := app.current_user_id();
  v_me    uuid;
  v_mgr   uuid;
  v_today date;
BEGIN
  IF v_u IS NULL OR v_t IS NULL THEN
    RAISE EXCEPTION 'not bound' USING ERRCODE = 'ACB04';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 13 THEN
    RAISE EXCEPTION 'a window of 1 to 14 days' USING ERRCODE = '22023';
  END IF;
  SELECT e.id INTO v_me FROM public.employees e WHERE e.tenant_id = v_t AND e.user_id = v_u;
  IF v_me IS NULL THEN
    RETURN;
  END IF;
  v_today := app.company_today(v_t);
  SELECT p.reporting_manager_id INTO v_mgr FROM public.employee_positions p
   WHERE p.tenant_id = v_t AND p.employee_id = v_me AND p.effective_from <= v_today AND (p.effective_to IS NULL OR p.effective_to > v_today)
   ORDER BY p.effective_from DESC LIMIT 1;
  RETURN QUERY
  WITH team AS (
    SELECT v_me AS id, 'self'::text AS rel, 0 AS rank
    UNION ALL
    SELECT v_mgr, 'manager', 1 WHERE v_mgr IS NOT NULL AND v_mgr <> v_me
    UNION ALL
    SELECT p.employee_id, CASE WHEN p.reporting_manager_id = v_me THEN 'report' ELSE 'peer' END, 2
      FROM public.employee_positions p
     WHERE p.tenant_id = v_t AND p.employee_id <> v_me AND p.effective_from <= v_today AND (p.effective_to IS NULL OR p.effective_to > v_today)
       AND (p.reporting_manager_id = v_me OR (v_mgr IS NOT NULL AND p.reporting_manager_id = v_mgr))
  ), people AS (
    SELECT DISTINCT ON (t.id) t.id, t.rel FROM team t ORDER BY t.id, t.rank
  ), req AS (
    SELECT l.employee_id AS who, 'leave'::text AS k, l.status AS st, l.start_date AS f, l.end_date AS u
      FROM public.leave_requests l
     WHERE l.tenant_id = v_t AND l.status IN ('approved', 'pending') AND l.start_date <= p_to AND l.end_date >= p_from
    UNION ALL
    SELECT w.employee_id, 'wfh', w.status, w.start_date, w.end_date
      FROM public.work_from_home_requests w
     WHERE w.tenant_id = v_t AND w.status IN ('approved', 'pending') AND w.start_date <= p_to AND w.end_date >= p_from
  )
  SELECT e.id, coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name), pe.rel, r.k, r.st, r.f, r.u
    FROM people pe
    JOIN public.employees e ON e.tenant_id = v_t AND e.id = pe.id AND e.status <> 'exited'
    JOIN req r ON r.who = pe.id
   WHERE r.st = 'approved' OR pe.rel = 'self'
   ORDER BY r.f, 2, r.k;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.team_away(date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.team_away(date, date) TO acube_app;
COMMENT ON FUNCTION app.team_away(date, date) IS 'LVE-006 (IMP-384): who on the caller''s team (their manager, colleagues under that manager, their direct reports, themselves) is away or working from home in a window of up to 14 days. Approved requests, and the caller''s own pending ones; never the leave type or reason.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00239 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.team_away(date, date);
