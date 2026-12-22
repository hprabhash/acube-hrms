-- +goose Up
-- Z-37a (owner decision D-27 (1), (2), (4), (5); KL-95 part): assets by branch, one-step transfers,
-- due-back notices and the manager's view.
--   1. assets.branch_id: an asset may belong to a branch. assets.view and assets.manage now work in
--      the branches a grant covers (they were all-branch only); an asset without a branch stays
--      with all-branch holders. Custody follows its asset's branch (app.asset_branch, a definer, so
--      the custody policies never read assets under row security); requests to IT follow the
--      requester's branch. Accessories stay company-wide (KL-145, one stock count a company).
--   2. A manager reads the devices their direct reports hold now, and their custody (D-01; matrix
--      "V t"), never writing either.
--   3. asset_custody.due_on: a date the device is due back, set by IT; app.asset_returns_due_run
--      (the worker, daily) tells the holder once when the day comes (asset.return_due). The API
--      tells the previous holder of a transfer (asset.transferred) and the new one (asset.assigned).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE assets ADD COLUMN branch_id uuid,
  ADD CONSTRAINT assets_branch_fkey FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id);
CREATE INDEX assets_branch_idx ON assets (tenant_id, branch_id);
COMMENT ON COLUMN assets.branch_id IS 'The branch that keeps the asset (Z-37a, D-27 (1)); null: kept by all-branch IT only.';
GRANT INSERT (branch_id), UPDATE (branch_id) ON assets TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.asset_branch(p_asset uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.branch_id FROM public.assets a WHERE a.tenant_id = app.current_tenant_id() AND a.id = p_asset
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.asset_branch(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.asset_branch(uuid) TO acube_app;
COMMENT ON FUNCTION app.asset_branch(uuid) IS 'An asset''s branch for the custody policies (Z-37a), read past row security; the caller''s company only.';

DROP POLICY assets_select ON assets;
DROP POLICY assets_insert ON assets;
DROP POLICY assets_update ON assets;
CREATE POLICY assets_select ON assets AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_branch('assets.view', branch_id) OR app.bound_user_covers_branch('assets.manage', branch_id)
         OR EXISTS (SELECT 1 FROM public.asset_custody c WHERE c.tenant_id = assets.tenant_id AND c.asset_id = assets.id
                       AND (app.bound_user_is_employee(c.employee_id)
                            OR (c.returned_on IS NULL AND app.bound_user_manages_employee(c.employee_id)))));
CREATE POLICY assets_insert ON assets AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_branch('assets.manage', branch_id));
CREATE POLICY assets_update ON assets AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_branch('assets.manage', branch_id)) WITH CHECK (app.bound_user_covers_branch('assets.manage', branch_id));

DROP POLICY asset_custody_select ON asset_custody;
DROP POLICY asset_custody_insert ON asset_custody;
DROP POLICY asset_custody_update ON asset_custody;
CREATE POLICY asset_custody_select ON asset_custody AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_branch('assets.view', app.asset_branch(asset_id)) OR app.bound_user_covers_branch('assets.manage', app.asset_branch(asset_id))
         OR app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id));
CREATE POLICY asset_custody_insert ON asset_custody AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_branch('assets.manage', app.asset_branch(asset_id)) AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY asset_custody_update ON asset_custody AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_branch('assets.manage', app.asset_branch(asset_id)) OR app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_covers_branch('assets.manage', app.asset_branch(asset_id)) OR app.bound_user_is_employee(employee_id));

DROP POLICY asset_requests_select ON asset_requests;
DROP POLICY asset_requests_update ON asset_requests;
CREATE POLICY asset_requests_select ON asset_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('assets.view', employee_id) OR app.bound_user_covers_employee('assets.manage', employee_id)
         OR app.bound_user_is_employee(employee_id));
CREATE POLICY asset_requests_update ON asset_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('assets.manage', employee_id) OR app.bound_user_is_employee(employee_id))
  WITH CHECK ((app.bound_user_covers_employee('assets.manage', employee_id) AND NOT app.bound_user_is_employee(employee_id))
              OR (app.bound_user_is_employee(employee_id) AND status = 'cancelled'));

-- 3.
ALTER TABLE asset_custody ADD COLUMN due_on date, ADD COLUMN due_notified_on date,
  ADD CONSTRAINT asset_custody_due_check CHECK (due_on IS NULL OR due_on >= assigned_on);
