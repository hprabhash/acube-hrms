-- Migration 00051 (IMP-115, HR-013): announcements. HR publishes notices to everyone, a branch or
-- a department, with pinning, scheduling, archiving and read counts. The design (Announcements.dc.html)
-- leaves gaps; each is filled with the recommended default of IMPLEMENTATION_DECISIONS "IMP-115 and
-- IMP-116". No statutory or HR policy rule is involved. Delivery by notification and email waits for
-- the notification unit (KL-108): the email request is only stored.
--
-- 1. announcements.manage (tenant, admin-assignable, not sensitive): the hr role uses it and
--    org_admin may assign it; existing companies' system roles get the same.
-- 2. announcements: title (1 to 120 characters), plain-text body (1 to 5000), an audience (all, a
--    branch or a department of the company), pinned, email requested, and a status: draft,
--    scheduled (publish_at), published (published_at) or archived (archived_at, and the state it
--    was archived from, so restoring returns it there). A scheduled post is published once
--    publish_at has passed: app.announcement_state() computes it when the post is read, so no job
--    is needed. Only an all-branch holder of announcements.manage writes; a scheduled post needs a
--    future publish_at when it is set; a published post's content never changes; the version
--    counts changes; nothing is deleted. The guard trigger (permission and stamps) is named to
--    fire before the checks (triggers fire by name).
-- 3. announcement_reads: a user records only their own read, once, of a published post addressed
--    to them; managers read every read, others their own. Nothing is changed or deleted.
-- 4. Visibility: managers read every post; others read published posts addressed to everyone,
--    their employee's branch or their employee's department (app.bound_user_in_audience). A user
--    with no employee record sees only posts for everyone.
-- 5. app.announcement_audience_size(post): the active users the post is addressed to now (every
--    active user for everyone; otherwise those whose employee's current position is in the
--    branch or department), for managers only.
-- 6. Audit actions announcement.created, .updated, .published, .pinned, .unpinned, .archived,
--    .restored and .read.

