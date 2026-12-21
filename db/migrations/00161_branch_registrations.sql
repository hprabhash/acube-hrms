-- Migration 00161 (Z-28b; owner decision D-28 (4), 2026-12-20; KL-149): PT, LWF and Shops Act
-- registrations may be recorded per branch, and each branch's documents and PT register use its own;
-- PAN, TAN, GSTIN, EPF and ESI stay company-wide.
-- 1. organization_legal_details gains branch_registrations: a branch id to its PT, LWF and Shops Act
--    registrations, each null (the company's applies) or within the safe envelope of 00160. As a
--    column of the legal details it is versioned, audited, locked and snapshotted for a payroll run's
--    approval with the rest (area legal_details), so an issued payslip never changes. The API checks
--    that each branch is the company's and each number has the format in force (id_formats).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.branch_registrations_ok(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_typeof(p) = 'object'
     AND (SELECT count(*) FROM pg_catalog.jsonb_object_keys(p)) <= 500
     AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.jsonb_each(p) b
        WHERE b.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           OR pg_catalog.jsonb_typeof(b.value) <> 'object'
           OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_each(b.value) r
                       WHERE r.key NOT IN ('pt_registration', 'lwf_registration', 'shops_act_registration')
                          OR (pg_catalog.jsonb_typeof(r.value) <> 'null'
                              AND (pg_catalog.jsonb_typeof(r.value) <> 'string'
                                   OR (r.value #>> '{}') !~ '^[A-Z0-9][A-Z0-9/-]{0,39}$'))))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.branch_registrations_ok(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.branch_registrations_ok(jsonb) TO acube_app;
COMMENT ON FUNCTION app.branch_registrations_ok(jsonb) IS 'Whether a legal details branch_registrations value is well formed (Z-28b): an object of at most 500 branch ids, each to an object of pt_registration, lwf_registration and shops_act_registration, each null or within the registration envelope of 00160.';

ALTER TABLE organization_legal_details
  ADD COLUMN branch_registrations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT legal_details_branch_registrations CHECK (app.branch_registrations_ok(branch_registrations));
COMMENT ON COLUMN organization_legal_details.branch_registrations IS 'PT, LWF and Shops Act registrations by branch (Z-28b, D-28 (4)): a branch id to its registrations, each null for the company''s. Versioned with the legal details.';
GRANT UPDATE (branch_registrations) ON organization_legal_details TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00161 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE UPDATE (branch_registrations) ON organization_legal_details FROM acube_app;
ALTER TABLE organization_legal_details DROP COLUMN branch_registrations;
DROP FUNCTION app.branch_registrations_ok(jsonb);