COMMENT ON COLUMN asset_custody.due_on IS 'When the device is due back (Z-37a, D-27 (4)); set by IT.';
COMMENT ON COLUMN asset_custody.due_notified_on IS 'When app.asset_returns_due_run told the holder; once per handover.';
GRANT INSERT (due_on), UPDATE (due_on) ON asset_custody TO acube_app;

-- The guard as 00027 wrote it, with IT's reach now the asset's branch and the due date IT's alone.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_asset_custody()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.returned_on IS NOT NULL OR NEW.acknowledged_at IS NOT NULL THEN
      RAISE EXCEPTION 'custody opens unreturned and unacknowledged' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.asset_id AND a.status = 'in_stock') THEN
      RAISE EXCEPTION 'asset % is not in stock', NEW.asset_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.asset_id <> OLD.asset_id OR NEW.employee_id <> OLD.employee_id OR NEW.assigned_on <> OLD.assigned_on
     OR NEW.condition_out <> OLD.condition_out THEN
    RAISE EXCEPTION 'custody % keeps its asset, holder and handover', OLD.id USING ERRCODE = '23514';
  END IF;
  IF OLD.acknowledged_at IS NOT NULL AND NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at THEN
    RAISE EXCEPTION 'custody % is already acknowledged', OLD.id USING ERRCODE = '23514';
  END IF;
  -- Who may act is checked for a bound user (every application request). An owner or
  -- maintenance connection binds nobody, already bypasses row security, and may record history.
  IF app.current_user_id() IS NOT NULL AND NOT app.bound_user_covers_branch('assets.manage', app.asset_branch(NEW.asset_id)) AND (NEW.returned_on IS DISTINCT FROM OLD.returned_on OR NEW.due_on IS DISTINCT FROM OLD.due_on
       OR NEW.condition_in IS DISTINCT FROM OLD.condition_in OR NEW.return_note IS DISTINCT FROM OLD.return_note) THEN
    RAISE EXCEPTION 'only IT records a return' USING ERRCODE = '42501';
  END IF;
  IF OLD.acknowledged_at IS NULL AND NEW.acknowledged_at IS NOT NULL THEN
    IF app.current_user_id() IS NOT NULL THEN
      IF NOT app.bound_user_is_employee(OLD.employee_id) THEN
        RAISE EXCEPTION 'only the holder acknowledges custody %', OLD.id USING ERRCODE = '42501';
      END IF;
      IF OLD.returned_on IS NOT NULL THEN
        RAISE EXCEPTION 'custody % is closed', OLD.id USING ERRCODE = '23514';
      END IF;
      NEW.acknowledged_at := now();
    END IF;
  END IF;
  IF OLD.returned_on IS NOT NULL AND (NEW.returned_on IS DISTINCT FROM OLD.returned_on OR NEW.condition_in IS DISTINCT FROM OLD.condition_in
                                      OR NEW.return_note IS DISTINCT FROM OLD.return_note) THEN
    RAISE EXCEPTION 'custody % is already returned', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.asset_returns_due_run(p_today date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r record; v_sent integer := 0;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT c.tenant_id, c.id, c.employee_id, c.due_on
      FROM public.asset_custody c
      JOIN public.tenants t ON t.id = c.tenant_id AND t.status = 'active'
     WHERE c.returned_on IS NULL AND c.due_on <= p_today AND c.due_notified_on IS NULL
     ORDER BY c.tenant_id, c.due_on, c.id
     FOR UPDATE OF c SKIP LOCKED
  LOOP
    PERFORM app.notify_in(r.tenant_id, 'asset.return_due', NULL, ARRAY[r.employee_id], jsonb_build_object('date', to_char(r.due_on, 'FMDD Mon YYYY')), true);
    UPDATE public.asset_custody SET due_notified_on = p_today WHERE tenant_id = r.tenant_id AND id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.asset_returns_due_run(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.asset_returns_due_run(date) TO acube_worker;

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (87, 'asset.transferred', 'system', 'An asset you held was transferred', '/me/assets', true, false, 'Assets & help desk', 'Asset transferred',
     'To the previous holder when IT transfers an asset straight to someone else', 'An asset you held was transferred', 'Hi {first_name}, an asset you held at {company} has been transferred to a colleague.'),
  (88, 'asset.return_due', 'system', 'An asset is due back on {date}', '/me/assets', true, false, 'Assets & help desk', 'Asset due back',
     'To the holder on the day a device is due back to IT', 'An asset is due back', 'Hi {first_name}, an asset you hold at {company} is due back to IT.');
INSERT INTO app.application_audit_actions (action) VALUES ('asset.transferred');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00192 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'asset.transferred';
DELETE FROM app.notification_types WHERE notification_type IN ('asset.transferred', 'asset.return_due');
DROP FUNCTION app.asset_returns_due_run(date);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_asset_custody()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.returned_on IS NOT NULL OR NEW.acknowledged_at IS NOT NULL THEN
      RAISE EXCEPTION 'custody opens unreturned and unacknowledged' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.asset_id AND a.status = 'in_stock') THEN
      RAISE EXCEPTION 'asset % is not in stock', NEW.asset_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.asset_id <> OLD.asset_id OR NEW.employee_id <> OLD.employee_id OR NEW.assigned_on <> OLD.assigned_on
     OR NEW.condition_out <> OLD.condition_out THEN
    RAISE EXCEPTION 'custody % keeps its asset, holder and handover', OLD.id USING ERRCODE = '23514';
  END IF;
  IF OLD.acknowledged_at IS NOT NULL AND NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at THEN
    RAISE EXCEPTION 'custody % is already acknowledged', OLD.id USING ERRCODE = '23514';
  END IF;
  -- Who may act is checked for a bound user (every application request). An owner or
  -- maintenance connection binds nobody, already bypasses row security, and may record history.
  IF app.current_user_id() IS NOT NULL AND NOT app.bound_user_all_scope('assets.manage') AND (NEW.returned_on IS DISTINCT FROM OLD.returned_on
       OR NEW.condition_in IS DISTINCT FROM OLD.condition_in OR NEW.return_note IS DISTINCT FROM OLD.return_note) THEN
    RAISE EXCEPTION 'only IT records a return' USING ERRCODE = '42501';
  END IF;
  IF OLD.acknowledged_at IS NULL AND NEW.acknowledged_at IS NOT NULL THEN
    IF app.current_user_id() IS NOT NULL THEN
      IF NOT app.bound_user_is_employee(OLD.employee_id) THEN
        RAISE EXCEPTION 'only the holder acknowledges custody %', OLD.id USING ERRCODE = '42501';
      END IF;
      IF OLD.returned_on IS NOT NULL THEN
        RAISE EXCEPTION 'custody % is closed', OLD.id USING ERRCODE = '23514';
      END IF;
      NEW.acknowledged_at := now();
    END IF;
  END IF;
  IF OLD.returned_on IS NOT NULL AND (NEW.returned_on IS DISTINCT FROM OLD.returned_on OR NEW.condition_in IS DISTINCT FROM OLD.condition_in
                                      OR NEW.return_note IS DISTINCT FROM OLD.return_note) THEN
    RAISE EXCEPTION 'custody % is already returned', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$function$;
-- +goose StatementEnd
ALTER TABLE asset_custody DROP CONSTRAINT asset_custody_due_check, DROP COLUMN due_notified_on, DROP COLUMN due_on;
DROP POLICY asset_requests_select ON asset_requests;
DROP POLICY asset_requests_update ON asset_requests;
CREATE POLICY asset_requests_select ON asset_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id));
CREATE POLICY asset_requests_update ON asset_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id))
  WITH CHECK ((app.bound_user_all_scope('assets.manage') AND NOT app.bound_user_is_employee(employee_id))
              OR (app.bound_user_is_employee(employee_id) AND status = 'cancelled'));
DROP POLICY asset_custody_select ON asset_custody;
DROP POLICY asset_custody_insert ON asset_custody;
DROP POLICY asset_custody_update ON asset_custody;
CREATE POLICY asset_custody_select ON asset_custody AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id));
CREATE POLICY asset_custody_insert ON asset_custody AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY asset_custody_update ON asset_custody AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id));
DROP POLICY assets_select ON assets;
DROP POLICY assets_insert ON assets;
DROP POLICY assets_update ON assets;
CREATE POLICY assets_select ON assets AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage')
         OR EXISTS (SELECT 1 FROM public.asset_custody c WHERE c.tenant_id = assets.tenant_id AND c.asset_id = assets.id
                       AND app.bound_user_is_employee(c.employee_id)));
CREATE POLICY assets_insert ON assets AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage'));
CREATE POLICY assets_update ON assets AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage')) WITH CHECK (app.bound_user_all_scope('assets.manage'));
DROP FUNCTION app.asset_branch(uuid);
DROP INDEX assets_branch_idx;
ALTER TABLE assets DROP CONSTRAINT assets_branch_fkey, DROP COLUMN branch_id;
