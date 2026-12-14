-- Migration 00049 (IMP-111, CLM-001; BR-CLM-001 and BR-APR-001 open): reimbursement claims.
-- Provisional defaults under the owner's directives (IMPLEMENTATION_DECISIONS IMP-111;
-- BUSINESS_RULE_DECISIONS "Reimbursements (IMP-111)"). Limits and bills are checked by the API
-- against the company's claim types (package claimplan suggests a set); the database keeps the
-- claims and who decided what. Payment with salary is IMP-112. No compliance is claimed.
--
-- 1. claim_types: a company's claim types, edited by payroll settings managers; never deleted
--    (an unused type is made inactive). Everyone in the company reads them.
-- 2. reimbursement_claims: an employee claims their own (numbered RC-YYYY-NNN per company and
--    year). A claim filed with an approval request waits for that approver (status submitted);
--    one without goes straight to payroll (approved). The approver approves or rejects through
--    the approvals inbox; payroll (salary managers) verifies or rejects an approved claim, never
--    their own; the owner withdraws it before payroll verifies. A rejection keeps its reason.
--    The claim's terms never change; nothing is deleted.
-- 3. Audit actions reimbursement.submitted, .withdrawn, .verified, .rejected, .list_viewed and
--    claim_type.created, .updated, .suggested_added.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('reimbursement.submitted'), ('reimbursement.withdrawn'), ('reimbursement.verified'), ('reimbursement.rejected'),
  ('reimbursement.list_viewed'), ('claim_type.created'), ('claim_type.updated'), ('claim_type.suggested_added');

-- Rule 1.
CREATE TABLE claim_types (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  code           text NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,19}$'),
  name           text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  claim_group    text NOT NULL CHECK (claim_group IN ('benefit', 'business')),
  limit_amount   numeric(12, 2) CHECK (limit_amount > 0),
  limit_period   text NOT NULL CHECK (limit_period IN ('month', 'year', 'none')),
  limit_note     text NOT NULL DEFAULT '' CHECK (length(limit_note) <= 120),
  proof          text NOT NULL DEFAULT '' CHECK (length(proof) <= 120),
  bill_required  boolean NOT NULL DEFAULT false,
  manager_step   boolean NOT NULL DEFAULT false,
  tax_treatment  text NOT NULL CHECK (tax_treatment IN ('exempt', 'old_regime', 'taxable')),
  active         boolean NOT NULL DEFAULT true,
  sort_order     int NOT NULL DEFAULT 0,
  source         text NOT NULL DEFAULT '' CHECK (length(source) <= 600),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  CHECK ((limit_period = 'none') = (limit_amount IS NULL))
);
COMMENT ON TABLE claim_types IS 'A company''s reimbursement claim types: limit, proof, approval step and tax treatment (IMP-111, CLM-001; provisional, BR-CLM-001).';
SELECT app.apply_tenant_policy('claim_types');

-- +goose StatementBegin
CREATE FUNCTION app.claim_type_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.code := OLD.code; NEW.created_at := OLD.created_at;
  ELSE
    NEW.created_at := now();
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.claim_type_write() FROM PUBLIC;
CREATE TRIGGER claim_types_write BEFORE INSERT OR UPDATE ON claim_types FOR EACH ROW EXECUTE FUNCTION app.claim_type_write();
CREATE TRIGGER claim_types_no_delete BEFORE DELETE ON claim_types FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER claim_types_no_truncate BEFORE TRUNCATE ON claim_types FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON claim_types FROM acube_app;
GRANT SELECT ON claim_types TO acube_app;
GRANT INSERT (tenant_id, code, name, claim_group, limit_amount, limit_period, limit_note, proof, bill_required, manager_step, tax_treatment, active, sort_order, source),
  UPDATE (name, claim_group, limit_amount, limit_period, limit_note, proof, bill_required, manager_step, tax_treatment, active, sort_order, source)
  ON claim_types TO acube_app;
CREATE POLICY claim_types_insert ON claim_types AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY claim_types_update ON claim_types AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));

