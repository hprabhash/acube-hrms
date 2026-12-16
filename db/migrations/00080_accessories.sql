-- +goose Up
-- IMP-168 (owner decision 2026-12-16 item 16; BR-AST-001; AST-007, AST-005): accessories as
-- countable stock. The owner's answer: assets are custody only; loss or damage is recorded with
-- notes and handled by HR case by case, with no automatic deduction; accessories (mouse, headset,
-- charger) are tracked as countable stock items assigned to people; consumables are not tracked.
-- Nothing here touches payroll: no table, function or trigger below writes a pay item, a loan or a
-- deduction.
-- 1. asset_settings (area assets of the IMP-152 framework, period kind none: a change applies from
--    the company's today; the lock also covers accessory_categories): low_stock_level (2), an item with
--    this many or fewer in stock is flagged on the page, never refused (IMP-168 provisional default).
--    accessory_categories: the company's editable list, seeded with the owner's examples Mouse,
--    Headset and Charger. A category is hidden rather than deleted, so the items in it keep it.
--    IT (all-branch assets.manage) changes them; asset viewers read the settings; every bound user
--    of the company reads the category names (an employee's accessories carry theirs).
-- 2. accessory_items: an accessory by name in a category with the count in stock (0 or more). A new
--    item, or an item moved, goes into a shown category only.
-- 3. accessory_assignments: who holds how many of an item, issued and returned on which dates and by
--    whom (the database records the bound user). Issuing takes the quantity out of stock in the same
--    statement and is refused when fewer are in stock (the check on in_stock, under the item's row
--    lock, so concurrent issues never take stock below zero); a return closes the assignment once:
--    returned puts the quantity back in stock; damaged and lost do not, and need a note (AST-005).
--    Nobody issues to or returns for themselves. Employees read what they hold.

INSERT INTO app.application_audit_actions (action) VALUES
  ('accessory.created'), ('accessory.updated'), ('accessory.issued'), ('accessory.returned'), ('accessory.settings_updated');

-- 1.
CREATE TABLE asset_settings (
  tenant_id    uuid PRIMARY KEY REFERENCES tenants (id),
  low_stock_level smallint NOT NULL DEFAULT 2 CHECK (low_stock_level BETWEEN 0 AND 1000),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE asset_settings IS 'Per company: the accessories settings (IMP-168; owner decision 2026-12-16 item 16, BR-AST-001), area assets of the policy settings framework; the area''s lock also covers accessory_categories.';
COMMENT ON COLUMN asset_settings.low_stock_level IS 'An accessory with this many or fewer in stock is flagged as low on the page, never refused (2, IMP-168 provisional default).';
SELECT app.apply_tenant_policy('asset_settings');
CREATE TRIGGER asset_settings_updated_at BEFORE UPDATE ON asset_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER asset_settings_no_delete BEFORE DELETE ON asset_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

CREATE TABLE accessory_categories (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 60 AND name = btrim(name)),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
COMMENT ON TABLE accessory_categories IS 'A company''s accessory categories (IMP-168), seeded with the owner''s examples Mouse, Headset and Charger; hidden (active false) rather than deleted.';
COMMENT ON COLUMN accessory_categories.active IS 'Shown: new items may be added to it. A hidden category keeps its items.';
CREATE UNIQUE INDEX accessory_categories_name ON accessory_categories (tenant_id, lower(name));
SELECT app.apply_tenant_policy('accessory_categories');
CREATE TRIGGER accessory_categories_updated_at BEFORE UPDATE ON accessory_categories FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER accessory_categories_no_delete BEFORE DELETE ON accessory_categories FOR EACH ROW EXECUTE FUNCTION app.reject_change();

INSERT INTO asset_settings (tenant_id) SELECT id FROM tenants;
INSERT INTO accessory_categories (tenant_id, name)
SELECT t.id, c.name FROM tenants t CROSS JOIN (VALUES (1, 'Mouse'), (2, 'Headset'), (3, 'Charger')) c (n, name) ORDER BY t.id, c.n;

-- A new company's settings row and the owner's example categories.
-- +goose StatementBegin
CREATE FUNCTION app.add_asset_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.asset_settings (tenant_id) VALUES (NEW.id);
  INSERT INTO public.accessory_categories (tenant_id, name) VALUES (NEW.id, 'Mouse');
  INSERT INTO public.accessory_categories (tenant_id, name) VALUES (NEW.id, 'Headset');
  INSERT INTO public.accessory_categories (tenant_id, name) VALUES (NEW.id, 'Charger');
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_asset_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_asset_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_asset_settings();

REVOKE ALL ON asset_settings, accessory_categories FROM acube_app, acube_platform;
GRANT SELECT ON asset_settings, accessory_categories TO acube_app;
GRANT UPDATE (low_stock_level) ON asset_settings TO acube_app;
GRANT INSERT (tenant_id, name, active) ON accessory_categories TO acube_app;
GRANT UPDATE (name, active) ON accessory_categories TO acube_app;
CREATE POLICY asset_settings_select ON asset_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage'));
CREATE POLICY asset_settings_update ON asset_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage')) WITH CHECK (app.bound_user_all_scope('assets.manage'));
-- Category names are read by every bound user of the company (tenant isolation only); IT writes them.
CREATE POLICY accessory_categories_insert ON accessory_categories AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage'));
CREATE POLICY accessory_categories_update ON accessory_categories AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage')) WITH CHECK (app.bound_user_all_scope('assets.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('assets', 'Accessories', 'asset_settings', '{asset_settings,accessory_categories}', 'assets.manage', 'none', false,
   'Owner decision 2026-12-16 (item 16): accessories as countable stock; provisional default (BR-AST-001)', '/assets/accessories/settings', 15);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'assets', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'assets'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'assets') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON asset_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('assets');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON asset_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('assets');
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON accessory_categories
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('assets');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON accessory_categories
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('assets');

-- 2.
CREATE TABLE accessory_items (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  category_id uuid NOT NULL,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 120 AND name = btrim(name)),
  in_stock    integer NOT NULL DEFAULT 0 CHECK (in_stock BETWEEN 0 AND 100000),
  notes       text CHECK (length(notes) <= 1000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES accessory_categories (tenant_id, id)
);
COMMENT ON TABLE accessory_items IS 'An accessory kept as countable stock (IMP-168; owner decision 2026-12-16 item 16, AST-007): its name, category and how many are in stock. Never below zero.';
COMMENT ON COLUMN accessory_items.in_stock IS 'How many are in stock now: issuing takes from it and a return in usable condition puts back; IT corrects it after a count.';
CREATE UNIQUE INDEX accessory_items_name ON accessory_items (tenant_id, category_id, lower(name));
SELECT app.apply_tenant_policy('accessory_items');
CREATE TRIGGER accessory_items_updated_at BEFORE UPDATE ON accessory_items FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER accessory_items_no_delete BEFORE DELETE ON accessory_items FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- A new item, or an item moved to another category, goes into a shown category.
-- +goose StatementBegin
CREATE FUNCTION app.guard_accessory_item() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR NEW.category_id <> OLD.category_id)
     AND NOT EXISTS (SELECT 1 FROM public.accessory_categories c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.category_id AND c.active) THEN
    RAISE EXCEPTION 'accessory category % is hidden', NEW.category_id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.guard_accessory_item() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER accessory_items_guard BEFORE INSERT OR UPDATE ON accessory_items FOR EACH ROW EXECUTE FUNCTION app.guard_accessory_item();

-- 3.
CREATE TABLE accessory_assignments (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  item_id     uuid NOT NULL,
  employee_id uuid NOT NULL,
  quantity    smallint NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  issued_on   date NOT NULL,
  issued_by   uuid,
  returned_on date CHECK (returned_on >= issued_on),
  outcome     text CHECK (outcome IN ('returned', 'damaged', 'lost')),
  note        text CHECK (length(btrim(note)) BETWEEN 1 AND 1000),
  returned_by uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, item_id) REFERENCES accessory_items (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, issued_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, returned_by) REFERENCES users (tenant_id, id),
  CONSTRAINT accessory_assignments_closed CHECK ((returned_on IS NULL) = (outcome IS NULL)),
  CONSTRAINT accessory_assignments_loss_note CHECK (outcome IS NULL OR outcome = 'returned' OR note IS NOT NULL)
);
COMMENT ON TABLE accessory_assignments IS 'Who holds how many of an accessory (IMP-168, AST-007): issued and returned on which dates and by whom. Loss or damage is recorded with a note and handled by HR case by case; nothing is deducted from pay (owner decision 2026-12-16 item 16, AST-005).';
COMMENT ON COLUMN accessory_assignments.issued_by IS 'The user who issued it, set by the database (null for history written by the owner).';
COMMENT ON COLUMN accessory_assignments.outcome IS 'How it came back: returned (back in stock), damaged or lost (not back in stock; a note says what happened). Never a deduction.';
COMMENT ON COLUMN accessory_assignments.returned_by IS 'The user who recorded the return, set by the database.';
CREATE INDEX accessory_assignments_item_idx ON accessory_assignments (tenant_id, item_id, issued_on DESC);
CREATE INDEX accessory_assignments_employee_idx ON accessory_assignments (tenant_id, employee_id) WHERE returned_on IS NULL;
SELECT app.apply_tenant_policy('accessory_assignments');
CREATE TRIGGER accessory_assignments_updated_at BEFORE UPDATE ON accessory_assignments FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER accessory_assignments_no_delete BEFORE DELETE ON accessory_assignments FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- An issue opens unreturned and takes its quantity out of stock (refused when fewer are in stock:
-- the decrement waits on the item's row lock and re-checks, so two issues never both take the last
-- one); it keeps its item, holder, quantity and dates; a return closes it once, with who recorded
-- it, and puts the quantity back in stock only when it came back usable. Definer: the stock move is
-- the database's, whatever the caller's grants on the item row.
-- +goose StatementBegin
CREATE FUNCTION app.guard_accessory_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.returned_on IS NOT NULL OR NEW.outcome IS NOT NULL OR NEW.note IS NOT NULL OR NEW.returned_by IS NOT NULL THEN
      RAISE EXCEPTION 'an accessory is issued unreturned' USING ERRCODE = '23514';
    END IF;
    IF app.current_user_id() IS NOT NULL THEN
      NEW.issued_by := app.current_user_id();
    END IF;
    UPDATE public.accessory_items i SET in_stock = i.in_stock - NEW.quantity
     WHERE i.tenant_id = NEW.tenant_id AND i.id = NEW.item_id AND i.in_stock >= NEW.quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'fewer than % of accessory % in stock', NEW.quantity, NEW.item_id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.item_id <> OLD.item_id OR NEW.employee_id <> OLD.employee_id OR NEW.quantity <> OLD.quantity
     OR NEW.issued_on <> OLD.issued_on OR NEW.issued_by IS DISTINCT FROM OLD.issued_by THEN
    RAISE EXCEPTION 'accessory assignment % keeps what was issued', OLD.id USING ERRCODE = '23514';
  END IF;
  IF OLD.returned_on IS NOT NULL THEN
    IF NEW.returned_on IS DISTINCT FROM OLD.returned_on OR NEW.outcome IS DISTINCT FROM OLD.outcome OR NEW.note IS DISTINCT FROM OLD.note
       OR NEW.returned_by IS DISTINCT FROM OLD.returned_by THEN
      RAISE EXCEPTION 'accessory assignment % is already returned', OLD.id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.returned_on IS NULL THEN
    IF NEW.note IS DISTINCT FROM OLD.note OR NEW.returned_by IS NOT NULL THEN
      RAISE EXCEPTION 'accessory assignment % changes only by its return', OLD.id USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  NEW.returned_by := app.current_user_id();
  IF NEW.outcome = 'returned' THEN
    UPDATE public.accessory_items i SET in_stock = i.in_stock + OLD.quantity WHERE i.tenant_id = OLD.tenant_id AND i.id = OLD.item_id;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.guard_accessory_assignment() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER accessory_assignments_guard BEFORE INSERT OR UPDATE ON accessory_assignments FOR EACH ROW EXECUTE FUNCTION app.guard_accessory_assignment();

