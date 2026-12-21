-- +goose Up
-- Z-45b (KL-108): a scheduled announcement that comes out on its own now tells its audience, as one
-- published at once does (in the app always, by email when HR asked for it), less whoever last
-- edited it. The worker's job app.announcements_due_run walks every active company's scheduled posts
-- whose time has come and notifies each once; announcement_notices records that it was done. Posts
-- already out when this migration runs are recorded as notified, so nobody gets a late burst.
-- The audience query moves into app.audience_in(tenant, kind, id), which the bound
-- app.notification_audience now calls, so the worker and the API share one definition.
-- +goose StatementBegin
CREATE TABLE announcement_notices (
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  announcement_id uuid NOT NULL,
  notified_at     timestamptz NOT NULL DEFAULT now(),
  recipients      integer NOT NULL CHECK (recipients >= 0),
  PRIMARY KEY (tenant_id, announcement_id),
  FOREIGN KEY (tenant_id, announcement_id) REFERENCES announcements (tenant_id, id)
);
COMMENT ON TABLE announcement_notices IS 'A scheduled announcement whose audience was told when it came out (Z-45b, KL-108): once per post. Written only by app.announcements_due_run; no runtime grant.';
SELECT app.apply_tenant_policy('announcement_notices');
INSERT INTO announcement_notices (tenant_id, announcement_id, notified_at, recipients)
SELECT a.tenant_id, a.id, a.publish_at, 0 FROM announcements a
 WHERE a.status = 'scheduled' AND a.publish_at <= now();

CREATE FUNCTION app.audience_in(p_tenant uuid, p_kind text, p_id uuid) RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := p_tenant;
  v_out uuid[];
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'no company' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'everyone' THEN
    SELECT coalesce(array_agg(u.id ORDER BY u.id), '{}'::uuid[]) INTO v_out
      FROM public.users u WHERE u.tenant_id = v_tenant AND u.status = 'active';
  ELSIF p_kind = 'employees' THEN
    SELECT coalesce(array_agg(DISTINCT e.user_id ORDER BY e.user_id), '{}'::uuid[]) INTO v_out
      FROM public.employees e
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = v_tenant AND e.status NOT IN ('onboarding', 'exited');
  ELSIF p_kind IN ('branch', 'department') AND p_id IS NOT NULL THEN
    SELECT coalesce(array_agg(DISTINCT e.user_id ORDER BY e.user_id), '{}'::uuid[]) INTO v_out
      FROM public.employees e
      JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = v_tenant AND e.status NOT IN ('onboarding', 'exited')
       AND p.effective_from <= app.company_today(v_tenant)
       AND (p.effective_to IS NULL OR p.effective_to > app.company_today(v_tenant))
       AND ((p_kind = 'branch' AND p.branch_id = p_id) OR (p_kind = 'department' AND p.department_id = p_id));
  ELSE
    RAISE EXCEPTION 'unknown audience %', p_kind USING ERRCODE = '22023';
  END IF;
  RETURN v_out;
END
$$;
REVOKE ALL ON FUNCTION app.audience_in(uuid, text, uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION app.notification_audience(p_kind text, p_id uuid) RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'an audience needs a bound user' USING ERRCODE = '42501';
  END IF;
  RETURN app.audience_in(app.current_tenant_id(), p_kind, p_id);
END
$$;

CREATE FUNCTION app.announcements_due_run(p_now timestamptz) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r record; v_users uuid[]; v_n integer; v_posts integer := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give a time' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT a.tenant_id, a.id, a.audience_kind, coalesce(a.branch_id, a.department_id) AS target, a.email_requested, a.updated_by
      FROM public.announcements a
      JOIN public.tenants t ON t.id = a.tenant_id AND t.status = 'active'
     WHERE a.status = 'scheduled' AND a.publish_at <= p_now
       AND NOT EXISTS (SELECT 1 FROM public.announcement_notices x WHERE x.tenant_id = a.tenant_id AND x.announcement_id = a.id)
     ORDER BY a.publish_at, a.id
     FOR UPDATE OF a SKIP LOCKED
  LOOP
    v_users := ARRAY(SELECT u FROM unnest(app.audience_in(r.tenant_id, CASE r.audience_kind WHEN 'all' THEN 'everyone' ELSE r.audience_kind END, r.target)) u
                      WHERE u IS DISTINCT FROM r.updated_by);
    v_n := app.notify_in(r.tenant_id, 'announcement.published', v_users, NULL, '{}', r.email_requested);
    INSERT INTO public.announcement_notices (tenant_id, announcement_id, notified_at, recipients) VALUES (r.tenant_id, r.id, p_now, v_n);
    v_posts := v_posts + 1;
  END LOOP;
  RETURN v_posts;
END
$$;
REVOKE ALL ON FUNCTION app.announcements_due_run(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.announcements_due_run(timestamptz) TO acube_worker;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00147 Down is for local test databases only';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION app.notification_audience(p_kind text, p_id uuid) RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_out uuid[];
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'an audience needs a bound user' USING ERRCODE = '42501';
  END IF;
  IF p_kind = 'everyone' THEN
    SELECT coalesce(array_agg(u.id ORDER BY u.id), '{}'::uuid[]) INTO v_out
      FROM public.users u WHERE u.tenant_id = v_tenant AND u.status = 'active';
  ELSIF p_kind = 'employees' THEN
    SELECT coalesce(array_agg(DISTINCT e.user_id ORDER BY e.user_id), '{}'::uuid[]) INTO v_out
      FROM public.employees e
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = v_tenant AND e.status NOT IN ('onboarding', 'exited');
  ELSIF p_kind IN ('branch', 'department') AND p_id IS NOT NULL THEN
    SELECT coalesce(array_agg(DISTINCT e.user_id ORDER BY e.user_id), '{}'::uuid[]) INTO v_out
      FROM public.employees e
      JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = v_tenant AND e.status NOT IN ('onboarding', 'exited')
       AND p.effective_from <= app.company_today(v_tenant)
       AND (p.effective_to IS NULL OR p.effective_to > app.company_today(v_tenant))
       AND ((p_kind = 'branch' AND p.branch_id = p_id) OR (p_kind = 'department' AND p.department_id = p_id));
  ELSE
    RAISE EXCEPTION 'unknown audience %', p_kind USING ERRCODE = '22023';
  END IF;
  RETURN v_out;
END
$$;

DROP FUNCTION app.announcements_due_run(timestamptz);
DROP FUNCTION app.audience_in(uuid, text, uuid);
DROP TABLE announcement_notices;
-- +goose StatementEnd
