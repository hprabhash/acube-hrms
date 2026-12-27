-- +goose Up
-- UX-E-114, UX-E-118, UX-E-119 (owner decisions D-78 (9) and D-80 (12), 2026-12-27):
-- 1. asset_settings keeps the request SLAs, editable with the other asset settings (versioned by the
--    area's snapshot): 3 working days for repairs, 5 for replacements and new items, measured from
--    raised to closed. Returns have none.
-- 2. asset_requests.closed_at is when the request closed, stamped by the database when it moves to
--    closed (never set by the application). Requests closed before this migration take their last
--    change as the best record there is.
-- 3. A repair request may ask for a loaner (loaner_wanted, set when raised). IT hands over an in-stock
--    device as an ordinary custody of the requester (the custody rules apply) whose due_on is the
--    return-by date (so the due-back reminders of 00192 apply), and links that custody once; the
--    loaner is out until that custody is returned, and overdue after its due date.
INSERT INTO app.application_audit_actions (action) VALUES ('asset_request.loaner_given');

ALTER TABLE asset_settings
  ADD COLUMN repair_sla_days smallint NOT NULL DEFAULT 3 CONSTRAINT asset_settings_repair_sla_days_check CHECK (repair_sla_days BETWEEN 1 AND 60),
  ADD COLUMN replacement_sla_days smallint NOT NULL DEFAULT 5 CONSTRAINT asset_settings_replacement_sla_days_check CHECK (replacement_sla_days BETWEEN 1 AND 60);
COMMENT ON COLUMN asset_settings.repair_sla_days IS 'D-78 (9): working days a repair request should take from raised to closed (3).';
COMMENT ON COLUMN asset_settings.replacement_sla_days IS 'D-78 (9): working days a replacement or new-item request should take from raised to closed (5).';
GRANT UPDATE (repair_sla_days, replacement_sla_days) ON asset_settings TO acube_app;

ALTER TABLE asset_requests
  ADD COLUMN closed_at timestamptz,
  ADD COLUMN loaner_wanted boolean NOT NULL DEFAULT false,
  ADD COLUMN loaner_custody_id uuid;
UPDATE asset_requests SET closed_at = updated_at WHERE status = 'closed';
ALTER TABLE asset_requests
  ADD CONSTRAINT asset_requests_closed_at_check CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  ADD CONSTRAINT asset_requests_loaner_kind_check CHECK (NOT loaner_wanted OR kind = 'repair'),
  ADD CONSTRAINT asset_requests_loaner_wanted_check CHECK (loaner_custody_id IS NULL OR loaner_wanted),
  ADD CONSTRAINT asset_requests_loaner_custody_key UNIQUE (loaner_custody_id),
  ADD CONSTRAINT asset_requests_loaner_custody_fkey FOREIGN KEY (tenant_id, loaner_custody_id) REFERENCES asset_custody (tenant_id, id);
COMMENT ON COLUMN asset_requests.closed_at IS 'D-78 (9): when the request closed, stamped by the database; the SLA is measured to it.';
COMMENT ON COLUMN asset_requests.loaner_wanted IS 'D-80 (12): the requester asked for a loaner while the device is repaired (repairs only).';
COMMENT ON COLUMN asset_requests.loaner_custody_id IS 'D-80 (12): the custody of the loaner IT handed over, its due_on the return-by date; out until that custody is returned.';
CREATE INDEX asset_requests_loaner_idx ON asset_requests (tenant_id, loaner_custody_id) WHERE loaner_custody_id IS NOT NULL;
GRANT INSERT (loaner_wanted), UPDATE (loaner_custody_id) ON asset_requests TO acube_app;

-- 4. The SLAs and a request's last SLA day, for every bound user of the company: asset settings are
--    read by all-branch asset viewers only, yet the requester and branch IT see their requests' due
--    days. The day is the SLA's working days (the company's weekly offs left out) after the day the
--    request was raised, in the company's time zone; a return has none.
-- +goose StatementBegin
CREATE FUNCTION app.asset_request_slas() RETURNS TABLE (repair_days smallint, replacement_days smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.repair_sla_days, s.replacement_sla_days FROM public.asset_settings s
   WHERE s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.asset_request_slas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.asset_request_slas() TO acube_app;
COMMENT ON FUNCTION app.asset_request_slas() IS 'D-78 (9): the bound company''s asset request SLAs in working days, for any bound user.';

-- +goose StatementBegin
CREATE FUNCTION app.asset_request_due(p_kind text, p_raised timestamptz) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH c AS (
    SELECT CASE p_kind WHEN 'repair' THEN s.repair_sla_days WHEN 'return' THEN NULL ELSE s.replacement_sla_days END AS n,
           (p_raised AT TIME ZONE t.timezone)::date AS d0,
           coalesce(ls.weekly_off_days, '{6,7}'::smallint[]) AS offs
      FROM public.asset_settings s
      JOIN public.tenants t ON t.id = s.tenant_id
      LEFT JOIN public.leave_settings ls ON ls.tenant_id = s.tenant_id
     WHERE s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL)
  SELECT (SELECT g::date FROM generate_series(c.d0 + 1, c.d0 + 7 * c.n + 7, interval '1 day') g
           WHERE NOT extract(isodow FROM g)::smallint = ANY (c.offs) ORDER BY g OFFSET c.n - 1 LIMIT 1)
    FROM c WHERE c.n IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.asset_request_due(text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.asset_request_due(text, timestamptz) TO acube_app;
COMMENT ON FUNCTION app.asset_request_due(text, timestamptz) IS 'D-78 (9): a request''s last SLA day: the SLA''s working days after the day it was raised (company time zone, weekly offs left out); null for a return.';

-- +goose StatementBegin
CREATE FUNCTION app.asset_request_close_and_loaner() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_emp uuid;
  v_due date;
  v_back date;
BEGIN
  -- A row written closed (demo or migrated history; the application never inserts a status) keeps
  -- the close time given, else its last change.
  IF TG_OP = 'INSERT' THEN
    NEW.closed_at := CASE WHEN NEW.status = 'closed' THEN coalesce(NEW.closed_at, NEW.updated_at, now()) END;
  ELSIF NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' THEN
    NEW.closed_at := now();
  ELSE
    NEW.closed_at := OLD.closed_at;
  END IF;
  IF NEW.loaner_custody_id IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.loaner_custody_id END) THEN
    IF TG_OP = 'UPDATE' AND OLD.loaner_custody_id IS NOT NULL THEN
      RAISE EXCEPTION 'a loaner is linked once' USING ERRCODE = 'check_violation';
    END IF;
    SELECT c.employee_id, c.due_on, c.returned_on INTO v_emp, v_due, v_back
      FROM public.asset_custody c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.loaner_custody_id;
    IF v_emp IS DISTINCT FROM NEW.employee_id OR v_due IS NULL OR v_back IS NOT NULL THEN
      RAISE EXCEPTION 'a loaner is a device the requester holds, with a return-by date' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.asset_request_close_and_loaner() FROM PUBLIC;
CREATE TRIGGER asset_requests_close_and_loaner BEFORE INSERT OR UPDATE ON asset_requests FOR EACH ROW EXECUTE FUNCTION app.asset_request_close_and_loaner();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00267 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER asset_requests_close_and_loaner ON asset_requests;
DELETE FROM app.application_audit_actions WHERE action = 'asset_request.loaner_given';
DROP FUNCTION app.asset_request_close_and_loaner();
DROP FUNCTION app.asset_request_due(text, timestamptz);
DROP FUNCTION app.asset_request_slas();
ALTER TABLE asset_requests DROP COLUMN closed_at, DROP COLUMN loaner_wanted, DROP COLUMN loaner_custody_id;
ALTER TABLE asset_settings DROP COLUMN repair_sla_days, DROP COLUMN replacement_sla_days;
