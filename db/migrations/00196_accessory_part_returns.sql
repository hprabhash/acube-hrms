-- +goose Up
-- Z-37e (KL-145): partial accessory returns.
--   accessory_part_returns: part of an issue comes back on a day, returned (back in stock), damaged
--   or lost (a note required, as for a full return; nothing is ever deducted from pay, AST-005).
--   A part is fewer than the person still holds; the last of them come back by closing the issue as
--   before (returnAccessory), which now puts back in stock only those still held, on or after the
--   last part's day. Parts are added, never changed or removed; who recorded one is set by the
--   database. Read and written as the issue is: asset viewers and IT for all branches read, IT
--   records, never for themselves; the holder reads their own.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

CREATE TABLE accessory_part_returns (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  assignment_id  uuid NOT NULL,
  quantity       smallint NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  returned_on    date NOT NULL,
  outcome        text NOT NULL CHECK (outcome IN ('returned', 'damaged', 'lost')),
  note           text CHECK (length(btrim(note)) BETWEEN 1 AND 1000),
  returned_by    uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES accessory_assignments (tenant_id, id),
  FOREIGN KEY (tenant_id, returned_by) REFERENCES users (tenant_id, id),
  CONSTRAINT accessory_part_returns_loss_note CHECK (outcome = 'returned' OR note IS NOT NULL)
);
COMMENT ON TABLE accessory_part_returns IS 'Z-37e (KL-145): part of an accessory issue that came back, damaged or was lost, before the issue closes. Never a deduction.';
CREATE INDEX accessory_part_returns_assignment_idx ON accessory_part_returns (tenant_id, assignment_id, returned_on);
SELECT app.apply_tenant_policy('accessory_part_returns');
REVOKE ALL ON accessory_part_returns FROM acube_app, acube_platform;
GRANT SELECT ON accessory_part_returns TO acube_app;
GRANT INSERT (tenant_id, assignment_id, quantity, returned_on, outcome, note) ON accessory_part_returns TO acube_app;
CREATE POLICY accessory_part_returns_select ON accessory_part_returns AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage')
         OR EXISTS (SELECT 1 FROM public.accessory_assignments x WHERE x.tenant_id = accessory_part_returns.tenant_id
                       AND x.id = accessory_part_returns.assignment_id AND app.bound_user_is_employee(x.employee_id)));
CREATE POLICY accessory_part_returns_insert ON accessory_part_returns AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('assets.manage'));

-- A part, under the item's and the issue's locks (the order an issue and a full return take): the
-- issue is open and not the recorder's own, the day is from the issue (and its last part) to any
-- later day the API allows, fewer than still held, and usable ones go back in stock.
-- +goose StatementBegin
CREATE FUNCTION app.guard_accessory_part_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_item uuid; v_employee uuid; v_quantity integer; v_issued date; v_closed boolean; v_parts integer; v_last date;
BEGIN
  SELECT x.item_id INTO v_item FROM public.accessory_assignments x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.assignment_id;
  PERFORM 1 FROM public.accessory_items i WHERE i.tenant_id = NEW.tenant_id AND i.id = v_item FOR UPDATE;
  SELECT x.employee_id, x.quantity, x.issued_on, x.returned_on IS NOT NULL INTO v_employee, v_quantity, v_issued, v_closed
    FROM public.accessory_assignments x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.assignment_id FOR UPDATE;
  IF app.current_user_id() IS NOT NULL AND app.bound_user_is_employee(v_employee) THEN
    RAISE EXCEPTION 'IT records returns of accessories it does not hold itself' USING ERRCODE = '42501';
  END IF;
  IF v_closed THEN
    RAISE EXCEPTION 'accessory assignment % is already returned', NEW.assignment_id USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(p.quantity), 0), max(p.returned_on) INTO v_parts, v_last
    FROM public.accessory_part_returns p WHERE p.tenant_id = NEW.tenant_id AND p.assignment_id = NEW.assignment_id;
  IF NEW.returned_on < v_issued OR NEW.returned_on < coalesce(v_last, v_issued) THEN
    RAISE EXCEPTION 'a part return is on or after the issue and its last part' USING ERRCODE = '23514';
  END IF;
  IF NEW.quantity >= v_quantity - v_parts THEN
    RAISE EXCEPTION 'a part return is fewer than the % still held', v_quantity - v_parts USING ERRCODE = '23514';
  END IF;
  NEW.returned_by := app.current_user_id();
  IF NEW.outcome = 'returned' THEN
    UPDATE public.accessory_items i SET in_stock = i.in_stock + NEW.quantity WHERE i.tenant_id = NEW.tenant_id AND i.id = v_item;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.guard_accessory_part_return() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER accessory_part_returns_guard BEFORE INSERT ON accessory_part_returns FOR EACH ROW EXECUTE FUNCTION app.guard_accessory_part_return();
CREATE TRIGGER accessory_part_returns_no_change BEFORE UPDATE OR DELETE ON accessory_part_returns FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- The full return, as in 00080, now minding the parts.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_accessory_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_parts integer; v_last date;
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
  -- Z-37e: the issue closes no earlier than its last part return, and only those still held come
  -- back with it.
  SELECT coalesce(sum(p.quantity), 0), max(p.returned_on) INTO v_parts, v_last
    FROM public.accessory_part_returns p WHERE p.tenant_id = OLD.tenant_id AND p.assignment_id = OLD.id;
  IF v_last IS NOT NULL AND NEW.returned_on < v_last THEN
    RAISE EXCEPTION 'accessory assignment % closes on or after its last part return', OLD.id USING ERRCODE = '23514';
  END IF;
  IF NEW.outcome = 'returned' THEN
    UPDATE public.accessory_items i SET in_stock = i.in_stock + OLD.quantity - v_parts WHERE i.tenant_id = OLD.tenant_id AND i.id = OLD.item_id;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00196 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_accessory_assignment() RETURNS trigger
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
DROP TABLE accessory_part_returns;
DROP FUNCTION app.guard_accessory_part_return();
