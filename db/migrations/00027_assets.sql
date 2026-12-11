-- S13 migration 00027 (IMP-069): assets on provisional rules (BR-AST-001 option A, "track
-- custody only"; BR-APR-001 and X-27 open). IT keeps an inventory of devices and records who
-- holds each one: a custody record opens when IT hands a device over (date and condition),
-- the employee acknowledges it digitally, and it closes when the device comes back (date,
-- condition, and what happens to the device next). Employees ask IT for something (a new
-- item, a repair, a replacement or a return); IT moves each request through stages
-- (submitted → approved or rejected → with vendor → ready → closed) without an approval chain,
-- because none is approved (X-27). Recovery for loss or damage, licences, vendors,
-- maintenance tickets, the help desk and the refresh cycle wait for the asset policy.
-- Permission codes map onto the role matrix (docs/product/ROLE_PERMISSION_MATRIX.md):
-- assets.view (rows "Assets: own and requests" V for hr, and "Asset inventory" V a) and
-- assets.manage (row "Asset inventory, custody, maintenance", V C E a): it_admin uses both,
-- hr uses assets.view, org_admin may assign both (matrix 5a). All-branch scope only: the
-- matrix gives IT "a" (all records). Existing companies' system roles get the same.

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('assets.view', 'tenant', 'admin_assignable', false),
  ('assets.manage', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('it_admin', 'assets.view', 'use'), ('it_admin', 'assets.manage', 'use'), ('hr', 'assets.view', 'use'),
  ('org_admin', 'assets.view', 'may_assign'), ('org_admin', 'assets.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code IN ('assets.view', 'assets.manage')
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES
  ('asset.created'), ('asset.updated'), ('asset.assigned'), ('asset.returned'), ('asset.acknowledged'),
  ('asset_request.created'), ('asset_request.cancelled'), ('asset_request.advanced');

CREATE TABLE assets (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  tag            text NOT NULL CHECK (tag ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  category       text NOT NULL CHECK (category IN ('laptop', 'desktop', 'monitor', 'phone', 'tablet', 'accessory', 'other')),
  name           text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  serial_number  text CHECK (length(btrim(serial_number)) BETWEEN 1 AND 60),
  purchase_date  date,
  purchase_value numeric(12, 2) CHECK (purchase_value >= 0),
  vendor         text CHECK (length(btrim(vendor)) BETWEEN 1 AND 120),
  warranty_end   date CHECK (warranty_end IS NULL OR purchase_date IS NULL OR warranty_end >= purchase_date),
  status         text NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'assigned', 'in_repair', 'retired')),
  notes          text CHECK (length(notes) <= 1000),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, tag)
);
COMMENT ON TABLE assets IS 'A device or item IT tracks (IMP-069).';
CREATE INDEX assets_status_idx ON assets (tenant_id, status, tag);
SELECT app.apply_tenant_policy('assets');
CREATE TRIGGER assets_updated_at BEFORE UPDATE ON assets FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE asset_custody (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  asset_id         uuid NOT NULL,
  employee_id      uuid NOT NULL,
  assigned_on      date NOT NULL,
  condition_out    text NOT NULL CHECK (condition_out IN ('new', 'good', 'fair', 'damaged')),
  acknowledged_at  timestamptz,
  returned_on      date CHECK (returned_on >= assigned_on),
  condition_in     text CHECK (condition_in IN ('good', 'fair', 'damaged', 'lost')),
  return_note      text CHECK (length(return_note) <= 1000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, asset_id) REFERENCES assets (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  CHECK ((returned_on IS NULL) = (condition_in IS NULL))
);
COMMENT ON TABLE asset_custody IS 'Who holds an asset, from handover to return, with the holder''s acknowledgement (IMP-069).';
CREATE UNIQUE INDEX asset_custody_open_idx ON asset_custody (tenant_id, asset_id) WHERE returned_on IS NULL;
CREATE INDEX asset_custody_employee_idx ON asset_custody (tenant_id, employee_id, assigned_on DESC);
SELECT app.apply_tenant_policy('asset_custody');
CREATE TRIGGER asset_custody_updated_at BEFORE UPDATE ON asset_custody FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE asset_requests (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  employee_id     uuid NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('new_item', 'repair', 'replacement', 'return')),
  asset_id        uuid,
  details         text NOT NULL CHECK (length(btrim(details)) BETWEEN 1 AND 1000),
  urgency         text NOT NULL DEFAULT 'normal' CHECK (urgency IN ('low', 'normal', 'high')),
  status          text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected', 'with_vendor', 'ready', 'closed', 'cancelled')),
  resolution_note text CHECK (length(resolution_note) <= 1000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, asset_id) REFERENCES assets (tenant_id, id),
  CHECK ((kind = 'new_item') = (asset_id IS NULL)),
  CHECK (status <> 'rejected' OR resolution_note IS NOT NULL)
);
COMMENT ON TABLE asset_requests IS 'An employee''s request to IT, moved through stages by IT (IMP-069; no approval chain, X-27).';
CREATE INDEX asset_requests_status_idx ON asset_requests (tenant_id, status, created_at DESC);
CREATE INDEX asset_requests_employee_idx ON asset_requests (tenant_id, employee_id, created_at DESC);
SELECT app.apply_tenant_policy('asset_requests');
CREATE TRIGGER asset_requests_updated_at BEFORE UPDATE ON asset_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Custody opens only for a device in stock; it keeps its asset, holder and handover; the
-- holder acknowledges once, with the database's time; a return happens once, and an
-- acknowledgement never moves. Only the holder acknowledges, and only IT records a return
-- (for a bound user; an unbound owner connection may write demo or migrated history).
-- Invoker: IT reads the asset under assets.manage.
-- +goose StatementBegin
CREATE FUNCTION app.guard_asset_custody() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd
CREATE TRIGGER asset_custody_guard BEFORE INSERT OR UPDATE ON asset_custody FOR EACH ROW EXECUTE FUNCTION app.guard_asset_custody();

-- A request keeps its requester, kind, device and details; its stages move forward only:
-- submitted → approved, rejected or cancelled; approved → with_vendor, ready or closed;
-- with_vendor → ready; ready → closed. Rejected, closed and cancelled are final.
-- +goose StatementBegin
CREATE FUNCTION app.guard_asset_request() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.employee_id <> OLD.employee_id OR NEW.kind <> OLD.kind OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
     OR NEW.details <> OLD.details OR NEW.urgency <> OLD.urgency THEN
    RAISE EXCEPTION 'asset request % keeps what was asked', OLD.id USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected', 'cancelled'))
       OR (OLD.status = 'approved' AND NEW.status IN ('with_vendor', 'ready', 'closed'))
       OR (OLD.status = 'with_vendor' AND NEW.status = 'ready')
       OR (OLD.status = 'ready' AND NEW.status = 'closed')) THEN
    RAISE EXCEPTION 'asset request % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status AND NEW.resolution_note IS DISTINCT FROM OLD.resolution_note THEN
    RAISE EXCEPTION 'asset request % changes its note only with its stage', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER asset_requests_guard BEFORE UPDATE ON asset_requests FOR EACH ROW EXECUTE FUNCTION app.guard_asset_request();
