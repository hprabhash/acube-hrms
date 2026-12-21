-- Migration 00158 (Z-26f; owner decision D-18 (4), 2026-12-20; KL-106): a leaver's claims in the
-- full and final settlement. Verified claims are already paid by the settlement (IMP-112, 00058);
-- the claims still waiting for a decision (with the approver, or for payroll) must be decided before
-- the settlement is approved.
--   1. app.open_claims(employee): how many of a person's claims wait for a decision (submitted, or
--      approved and not yet verified, sent back or rejected). For the person themself and for
--      all-branch payroll people (salary readers, run managers and run approvers, who approve a
--      settlement but do not read claims); null for anyone else, who sees no count.
--   2. Approving a settlement run is refused (23514) while its leaver has such a claim: payroll
--      verifies, sends back or rejects each first (the API answers 409 claims_open).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.open_claims(p_employee uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NOT NULL
               AND (app.bound_user_is_employee(p_employee) OR app.bound_user_reads_declarations()
                    OR app.bound_user_all_scope('payroll.runs.approve'))
    THEN (SELECT count(*)::integer FROM public.reimbursement_claims c
           WHERE c.tenant_id = app.current_tenant_id() AND c.employee_id = p_employee AND c.status IN ('submitted', 'approved'))
  END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.open_claims(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.open_claims(uuid) TO acube_app;
COMMENT ON FUNCTION app.open_claims(uuid) IS 'How many of a person''s claims wait for a decision (Z-26f, D-18 (4)): for the person and all-branch payroll people (salary readers, run managers and approvers); null for anyone else.';

-- +goose StatementBegin
CREATE FUNCTION app.settlement_claims_decided() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_open integer;
BEGIN
  IF NEW.kind = 'settlement' AND NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
    SELECT count(*) INTO v_open FROM public.settlements s
      JOIN public.reimbursement_claims c ON c.tenant_id = s.tenant_id AND c.employee_id = s.employee_id
     WHERE s.tenant_id = NEW.tenant_id AND s.run_id = NEW.id AND c.status IN ('submitted', 'approved');
    IF v_open > 0 THEN
      RAISE EXCEPTION 'the leaver has % claim(s) waiting for a decision: decide them before the settlement is approved', v_open
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.settlement_claims_decided() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER payroll_runs_settlement_claims_decided BEFORE UPDATE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.settlement_claims_decided();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00158 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER payroll_runs_settlement_claims_decided ON payroll_runs;
DROP FUNCTION app.settlement_claims_decided();
DROP FUNCTION app.open_claims(uuid);
