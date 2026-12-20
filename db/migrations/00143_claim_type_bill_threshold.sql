-- Z-26c (KL-144; owner decision D-18 (3), 2026-12-20): a bill threshold per claim type, falling
-- back to the company-wide one (Rs 500 by default). claim_types.bill_threshold (null: the company's),
-- set by the settings holder; the database's upload guard (00079) takes the type's first.

-- +goose Up
ALTER TABLE claim_types ADD COLUMN bill_threshold numeric(12, 2) CHECK (bill_threshold >= 0 AND bill_threshold <= 1000000);
COMMENT ON COLUMN claim_types.bill_threshold IS 'Above this amount a claim of the type needs an uploaded bill (Z-26c, D-18 (3)); null: the company''s claim_settings.bill_threshold.';
GRANT INSERT (bill_threshold), UPDATE (bill_threshold) ON claim_types TO acube_app;

-- As 00079 made it, with the type's own threshold first.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reimbursement_claim_settings_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v jsonb := app.claim_rules_of(NEW.tenant_id, app.company_today(NEW.tenant_id));
  v_group text;
  v_approver uuid;
  v_bills integer;
  v_threshold numeric;
BEGIN
  NEW.settings_version := (v->>'version')::integer;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound claims are checked below
  END IF;
  IF v IS NULL THEN
    RAISE EXCEPTION 'the company has no claim settings' USING ERRCODE = '23514';
  END IF;
  SELECT ct.claim_group, ct.bill_threshold INTO v_group, v_threshold FROM public.claim_types ct WHERE ct.tenant_id = NEW.tenant_id AND ct.id = NEW.claim_type_id;
  -- Z-26c (D-18 (3)): the type's own bill threshold, else the company's.
  v_threshold := coalesce(v_threshold, (v->>'bill_threshold')::numeric);
  IF v_group = 'benefit' AND NOT (v->>'benefit_types_enabled')::boolean THEN
    RAISE EXCEPTION 'tax-free benefit types are off' USING ERRCODE = 'ACB13';
  END IF;
  IF (v->>'manager_first')::boolean AND NEW.approval_request_id IS NULL THEN
    v_approver := app.leave_approver(NEW.employee_id);
    IF v_approver IS NOT NULL AND v_approver <> v_user THEN
      RAISE EXCEPTION 'every claim goes to the approver first' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- The approval request a claim waits on names the claimant's approver (the approval steps
  -- policy lets a requester name anyone but themselves); this holds for a type's manager step too.
  IF NEW.approval_request_id IS NOT NULL THEN
    v_approver := app.leave_approver(NEW.employee_id);
    IF v_approver IS NULL OR v_approver = v_user OR NOT EXISTS (
        SELECT 1 FROM public.approval_steps s
         WHERE s.tenant_id = NEW.tenant_id AND s.approval_request_id = NEW.approval_request_id
           AND s.step_number = 1 AND s.approver_user_id = v_approver) THEN
      RAISE EXCEPTION 'a claim''s approval request goes to the claimant''s approver' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT count(*) INTO v_bills FROM public.reimbursement_claim_files x
   WHERE x.tenant_id = NEW.tenant_id AND x.claim_id = NEW.id AND x.employee_id = NEW.employee_id;
  IF NEW.amount > v_threshold AND v_bills = 0 THEN
    RAISE EXCEPTION 'a claim above % needs an uploaded bill', v_threshold USING ERRCODE = '23514';
  END IF;
  IF v_bills > 0 THEN
    NEW.bill_kept := true;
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
    RAISE EXCEPTION '00143 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reimbursement_claim_settings_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v jsonb := app.claim_rules_of(NEW.tenant_id, app.company_today(NEW.tenant_id));
  v_group text;
  v_approver uuid;
  v_bills integer;
BEGIN
  NEW.settings_version := (v->>'version')::integer;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound claims are checked below
  END IF;
  IF v IS NULL THEN
    RAISE EXCEPTION 'the company has no claim settings' USING ERRCODE = '23514';
  END IF;
  SELECT ct.claim_group INTO v_group FROM public.claim_types ct WHERE ct.tenant_id = NEW.tenant_id AND ct.id = NEW.claim_type_id;
  IF v_group = 'benefit' AND NOT (v->>'benefit_types_enabled')::boolean THEN
    RAISE EXCEPTION 'tax-free benefit types are off' USING ERRCODE = 'ACB13';
  END IF;
  IF (v->>'manager_first')::boolean AND NEW.approval_request_id IS NULL THEN
    v_approver := app.leave_approver(NEW.employee_id);
    IF v_approver IS NOT NULL AND v_approver <> v_user THEN
      RAISE EXCEPTION 'every claim goes to the approver first' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- The approval request a claim waits on names the claimant's approver (the approval steps
  -- policy lets a requester name anyone but themselves); this holds for a type's manager step too.
  IF NEW.approval_request_id IS NOT NULL THEN
    v_approver := app.leave_approver(NEW.employee_id);
    IF v_approver IS NULL OR v_approver = v_user OR NOT EXISTS (
        SELECT 1 FROM public.approval_steps s
         WHERE s.tenant_id = NEW.tenant_id AND s.approval_request_id = NEW.approval_request_id
           AND s.step_number = 1 AND s.approver_user_id = v_approver) THEN
      RAISE EXCEPTION 'a claim''s approval request goes to the claimant''s approver' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT count(*) INTO v_bills FROM public.reimbursement_claim_files x
   WHERE x.tenant_id = NEW.tenant_id AND x.claim_id = NEW.id AND x.employee_id = NEW.employee_id;
  IF NEW.amount > (v->>'bill_threshold')::numeric AND v_bills = 0 THEN
    RAISE EXCEPTION 'a claim above % needs an uploaded bill', v->>'bill_threshold' USING ERRCODE = '23514';
  END IF;
  IF v_bills > 0 THEN
    NEW.bill_kept := true;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
ALTER TABLE claim_types DROP COLUMN bill_threshold;