REVOKE EXECUTE ON FUNCTION app.guard_asset_custody(), app.guard_asset_request() FROM PUBLIC;

REVOKE INSERT, UPDATE, DELETE ON assets, asset_custody, asset_requests FROM acube_app;
GRANT SELECT ON assets, asset_custody, asset_requests TO acube_app;
GRANT INSERT (id, tenant_id, tag, category, name, serial_number, purchase_date, purchase_value, vendor, warranty_end, notes) ON assets TO acube_app;
GRANT UPDATE (tag, category, name, serial_number, purchase_date, purchase_value, vendor, warranty_end, status, notes) ON assets TO acube_app;
GRANT INSERT (id, tenant_id, asset_id, employee_id, assigned_on, condition_out) ON asset_custody TO acube_app;
GRANT UPDATE (acknowledged_at, returned_on, condition_in, return_note) ON asset_custody TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, kind, asset_id, details, urgency) ON asset_requests TO acube_app;
GRANT UPDATE (status, resolution_note) ON asset_requests TO acube_app;

-- Assets: assets.view or assets.manage holders (all branches) read the inventory; holders see
-- the devices they hold or held; only assets.manage writes it.
CREATE POLICY assets_select ON assets AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage')
         OR EXISTS (SELECT 1 FROM public.asset_custody c WHERE c.tenant_id = assets.tenant_id AND c.asset_id = assets.id
                       AND app.bound_user_is_employee(c.employee_id)));
CREATE POLICY assets_insert ON assets AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage'));
CREATE POLICY assets_update ON assets AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage')) WITH CHECK (app.bound_user_all_scope('assets.manage'));

-- Custody: IT reads and writes; the holder reads their own and acknowledges it (only that).
CREATE POLICY asset_custody_select ON asset_custody AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id));
CREATE POLICY asset_custody_insert ON asset_custody AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY asset_custody_update ON asset_custody AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id));

-- Requests: the requester reads, asks and cancels their own; IT reads and moves them all.
CREATE POLICY asset_requests_select ON asset_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id));
-- A request names only a device the requester holds now (CL-S13-1 #2); custody rows the
-- requester holds are visible to them, so the check reads them under row security.
CREATE POLICY asset_requests_insert ON asset_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) AND status = 'submitted'
              AND (asset_id IS NULL OR EXISTS (SELECT 1 FROM asset_custody c
                    WHERE c.tenant_id = asset_requests.tenant_id AND c.asset_id = asset_requests.asset_id
                      AND c.employee_id = asset_requests.employee_id AND c.returned_on IS NULL)));
CREATE POLICY asset_requests_update ON asset_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id))
  WITH CHECK ((app.bound_user_all_scope('assets.manage') AND NOT app.bound_user_is_employee(employee_id))
              OR (app.bound_user_is_employee(employee_id) AND status = 'cancelled'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00027 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE asset_requests, asset_custody, assets;
DROP FUNCTION app.guard_asset_request();
DROP FUNCTION app.guard_asset_custody();
DELETE FROM app.application_audit_actions WHERE action LIKE 'asset.%' OR action LIKE 'asset\_request.%';
DELETE FROM public.role_permissions WHERE permission_code IN ('assets.view', 'assets.manage');
DELETE FROM app.default_role_permissions WHERE permission_code IN ('assets.view', 'assets.manage');
DELETE FROM app.permission_codes WHERE code IN ('assets.view', 'assets.manage');
