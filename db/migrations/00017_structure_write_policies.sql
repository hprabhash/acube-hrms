-- S5/S8 migration 00017 (IMP-059): the database requires the operation's permission for
-- writes to organization structure, settings and holiday calendars, as it already does for
-- branches and employees. Restrictive policies for acube_app call
-- app.current_user_has_permission (which applies the 11.5 two-step rule); tenant isolation
-- stays with the existing tenant_isolation policy. Rows are deactivated, never deleted,
-- except holidays in a calendar. Settings rows are updated only.

-- +goose Up
REVOKE DELETE ON departments, designations, holiday_calendars FROM acube_app;
REVOKE INSERT, DELETE ON organization_settings FROM acube_app;

-- +goose StatementBegin
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('departments', 'organization.structure.manage', ARRAY['INSERT', 'UPDATE']),
      ('designations', 'organization.structure.manage', ARRAY['INSERT', 'UPDATE']),
      ('organization_settings', 'organization.settings.manage', ARRAY['UPDATE']),
      ('holiday_calendars', 'holidays.calendar.manage', ARRAY['INSERT', 'UPDATE']),
      ('holidays', 'holidays.calendar.manage', ARRAY['INSERT', 'UPDATE', 'DELETE'])) v(tbl, code, cmds)
  LOOP
    IF 'INSERT' = ANY (r.cmds) THEN
      EXECUTE format('CREATE POLICY write_permission_insert ON public.%I AS RESTRICTIVE FOR INSERT TO acube_app '
                     'WITH CHECK ((SELECT app.current_user_has_permission(%L)))', r.tbl, r.code);
    END IF;
    IF 'UPDATE' = ANY (r.cmds) THEN
      EXECUTE format('CREATE POLICY write_permission_update ON public.%I AS RESTRICTIVE FOR UPDATE TO acube_app '
                     'USING ((SELECT app.current_user_has_permission(%L))) WITH CHECK ((SELECT app.current_user_has_permission(%L)))',
                     r.tbl, r.code, r.code);
    END IF;
    IF 'DELETE' = ANY (r.cmds) THEN
      EXECUTE format('CREATE POLICY write_permission_delete ON public.%I AS RESTRICTIVE FOR DELETE TO acube_app '
                     'USING ((SELECT app.current_user_has_permission(%L)))', r.tbl, r.code);
    END IF;
  END LOOP;
END
$$;
-- +goose StatementEnd

-- A published calendar is read-only: its holidays are added, changed and removed only while
-- the calendar is a draft (HR-015), in the database as well as the API.
CREATE POLICY write_permission_draft_insert ON public.holidays AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = holiday_calendar_id AND c.status = 'draft'));
CREATE POLICY write_permission_draft_update ON public.holidays AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = holiday_calendar_id AND c.status = 'draft'))
  WITH CHECK (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = holiday_calendar_id AND c.status = 'draft'));
CREATE POLICY write_permission_draft_delete ON public.holidays AS RESTRICTIVE FOR DELETE TO acube_app
  USING (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = holiday_calendar_id AND c.status = 'draft'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00017 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename, policyname FROM pg_policies
            WHERE schemaname = 'public' AND policyname LIKE 'write_permission_%' LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END
$$;
-- +goose StatementEnd
GRANT DELETE ON departments, designations, holiday_calendars TO acube_app;
GRANT INSERT, DELETE ON organization_settings TO acube_app;
