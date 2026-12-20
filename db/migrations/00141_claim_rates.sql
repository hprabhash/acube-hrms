-- Z-26a (KL-106; owner decision D-18 (1), 2026-12-20): a claim type's business limit per km, night
-- or day. A claim above the rate times its quantity is flagged, never refused; approving the excess
-- needs a reason, from the manager at their step and from payroll at verifying.
--
-- 1. claim_types.rate_unit and rate_amount: both or neither, set by the settings holder (the
--    existing column grants and policies).
-- 2. reimbursement_claims.quantity (the claimant's), rate_unit and rate_amount (the type's when filed,
--    copied by the database), rate_excess (generated), manager_excess_reason and
--    payroll_excess_reason (each settable only at that step's approval).

-- +goose Up
ALTER TABLE claim_types
  ADD COLUMN rate_unit text CHECK (rate_unit IN ('km', 'night', 'day')),
  ADD COLUMN rate_amount numeric(12, 2) CHECK (rate_amount > 0 AND rate_amount <= 1000000),
  ADD CONSTRAINT claim_types_rate_check CHECK ((rate_unit IS NULL) = (rate_amount IS NULL));
COMMENT ON COLUMN claim_types.rate_unit IS 'The business limit''s unit: km, night or day (Z-26a, D-18 (1)); null without one.';
COMMENT ON COLUMN claim_types.rate_amount IS 'The business limit: at most this much a unit; a claim above it is flagged, not refused (D-18 (1)).';
GRANT INSERT (rate_unit, rate_amount), UPDATE (rate_unit, rate_amount) ON claim_types TO acube_app;

ALTER TABLE reimbursement_claims
  ADD COLUMN quantity numeric(10, 2) CHECK (quantity > 0 AND quantity <= 100000),
  ADD COLUMN rate_unit text CHECK (rate_unit IN ('km', 'night', 'day')),
  ADD COLUMN rate_amount numeric(12, 2) CHECK (rate_amount > 0),
  ADD COLUMN rate_excess numeric(12, 2) GENERATED ALWAYS AS (
    CASE WHEN rate_amount IS NULL OR quantity IS NULL THEN 0 ELSE greatest(0, amount - round(rate_amount * quantity, 2)) END) STORED,
  ADD COLUMN manager_excess_reason text CHECK (length(btrim(manager_excess_reason)) BETWEEN 3 AND 300),
  ADD COLUMN payroll_excess_reason text CHECK (length(btrim(payroll_excess_reason)) BETWEEN 3 AND 300),
  ADD CONSTRAINT reimbursement_claims_rate_check CHECK ((rate_unit IS NULL) = (rate_amount IS NULL) AND (rate_unit IS NULL) = (quantity IS NULL)),
  ADD CONSTRAINT reimbursement_claims_payroll_excess CHECK (status <> 'verified' OR rate_excess = 0 OR payroll_excess_reason IS NOT NULL),
  ADD CONSTRAINT reimbursement_claims_manager_excess CHECK (
    manager_decided_at IS NULL OR status NOT IN ('approved', 'verified') OR rate_excess = 0 OR manager_excess_reason IS NOT NULL);
COMMENT ON COLUMN reimbursement_claims.quantity IS 'How many km, nights or days a claim of a rated type is for (Z-26a); null for other types.';
COMMENT ON COLUMN reimbursement_claims.rate_amount IS 'The type''s rate when the claim was filed (Z-26a); set by the database.';
COMMENT ON COLUMN reimbursement_claims.rate_excess IS 'How far the amount exceeds the rate times the quantity (D-18 (1)): flagged, not refused.';
COMMENT ON COLUMN reimbursement_claims.manager_excess_reason IS 'The manager''s reason for approving the excess, given at their step.';
COMMENT ON COLUMN reimbursement_claims.payroll_excess_reason IS 'Payroll''s reason for verifying the excess, given at verifying.';
GRANT INSERT (quantity), UPDATE (manager_excess_reason, payroll_excess_reason) ON reimbursement_claims TO acube_app;

-- The claim takes its type's rate as filed; the quantity fits the type; each reason is given only at
-- its own step and never changes after. Named to fire first (triggers fire by name).
-- +goose StatementBegin
CREATE FUNCTION app.reimbursement_claim_rate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_unit text;
  v_amount numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT ct.rate_unit, ct.rate_amount INTO v_unit, v_amount FROM public.claim_types ct
     WHERE ct.tenant_id = NEW.tenant_id AND ct.id = NEW.claim_type_id;
    IF app.current_user_id() IS NULL AND NEW.quantity IS NULL THEN
      v_unit := NULL; v_amount := NULL; -- the owner's claims (migrations, seeds) may leave it out
    END IF;
    IF (v_unit IS NULL) <> (NEW.quantity IS NULL) THEN
      RAISE EXCEPTION 'a claim of a rated type gives the quantity, others none' USING ERRCODE = '23514';
    END IF;
    NEW.rate_unit := v_unit; NEW.rate_amount := v_amount;
    IF app.current_user_id() IS NOT NULL THEN
      NEW.manager_excess_reason := NULL; NEW.payroll_excess_reason := NULL;
    END IF;
    RETURN NEW;
  END IF;
  NEW.quantity := OLD.quantity; NEW.rate_unit := OLD.rate_unit; NEW.rate_amount := OLD.rate_amount;
  IF NOT (OLD.status = 'submitted' AND NEW.status = 'approved') THEN
    NEW.manager_excess_reason := OLD.manager_excess_reason;
  END IF;
  IF NOT (OLD.status = 'approved' AND NEW.status = 'verified') THEN
    NEW.payroll_excess_reason := OLD.payroll_excess_reason;
  END IF;
  IF OLD.rate_excess = 0 THEN
    NEW.manager_excess_reason := OLD.manager_excess_reason; NEW.payroll_excess_reason := OLD.payroll_excess_reason;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reimbursement_claim_rate() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER reimbursement_claims_rate BEFORE INSERT OR UPDATE ON reimbursement_claims FOR EACH ROW EXECUTE FUNCTION app.reimbursement_claim_rate();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00141 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER reimbursement_claims_rate ON reimbursement_claims;
DROP FUNCTION app.reimbursement_claim_rate();
ALTER TABLE reimbursement_claims DROP CONSTRAINT reimbursement_claims_manager_excess, DROP CONSTRAINT reimbursement_claims_payroll_excess,
  DROP CONSTRAINT reimbursement_claims_rate_check, DROP COLUMN payroll_excess_reason, DROP COLUMN manager_excess_reason,
  DROP COLUMN rate_excess, DROP COLUMN rate_amount, DROP COLUMN rate_unit, DROP COLUMN quantity;
ALTER TABLE claim_types DROP CONSTRAINT claim_types_rate_check, DROP COLUMN rate_amount, DROP COLUMN rate_unit;