-- Rule 2.
CREATE TABLE reimbursement_claims (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  number              text NOT NULL CHECK (number ~ '^RC-[0-9]{4}-[0-9]{3,}$'),
  claim_type_id       uuid NOT NULL,
  claim_group         text NOT NULL CHECK (claim_group IN ('benefit', 'business')),
  tax_treatment       text NOT NULL CHECK (tax_treatment IN ('exempt', 'old_regime', 'taxable')),
  expense_date        date NOT NULL,
  amount              numeric(12, 2) NOT NULL CHECK (amount >= 1 AND amount <= 1000000),
  purpose             text NOT NULL CHECK (length(btrim(purpose)) BETWEEN 3 AND 300),
  project_id          uuid,
  bill_kept           boolean NOT NULL,
  approval_request_id uuid,
  approver_user_id    uuid,
  status              text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'verified', 'rejected', 'withdrawn')),
  submitted_by        uuid NOT NULL DEFAULT app.current_user_id(),
  submitted_at        timestamptz NOT NULL DEFAULT now(),
  manager_decided_by  uuid,
  manager_decided_at  timestamptz,
  verified_by         uuid,
  verified_at         timestamptz,
  rejected_by         uuid,
  rejected_at         timestamptz,
  reject_reason       text CHECK (length(btrim(reject_reason)) BETWEEN 1 AND 2000),
  withdrawn_at        timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, approval_request_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, claim_type_id) REFERENCES claim_types (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  FOREIGN KEY (tenant_id, approver_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, submitted_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, manager_decided_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, rejected_by) REFERENCES users (tenant_id, id),
  CHECK ((status = 'verified') = (verified_at IS NOT NULL AND verified_by IS NOT NULL)),
  CHECK ((status = 'rejected') = (rejected_at IS NOT NULL AND rejected_by IS NOT NULL AND reject_reason IS NOT NULL)),
  CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)),
  CHECK ((manager_decided_at IS NULL) = (manager_decided_by IS NULL)),
  CHECK ((approval_request_id IS NULL) = (approver_user_id IS NULL))
);
COMMENT ON TABLE reimbursement_claims IS 'An employee''s reimbursement claim, the manager''s and payroll''s decisions (IMP-111, CLM-001).';
CREATE INDEX reimbursement_claims_by_employee ON reimbursement_claims (tenant_id, employee_id, status);
CREATE INDEX reimbursement_claims_by_status ON reimbursement_claims (tenant_id, status);
SELECT app.apply_tenant_policy('reimbursement_claims');

-- Numbering counts the company's claims, so the function runs with the owner's rights.
-- +goose StatementBegin
CREATE FUNCTION app.reimbursement_claim_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_today date;
  v_year int;
  v_n int;
  v_mine boolean;
  v_type public.claim_types;