-- +goose Up
-- Rule 1.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('announcements.manage', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'announcements.manage', 'use'), ('org_admin', 'announcements.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'announcements.manage'
ON CONFLICT DO NOTHING;

-- Rule 6.
INSERT INTO app.application_audit_actions (action) VALUES
  ('announcement.created'), ('announcement.updated'), ('announcement.published'), ('announcement.pinned'),
  ('announcement.unpinned'), ('announcement.archived'), ('announcement.restored'), ('announcement.read');

-- Rule 2.
CREATE TABLE announcements (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  title          text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  body           text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
  audience_kind  text NOT NULL CHECK (audience_kind IN ('all', 'branch', 'department')),
  branch_id      uuid,
  department_id  uuid,
  pinned         boolean NOT NULL DEFAULT false,
  email_requested boolean NOT NULL DEFAULT false,
  status         text NOT NULL CHECK (status IN ('draft', 'scheduled', 'published', 'archived')),
  publish_at     timestamptz,
  published_at   timestamptz,
  archived_at    timestamptz,
  archived_from  text CHECK (archived_from IN ('draft', 'scheduled', 'published')),
  created_by     uuid NOT NULL,
  updated_by     uuid NOT NULL,
  version        integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK ((audience_kind = 'branch') = (branch_id IS NOT NULL)),
  CHECK ((audience_kind = 'department') = (department_id IS NOT NULL)),
  CHECK (status <> 'scheduled' OR publish_at IS NOT NULL),
  CHECK (status <> 'published' OR published_at IS NOT NULL),
  CHECK ((status = 'archived') = (archived_at IS NOT NULL AND archived_from IS NOT NULL)),
  CHECK (archived_from IS DISTINCT FROM 'published' OR published_at IS NOT NULL OR publish_at IS NOT NULL)
);
COMMENT ON TABLE announcements IS 'A company announcement to everyone, a branch or a department: draft, scheduled, published or archived, pinned or not (IMP-115, HR-013).';
CREATE INDEX announcements_by_status ON announcements (tenant_id, status, publish_at);
SELECT app.apply_tenant_policy('announcements');

-- The state a post is in now: a scheduled post whose time has passed is published (rule 2).
-- +goose StatementBegin
CREATE FUNCTION app.announcement_state(p_status text, p_publish_at timestamptz) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_status = 'scheduled' AND p_publish_at <= now() THEN 'published' ELSE p_status END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.announcement_state(text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.announcement_state(text, timestamptz) TO acube_app;

-- Rule 4. The bound user is in the audience: everyone, or their employee's current branch or
-- department (definer: it reads employees and positions). False when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_in_audience(p_kind text, p_branch uuid, p_department uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_kind
    WHEN 'all' THEN true
    WHEN 'branch' THEN p_branch IS NOT NULL AND app.user_employee_branch(app.current_tenant_id(), app.current_user_id()) = p_branch
    WHEN 'department' THEN p_department IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.employees e
        JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
       WHERE e.tenant_id = app.current_tenant_id() AND e.user_id = app.current_user_id() AND p.department_id = p_department
         AND p.effective_from <= app.company_today(e.tenant_id)
         AND (p.effective_to IS NULL OR p.effective_to > app.company_today(e.tenant_id)))
    ELSE false END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_in_audience(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_in_audience(text, uuid, uuid) TO acube_app;

-- The guard: only an all-branch holder of announcements.manage writes; who and when are stamped,
-- never typed in; the identity and creation never change; each change counts a version. An owner
-- or maintenance connection binds nobody and may record history (seeds).
-- +goose StatementBegin
CREATE FUNCTION app.announcement_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NOT NULL AND NOT app.bound_user_all_scope('announcements.manage') THEN
    RAISE EXCEPTION 'only announcement managers for all branches write announcements' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    IF v_user IS NOT NULL THEN
      NEW.created_by := v_user; NEW.updated_by := v_user;
      NEW.created_at := now(); NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  IF v_user IS NOT NULL THEN
    NEW.updated_by := v_user;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- The checks, for a bound user: a post starts as a draft, scheduled for the future or published
-- now; it moves draft <-> scheduled, draft or scheduled -> published, any -> archived, and
-- archived back to the state it was archived from; a published (or archived) post's content and
-- schedule never change; an archived post is not pinned or unpinned. Times are stamped here.
-- +goose StatementBegin
CREATE FUNCTION app.announcement_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_old text;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds) may record history; the table's checks still hold
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('draft', 'scheduled', 'published') THEN
      RAISE EXCEPTION 'an announcement starts as a draft, scheduled or published' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'scheduled' AND NOT (NEW.publish_at > now()) THEN
      RAISE EXCEPTION 'a scheduled announcement needs a time in the future' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'published' THEN
      NEW.published_at := now(); NEW.publish_at := NULL;
    ELSE
      NEW.published_at := NULL;
    END IF;
    IF NEW.status = 'draft' THEN
      NEW.publish_at := NULL;
    END IF;
    NEW.archived_at := NULL; NEW.archived_from := NULL;
    RETURN NEW;
  END IF;

  v_old := app.announcement_state(OLD.status, OLD.publish_at);
  IF v_old IN ('published', 'archived') AND (NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.audience_kind IS DISTINCT FROM OLD.audience_kind OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.department_id IS DISTINCT FROM OLD.department_id OR NEW.email_requested IS DISTINCT FROM OLD.email_requested
       OR NEW.publish_at IS DISTINCT FROM OLD.publish_at) THEN
    RAISE EXCEPTION 'announcement % is %: its content does not change', OLD.id, v_old USING ERRCODE = '23514';
  END IF;
  IF v_old = 'archived' AND NEW.status = 'archived' AND NEW.pinned IS DISTINCT FROM OLD.pinned THEN
    RAISE EXCEPTION 'announcement % is archived', OLD.id USING ERRCODE = '23514';
  END IF;
  NEW.published_at := OLD.published_at; NEW.archived_at := OLD.archived_at; NEW.archived_from := OLD.archived_from;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    IF NEW.status = 'scheduled' AND v_old = 'scheduled' AND NEW.publish_at IS DISTINCT FROM OLD.publish_at AND NOT (NEW.publish_at > now()) THEN
      RAISE EXCEPTION 'a scheduled announcement needs a time in the future' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'archived' THEN
    NEW.archived_at := now(); NEW.archived_from := v_old;
    IF v_old = 'published' AND OLD.published_at IS NULL THEN
      NEW.published_at := OLD.publish_at;
    END IF;
  ELSIF OLD.status = 'archived' THEN
    IF NEW.status IS DISTINCT FROM OLD.archived_from THEN
      RAISE EXCEPTION 'announcement % goes back to %', OLD.id, OLD.archived_from USING ERRCODE = '23514';
    END IF;
    NEW.archived_at := NULL; NEW.archived_from := NULL;
  ELSIF v_old = 'draft' AND NEW.status IN ('scheduled', 'published')
        OR v_old = 'scheduled' AND NEW.status IN ('draft', 'published')
        OR v_old = 'published' AND OLD.status = 'scheduled' AND NEW.status = 'published' THEN
    IF NEW.status = 'scheduled' AND NOT (NEW.publish_at > now()) THEN
      RAISE EXCEPTION 'a scheduled announcement needs a time in the future' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'draft' THEN
      NEW.publish_at := NULL;
    END IF;
    IF NEW.status = 'published' THEN
      IF v_old = 'published' THEN
        NEW.published_at := OLD.publish_at; -- its time had passed: published then
      ELSE
        NEW.published_at := now(); NEW.publish_at := NULL;
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'announcement % cannot go from % to %', OLD.id, v_old, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.announcement_guard(), app.announcement_check() FROM PUBLIC;
-- The guard is named to fire before the checks (triggers fire by name), so permission is told
-- before state.
CREATE TRIGGER announcements_guard BEFORE INSERT OR UPDATE ON announcements FOR EACH ROW EXECUTE FUNCTION app.announcement_guard();
CREATE TRIGGER announcements_verify BEFORE INSERT OR UPDATE ON announcements FOR EACH ROW EXECUTE FUNCTION app.announcement_check();
CREATE TRIGGER announcements_no_delete BEFORE DELETE ON announcements FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER announcements_no_truncate BEFORE TRUNCATE ON announcements FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON announcements FROM acube_app;
GRANT SELECT ON announcements TO acube_app;
GRANT INSERT (id, tenant_id, title, body, audience_kind, branch_id, department_id, pinned, email_requested, status, publish_at),
  UPDATE (title, body, audience_kind, branch_id, department_id, pinned, email_requested, status, publish_at)
  ON announcements TO acube_app;
-- Rule 4 and the writers.
CREATE POLICY announcements_select ON announcements AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('announcements.manage')
         OR (app.announcement_state(status, publish_at) = 'published' AND app.bound_user_in_audience(audience_kind, branch_id, department_id)));
CREATE POLICY announcements_insert ON announcements AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('announcements.manage'));
CREATE POLICY announcements_update ON announcements AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('announcements.manage')) WITH CHECK (app.bound_user_all_scope('announcements.manage'));

