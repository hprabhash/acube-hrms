-- Z-26b (KL-106; owner decision D-18 (2), 2026-12-20): payroll may send a claim back to the
-- employee with a note. A claim waiting for payroll (approved) becomes sent_back, a final status
-- like rejected, with the note, who sent it and when; it no longer counts against a limit. The
-- employee claims again: the new claim names the one it replaces (once, the claimant's own claim
-- that was sent back) and takes the usual route.
--
-- 1. reimbursement_claims: status sent_back, sent_back_note, sent_back_by, sent_back_at,
--    resubmits_claim_id; app.reimbursement_claim_write as 00049 made it, with the sent_back step.
-- 2. The notice claim.sent_back to the claimant; the audit action reimbursement.sent_back.

-- +goose Up
ALTER TABLE reimbursement_claims DROP CONSTRAINT reimbursement_claims_status_check;
ALTER TABLE reimbursement_claims ADD CONSTRAINT reimbursement_claims_status_check
  CHECK (status IN ('submitted', 'approved', 'verified', 'rejected', 'withdrawn', 'sent_back'));
ALTER TABLE reimbursement_claims
  ADD COLUMN sent_back_note text CHECK (length(btrim(sent_back_note)) BETWEEN 3 AND 300),
  ADD COLUMN sent_back_by uuid,
  ADD COLUMN sent_back_at timestamptz,
  ADD COLUMN resubmits_claim_id uuid,
  ADD CONSTRAINT reimbursement_claims_sent_back_by_fkey FOREIGN KEY (tenant_id, sent_back_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT reimbursement_claims_resubmits_fkey FOREIGN KEY (tenant_id, resubmits_claim_id) REFERENCES reimbursement_claims (tenant_id, id),
  ADD CONSTRAINT reimbursement_claims_resubmits_once UNIQUE (tenant_id, resubmits_claim_id),
  ADD CONSTRAINT reimbursement_claims_sent_back_check
    CHECK ((status = 'sent_back') = (sent_back_note IS NOT NULL AND sent_back_by IS NOT NULL AND sent_back_at IS NOT NULL));
COMMENT ON COLUMN reimbursement_claims.sent_back_note IS 'Payroll''s note when it sent the claim back to the employee (Z-26b, D-18 (2)).';
COMMENT ON COLUMN reimbursement_claims.resubmits_claim_id IS 'The claimant''s own claim, sent back, that this one claims again (Z-26b); once each.';
GRANT INSERT (resubmits_claim_id), UPDATE (sent_back_note) ON reimbursement_claims TO acube_app;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reimbursement_claim_write() RETURNS trigger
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
      -- Z-26b: a claim made again replaces the claimant's own claim that payroll sent back.
      IF NEW.resubmits_claim_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.reimbursement_claims o
           WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.resubmits_claim_id AND o.employee_id = NEW.employee_id AND o.status = 'sent_back') THEN
        RAISE EXCEPTION 'a claim made again replaces the claimant''s own claim that was sent back' USING ERRCODE = '23514';
      END IF;
      NEW.submitted_by := v_user;
      NEW.status := CASE WHEN NEW.approval_request_id IS NULL THEN 'approved' ELSE 'submitted' END;
      NEW.manager_decided_by := NULL; NEW.manager_decided_at := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL;
      NEW.rejected_by := NULL; NEW.rejected_at := NULL; NEW.reject_reason := NULL; NEW.withdrawn_at := NULL;
      NEW.sent_back_note := NULL; NEW.sent_back_by := NULL; NEW.sent_back_at := NULL;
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
  NEW.resubmits_claim_id := OLD.resubmits_claim_id;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound sessions are checked below
  END IF;
  -- Decisions are stamped here, never typed in.
  NEW.manager_decided_by := OLD.manager_decided_by; NEW.manager_decided_at := OLD.manager_decided_at;
  NEW.verified_by := OLD.verified_by; NEW.verified_at := OLD.verified_at;
  NEW.rejected_by := OLD.rejected_by; NEW.rejected_at := OLD.rejected_at; NEW.withdrawn_at := OLD.withdrawn_at;
  NEW.sent_back_by := OLD.sent_back_by; NEW.sent_back_at := OLD.sent_back_at;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    NEW.reject_reason := OLD.reject_reason; NEW.sent_back_note := OLD.sent_back_note;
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
  ELSIF OLD.status = 'approved' AND NEW.status IN ('verified', 'rejected', 'sent_back') THEN
    IF v_mine OR NOT app.bound_user_all_scope('payroll.salary.manage') THEN
      RAISE EXCEPTION 'only payroll verifies claim %, never their own', OLD.number USING ERRCODE = '55000';
    END IF;
    IF NEW.status = 'verified' THEN
      NEW.verified_by := v_user; NEW.verified_at := now();
    ELSIF NEW.status = 'sent_back' THEN
      NEW.sent_back_by := v_user; NEW.sent_back_at := now();
    END IF;
  ELSE
    RAISE EXCEPTION 'claim % is %', OLD.number, OLD.status USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'rejected' THEN
    NEW.rejected_by := v_user; NEW.rejected_at := now();
  ELSE
    NEW.reject_reason := OLD.reject_reason;
  END IF;
  IF NEW.status <> 'sent_back' THEN
    NEW.sent_back_note := OLD.sent_back_note;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (71, 'claim.sent_back', 'payroll', 'Payroll sent your reimbursement claim back', '/reimbursements', true, false, 'Payroll', 'Claim sent back',
     'To the employee when payroll sends their claim back with a note',
     'Your claim was sent back', 'Hi {first_name}, payroll at {company} sent one of your reimbursement claims back with a note. Open Reimbursements to read it and claim again.');
INSERT INTO app.application_audit_actions (action) VALUES ('reimbursement.sent_back');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00142 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'reimbursement.sent_back';
DELETE FROM public.notification_deliveries d USING public.notifications n WHERE d.notification_id = n.id AND n.notification_type = 'claim.sent_back';
DELETE FROM public.notifications WHERE notification_type = 'claim.sent_back';
DELETE FROM public.notification_templates WHERE notification_type = 'claim.sent_back';
DELETE FROM app.notification_types WHERE notification_type = 'claim.sent_back';
ALTER TABLE reimbursement_claims DISABLE TRIGGER USER;
UPDATE reimbursement_claims SET resubmits_claim_id = NULL;
UPDATE reimbursement_claims SET status = 'rejected', reject_reason = sent_back_note, rejected_by = sent_back_by, rejected_at = sent_back_at WHERE status = 'sent_back';
ALTER TABLE reimbursement_claims ENABLE TRIGGER USER;
ALTER TABLE reimbursement_claims DROP CONSTRAINT reimbursement_claims_sent_back_check, DROP CONSTRAINT reimbursement_claims_resubmits_once,
  DROP CONSTRAINT reimbursement_claims_resubmits_fkey, DROP CONSTRAINT reimbursement_claims_sent_back_by_fkey,
  DROP COLUMN resubmits_claim_id, DROP COLUMN sent_back_at, DROP COLUMN sent_back_by, DROP COLUMN sent_back_note;
ALTER TABLE reimbursement_claims DROP CONSTRAINT reimbursement_claims_status_check;
ALTER TABLE reimbursement_claims ADD CONSTRAINT reimbursement_claims_status_check
  CHECK (status IN ('submitted', 'approved', 'verified', 'rejected', 'withdrawn'));
-- The claim write function as 00049 made it.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reimbursement_claim_write() RETURNS trigger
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