BEGIN
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  IF TG_OP = 'INSERT' THEN
    -- The claim keeps the group and tax treatment it was filed under (IMP-111 review); the type is
    -- held until the claim is in.
    SELECT * INTO v_type FROM public.claim_types ct WHERE ct.tenant_id = NEW.tenant_id AND ct.id = NEW.claim_type_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'claim type % is not this company''s', NEW.claim_type_id USING ERRCODE = '23503';
    END IF;
    NEW.claim_group := v_type.claim_group; NEW.tax_treatment := v_type.tax_treatment;
    IF v_user IS NOT NULL THEN
      IF NOT v_type.active THEN
        RAISE EXCEPTION 'claim type % is not in use', v_type.code USING ERRCODE = '23514';
      END IF;
      -- A type with a manager step goes to the claimant's approver, unless there is none or it is the claimant.
      IF v_type.manager_step AND NEW.approval_request_id IS NULL
         AND app.leave_approver(NEW.employee_id) IS DISTINCT FROM NULL AND app.leave_approver(NEW.employee_id) <> v_user THEN
        RAISE EXCEPTION 'a % claim goes to the approver first', v_type.code USING ERRCODE = '23514';
      END IF;
      NEW.submitted_by := v_user;
      NEW.status := CASE WHEN NEW.approval_request_id IS NULL THEN 'approved' ELSE 'submitted' END;
      NEW.manager_decided_by := NULL; NEW.manager_decided_at := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL;
      NEW.rejected_by := NULL; NEW.rejected_at := NULL; NEW.reject_reason := NULL; NEW.withdrawn_at := NULL;
      NEW.approver_user_id := NULL;
      IF NEW.approval_request_id IS NOT NULL THEN
        -- The caller's own pending reimbursement request for this claim; its first step names the approver.
        SELECT s.approver_user_id INTO NEW.approver_user_id
          FROM public.approval_requests r JOIN public.approval_steps s ON s.tenant_id = r.tenant_id AND s.approval_request_id = r.id
         WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id AND r.request_type = 'reimbursement.claim'
           AND r.subject_id = NEW.id AND r.requested_by_user_id = v_user AND r.status = 'pending'
         ORDER BY s.step_number LIMIT 1;
        IF NEW.approver_user_id IS NULL THEN
          RAISE EXCEPTION 'a claim''s approval request is the claimant''s own, for this claim' USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
    NEW.submitted_at := now();
    v_year := extract(year FROM v_today)::int;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text || ':reimbursement_claims', 0));
    SELECT count(*) + 1 INTO v_n FROM public.reimbursement_claims c
     WHERE c.tenant_id = NEW.tenant_id AND c.number LIKE 'RC-' || v_year || '-%';
    NEW.number := 'RC-' || v_year || '-' || lpad(v_n::text, 3, '0');
    RETURN NEW;
  END IF;

  -- The claim's terms never change.
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.number := OLD.number;
  NEW.claim_type_id := OLD.claim_type_id; NEW.claim_group := OLD.claim_group; NEW.tax_treatment := OLD.tax_treatment; NEW.expense_date := OLD.expense_date; NEW.amount := OLD.amount;
  NEW.purpose := OLD.purpose; NEW.project_id := OLD.project_id; NEW.bill_kept := OLD.bill_kept;
  NEW.approval_request_id := OLD.approval_request_id; NEW.approver_user_id := OLD.approver_user_id; NEW.submitted_by := OLD.submitted_by; NEW.submitted_at := OLD.submitted_at;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound sessions are checked below
  END IF;
  -- Decisions are stamped here, never typed in.
  NEW.manager_decided_by := OLD.manager_decided_by; NEW.manager_decided_at := OLD.manager_decided_at;
  NEW.verified_by := OLD.verified_by; NEW.verified_at := OLD.verified_at;
  NEW.rejected_by := OLD.rejected_by; NEW.rejected_at := OLD.rejected_at; NEW.withdrawn_at := OLD.withdrawn_at;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    NEW.reject_reason := OLD.reject_reason;
    RETURN NEW;
  END IF;
  v_mine := app.bound_user_is_employee(OLD.employee_id);

  IF NEW.status = 'withdrawn' THEN
    IF NOT v_mine OR OLD.status NOT IN ('submitted', 'approved') THEN
      RAISE EXCEPTION 'claim % cannot be withdrawn', OLD.number USING ERRCODE = '55000';
    END IF;
    NEW.withdrawn_at := now();
    NEW.reject_reason := OLD.reject_reason;
  ELSIF OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected') THEN
    -- The approver of the claim's approval request (the approvals inbox), never on their own.
    IF v_mine OR OLD.approval_request_id IS NULL OR NOT app.bound_user_approves(OLD.approval_request_id) THEN
      RAISE EXCEPTION 'only the claim''s approver decides claim %', OLD.number USING ERRCODE = '55000';
    END IF;
    NEW.manager_decided_by := v_user; NEW.manager_decided_at := now();
  ELSIF OLD.status = 'approved' AND NEW.status IN ('verified', 'rejected') THEN
    IF v_mine OR NOT app.bound_user_all_scope('payroll.salary.manage') THEN
      RAISE EXCEPTION 'only payroll verifies claim %, never their own', OLD.number USING ERRCODE = '55000';
    END IF;
    IF NEW.status = 'verified' THEN
      NEW.verified_by := v_user; NEW.verified_at := now();
    END IF;
  ELSE
    RAISE EXCEPTION 'claim % is %', OLD.number, OLD.status USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'rejected' THEN
    NEW.rejected_by := v_user; NEW.rejected_at := now();
  ELSE
    NEW.reject_reason := OLD.reject_reason;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reimbursement_claim_write() FROM PUBLIC;
CREATE TRIGGER reimbursement_claims_write BEFORE INSERT OR UPDATE ON reimbursement_claims
  FOR EACH ROW EXECUTE FUNCTION app.reimbursement_claim_write();
CREATE TRIGGER reimbursement_claims_no_delete BEFORE DELETE ON reimbursement_claims FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER reimbursement_claims_no_truncate BEFORE TRUNCATE ON reimbursement_claims FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON reimbursement_claims FROM acube_app;
GRANT SELECT ON reimbursement_claims TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, project_id, bill_kept, approval_request_id),
  UPDATE (status, reject_reason) ON reimbursement_claims TO acube_app;

-- Readers: the claimant, the claim's approver, and payroll readers (salary readers and run
-- managers, as for loans).
CREATE POLICY reimbursement_claims_select ON reimbursement_claims AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id)
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR app.bound_user_reads_declarations());
CREATE POLICY reimbursement_claims_insert ON reimbursement_claims AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY reimbursement_claims_update ON reimbursement_claims AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id)
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR app.bound_user_all_scope('payroll.salary.manage'))
  WITH CHECK (app.bound_user_is_employee(employee_id)
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR app.bound_user_all_scope('payroll.salary.manage'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00049 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE reimbursement_claims;
DROP TABLE claim_types;
DROP FUNCTION app.reimbursement_claim_write();
DROP FUNCTION app.claim_type_write();
DELETE FROM app.application_audit_actions
 WHERE action IN ('reimbursement.submitted', 'reimbursement.withdrawn', 'reimbursement.verified', 'reimbursement.rejected',
                  'reimbursement.list_viewed', 'claim_type.created', 'claim_type.updated', 'claim_type.suggested_added');
