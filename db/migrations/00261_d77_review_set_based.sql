-- +goose Up
-- Review of D-77 (2026-12-27), two read paths made set-based. Behaviour is unchanged; writes nothing.
-- 1. app.users_last_sign_in (00259): the latest web sign-in is taken per user first, and the users.view
--    scope (current_user_covers_user) is asked once a user, not once a session row.
-- 2. app.attendance_today_parts: today's work from home and full-day leave for the HR dashboard's
--    "Attendance today" (UX-A-034), counted in one statement over the people the bound user's
--    attendance.view grant covers (optionally one branch), instead of two definer calls a person.
--    People not employed on the day (joining later, or exited before it) are not counted. Work from home
--    is an approved request covering the day; on leave is approved leave covering the whole day (a half
--    at either end on the day is not counted) for someone who has not checked in and is not working
--    from home. Refused (ACB04) without a bound session holding attendance.view.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.users_last_sign_in(p_users uuid[]) RETURNS TABLE (user_id uuid, signed_in_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL OR NOT app.current_user_has_permission('users.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY SELECT g.user_id, g.at FROM (
                 SELECT s.user_id, max(s.created_at) AS at FROM public.sessions s
                  WHERE s.tenant_id = app.current_tenant_id() AND s.user_id = ANY (p_users)
                    AND s.purpose = 'web'
                  GROUP BY s.user_id) g
                WHERE app.current_user_covers_user('users.view', g.user_id);
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.attendance_today_parts(p_day date, p_branch uuid) RETURNS TABLE (work_from_home integer, on_leave integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL OR NOT app.current_user_has_permission('attendance.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY
  WITH emp AS MATERIALIZED (
    SELECT e.id FROM app.bound_user_covered_employees('attendance.view') c(id)
      JOIN public.employees e ON e.tenant_id = app.current_tenant_id() AND e.id = c.id
     WHERE e.joining_date <= p_day AND (e.exit_date IS NULL OR e.exit_date >= p_day)
       AND (p_branch IS NULL OR p_branch = (SELECT ep.branch_id FROM public.employee_positions ep
                                             WHERE ep.tenant_id = e.tenant_id AND ep.employee_id = e.id
                                               AND ep.effective_from <= p_day AND (ep.effective_to IS NULL OR ep.effective_to > p_day)
                                             ORDER BY ep.effective_from DESC LIMIT 1))),
  home AS (
    SELECT DISTINCT w.employee_id FROM public.work_from_home_requests w JOIN emp ON emp.id = w.employee_id
     WHERE w.tenant_id = app.current_tenant_id() AND w.status = 'approved' AND w.start_date <= p_day AND w.end_date >= p_day),
  away AS (
    SELECT DISTINCT l.employee_id FROM public.leave_requests l JOIN emp ON emp.id = l.employee_id
     WHERE l.tenant_id = app.current_tenant_id() AND l.status = 'approved' AND l.start_date <= p_day AND l.end_date >= p_day
       AND NOT (l.start_date = p_day AND l.start_half <> 'full') AND NOT (l.end_date = p_day AND l.end_half <> 'full')
       AND NOT EXISTS (SELECT 1 FROM home h WHERE h.employee_id = l.employee_id)
       AND NOT EXISTS (SELECT 1 FROM public.attendance_punches x WHERE x.tenant_id = l.tenant_id AND x.employee_id = l.employee_id
                        AND x.work_date = p_day AND x.direction = 'in'))
  SELECT (SELECT count(*) FROM home)::integer, (SELECT count(*) FROM away)::integer;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_today_parts(date, uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.attendance_today_parts(date, uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00261 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.attendance_today_parts(date, uuid);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.users_last_sign_in(p_users uuid[]) RETURNS TABLE (user_id uuid, signed_in_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL OR NOT app.current_user_has_permission('users.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY SELECT s.user_id, max(s.created_at) FROM public.sessions s
                WHERE s.tenant_id = app.current_tenant_id() AND s.user_id = ANY (p_users)
                  AND s.purpose = 'web'
                  AND app.current_user_covers_user('users.view', s.user_id)
                GROUP BY s.user_id;
END
$$;
-- +goose StatementEnd
