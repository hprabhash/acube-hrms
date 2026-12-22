-- +goose Up
-- Z-37c (owner decision D-27 (7), (8); KL-95 part): a maintenance log and refresh dates.
--   1. asset_maintenance: what was done to a device on a day (repair, service, upgrade, inspection or
--      other), with an optional vendor and cost. Entries are added, never changed or removed (no
--      UPDATE or DELETE grant): a mistake is corrected by a further entry. The log follows its
--      device's branch (app.asset_branch, 00192): asset viewers read and IT adds in the branches
--      their grant covers.
--   2. assets.refresh_on: when a device is due to be replaced, on or after its purchase. With the
--      warranty end it feeds the due report (listAssetDueDates), which the API answers.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 2.
ALTER TABLE assets ADD COLUMN refresh_on date,
  ADD CONSTRAINT assets_refresh_on_check CHECK (refresh_on IS NULL OR purchase_date IS NULL OR refresh_on >= purchase_date);
COMMENT ON COLUMN assets.refresh_on IS 'Z-37c (D-27 (8)): when the device is due to be replaced; with warranty_end it feeds the due report.';
GRANT INSERT (refresh_on), UPDATE (refresh_on) ON assets TO acube_app;
CREATE INDEX assets_due_idx ON assets (tenant_id, least(warranty_end, refresh_on)) WHERE status <> 'retired';

-- 1.
CREATE TABLE asset_maintenance (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  asset_id      uuid NOT NULL,
  performed_on  date NOT NULL CHECK (performed_on >= DATE '2000-01-01'),
  kind          text NOT NULL CHECK (kind IN ('repair', 'service', 'upgrade', 'inspection', 'other')),
  description   text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 1000),
  vendor        text CHECK (length(btrim(vendor)) BETWEEN 1 AND 120),
  cost          numeric(12, 2) CHECK (cost >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, asset_id) REFERENCES assets (tenant_id, id)
);
COMMENT ON TABLE asset_maintenance IS 'Z-37c (D-27 (7)): a device''s maintenance log; entries are added, never changed or removed.';
CREATE INDEX asset_maintenance_asset_idx ON asset_maintenance (tenant_id, asset_id, performed_on DESC);
SELECT app.apply_tenant_policy('asset_maintenance');
REVOKE ALL ON asset_maintenance FROM acube_app, acube_platform;
GRANT SELECT ON asset_maintenance TO acube_app;
GRANT INSERT (id, tenant_id, asset_id, performed_on, kind, description, vendor, cost) ON asset_maintenance TO acube_app;
CREATE POLICY asset_maintenance_select ON asset_maintenance AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_branch('assets.view', app.asset_branch(asset_id))
         OR app.bound_user_covers_branch('assets.manage', app.asset_branch(asset_id)));
CREATE POLICY asset_maintenance_insert ON asset_maintenance AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_branch('assets.manage', app.asset_branch(asset_id)));

INSERT INTO app.application_audit_actions (action) VALUES ('asset.maintenance_recorded');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00194 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'asset.maintenance_recorded';
DROP TABLE asset_maintenance;
DROP INDEX assets_due_idx;
ALTER TABLE assets DROP CONSTRAINT assets_refresh_on_check, DROP COLUMN refresh_on;