-- Rule 3.
CREATE TABLE announcement_reads (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  announcement_id uuid NOT NULL,
  user_id         uuid NOT NULL,
  read_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, announcement_id, user_id),
  FOREIGN KEY (tenant_id, announcement_id) REFERENCES announcements (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE announcement_reads IS 'Who has read an announcement, and when (IMP-115, HR-013); once per user and post.';
SELECT app.apply_tenant_policy('announcement_reads');
CREATE TRIGGER announcement_reads_append_only BEFORE UPDATE OR DELETE ON announcement_reads FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER announcement_reads_no_truncate BEFORE TRUNCATE ON announcement_reads FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON announcement_reads FROM acube_app;
GRANT SELECT ON announcement_reads TO acube_app;
GRANT INSERT (tenant_id, announcement_id, user_id) ON announcement_reads TO acube_app;
CREATE POLICY announcement_reads_select ON announcement_reads AS RESTRICTIVE FOR SELECT TO acube_app
  USING (user_id = app.current_user_id() OR app.bound_user_all_scope('announcements.manage'));
-- The post is read under row security, so only one the caller can see qualifies; a manager sees
-- every post, so the audience and state are checked too.
CREATE POLICY announcement_reads_insert ON announcement_reads AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (user_id = app.current_user_id() AND EXISTS (
    SELECT 1 FROM announcements a
     WHERE a.tenant_id = announcement_reads.tenant_id AND a.id = announcement_reads.announcement_id
       AND app.announcement_state(a.status, a.publish_at) = 'published'
       AND app.bound_user_in_audience(a.audience_kind, a.branch_id, a.department_id)));

-- Rule 5. For announcement managers only; NULL for anyone else or another company's post.
-- +goose StatementBegin
CREATE FUNCTION app.announcement_audience_size(p_announcement uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN NOT app.bound_user_all_scope('announcements.manage') THEN NULL
    ELSE (SELECT CASE a.audience_kind
      WHEN 'all' THEN (SELECT count(*) FROM public.users u WHERE u.tenant_id = a.tenant_id AND u.status = 'active')
      ELSE (SELECT count(*) FROM public.users u
              JOIN public.employees e ON e.tenant_id = u.tenant_id AND e.user_id = u.id
              JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
             WHERE u.tenant_id = a.tenant_id AND u.status = 'active'
               AND p.effective_from <= app.company_today(a.tenant_id)
               AND (p.effective_to IS NULL OR p.effective_to > app.company_today(a.tenant_id))
               AND (a.audience_kind = 'branch' AND p.branch_id = a.branch_id
                    OR a.audience_kind = 'department' AND p.department_id = a.department_id)) END::integer
      FROM public.announcements a WHERE a.id = p_announcement AND a.tenant_id = app.current_tenant_id())
  END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.announcement_audience_size(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.announcement_audience_size(uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00051 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.announcement_audience_size(uuid);
DROP TABLE announcement_reads;
DROP TABLE announcements;
DROP FUNCTION app.announcement_check();
DROP FUNCTION app.announcement_guard();
DROP FUNCTION app.bound_user_in_audience(text, uuid, uuid);
DROP FUNCTION app.announcement_state(text, timestamptz);
DELETE FROM app.application_audit_actions WHERE action LIKE 'announcement.%';
DELETE FROM public.role_permissions WHERE permission_code = 'announcements.manage';
DELETE FROM app.default_role_permissions WHERE permission_code = 'announcements.manage';
DELETE FROM app.permission_codes WHERE code = 'announcements.manage';