REVOKE ALL ON accessory_items, accessory_assignments FROM acube_app, acube_platform;
GRANT SELECT ON accessory_items, accessory_assignments TO acube_app;
GRANT INSERT (tenant_id, category_id, name, in_stock, notes) ON accessory_items TO acube_app;
GRANT UPDATE (category_id, name, in_stock, notes) ON accessory_items TO acube_app;
GRANT INSERT (tenant_id, item_id, employee_id, quantity, issued_on) ON accessory_assignments TO acube_app;
GRANT UPDATE (returned_on, outcome, note) ON accessory_assignments TO acube_app;

-- Items: asset viewers and IT (all branches) read them, a holder reads the items they hold or held;
-- only IT writes them.
CREATE POLICY accessory_items_select ON accessory_items AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage')
         OR EXISTS (SELECT 1 FROM public.accessory_assignments x WHERE x.tenant_id = accessory_items.tenant_id AND x.item_id = accessory_items.id
                       AND app.bound_user_is_employee(x.employee_id)));
CREATE POLICY accessory_items_insert ON accessory_items AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage'));
CREATE POLICY accessory_items_update ON accessory_items AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage')) WITH CHECK (app.bound_user_all_scope('assets.manage'));
-- Assignments: asset viewers and IT read them all, a holder reads their own; IT issues and records
-- returns, never for themselves.
CREATE POLICY accessory_assignments_select ON accessory_assignments AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage') OR app.bound_user_is_employee(employee_id));
CREATE POLICY accessory_assignments_insert ON accessory_assignments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY accessory_assignments_update ON accessory_assignments AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('assets.manage') AND NOT app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_all_scope('assets.manage') AND NOT app.bound_user_is_employee(employee_id));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00080 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- Together: the items' read policy names the assignments (a holder reads what they hold).
DROP TABLE accessory_assignments, accessory_items;
DROP FUNCTION app.guard_accessory_assignment();
DROP FUNCTION app.guard_accessory_item();
DROP TRIGGER a_policy_setting_lock ON accessory_categories;
DROP TRIGGER zz_policy_setting_version ON accessory_categories;
DROP TRIGGER a_policy_setting_lock ON asset_settings;
DROP TRIGGER zz_policy_setting_version ON asset_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'assets';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'assets';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'assets';
DROP TRIGGER tenants_asset_settings ON tenants;
DROP FUNCTION app.add_asset_settings();
DROP TABLE accessory_categories, asset_settings;
DELETE FROM app.application_audit_actions WHERE action LIKE 'accessory.%';
