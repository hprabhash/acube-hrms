-- Migration 00156 (Z-26d; owner decision D-18 (5), 2026-12-20; KL-144): a bill may be removed from a
-- submitted claim until the approver acts; after that, the claimant withdraws and claims again.
--   1. reimbursement_claim_files.removed_at and removed_by: a removed bill stays on record (the
--      files are append-only otherwise) and drops out of the claim; it is never deleted here.
--   2. The claimant removes a bill of their own claim while no one has acted on it: the claim is
--      submitted (waiting for its approver), or approved without an approval request (gone straight
--      to payroll, not yet verified). A claim keeps at least one bill: to replace them all, withdraw
--      and claim again (an engineering default: the bill rule was checked when the claim came in).
--   3. Audited by the API as reimbursement.bill_removed.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('reimbursement.bill_removed');

ALTER TABLE reimbursement_claim_files
  ADD COLUMN removed_at timestamptz,
  ADD COLUMN removed_by uuid,
  ADD CONSTRAINT reimbursement_claim_files_removed_by FOREIGN KEY (tenant_id, removed_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT reimbursement_claim_files_removed CHECK ((removed_at IS NULL) = (removed_by IS NULL));
COMMENT ON COLUMN reimbursement_claim_files.removed_at IS 'When the claimant removed the bill from the claim before anyone acted on it (Z-26d, D-18 (5)); null while it is on the claim.';

-- 2. The append-only trigger gives way to a guard: no delete; an update only removes a bill.
DROP TRIGGER reimbursement_claim_files_append_only ON reimbursement_claim_files;
-- +goose StatementBegin
CREATE FUNCTION app.reimbursement_claim_file_removal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_status text;
  v_request uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a claim''s bills are never deleted'; -- P0001, as the append-only trigger before it
  END IF;
  IF OLD.removed_at IS NOT NULL OR NEW.removed_at IS NULL
     OR (NEW.id, NEW.tenant_id, NEW.claim_id, NEW.employee_id, NEW.file_id, NEW.created_at)
        IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.claim_id, OLD.employee_id, OLD.file_id, OLD.created_at) THEN
    RAISE EXCEPTION 'a bill is only removed, once' USING ERRCODE = '23514';
  END IF;
  IF v_user IS NULL OR NOT app.bound_user_is_employee(OLD.employee_id) THEN
    RAISE EXCEPTION 'only the claimant removes a bill' USING ERRCODE = '42501';
  END IF;
  SELECT c.status, c.approval_request_id INTO v_status, v_request FROM public.reimbursement_claims c
   WHERE c.tenant_id = OLD.tenant_id AND c.id = OLD.claim_id FOR NO KEY UPDATE;
  IF NOT (v_status = 'submitted' OR (v_status = 'approved' AND v_request IS NULL)) THEN
    RAISE EXCEPTION 'a bill is removed only before anyone acts on the claim' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.reimbursement_claim_files x
                  WHERE x.tenant_id = OLD.tenant_id AND x.claim_id = OLD.claim_id AND x.id <> OLD.id AND x.removed_at IS NULL) THEN
    RAISE EXCEPTION 'a claim keeps at least one bill: withdraw it and claim again' USING ERRCODE = '23514';
  END IF;
  NEW.removed_at := now();
  NEW.removed_by := v_user;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reimbursement_claim_file_removal() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER reimbursement_claim_files_removal BEFORE UPDATE OR DELETE ON reimbursement_claim_files
  FOR EACH ROW EXECUTE FUNCTION app.reimbursement_claim_file_removal();
GRANT UPDATE (removed_at) ON reimbursement_claim_files TO acube_app;
CREATE POLICY reimbursement_claim_files_update ON reimbursement_claim_files AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id)) WITH CHECK (app.bound_user_is_employee(employee_id));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00156 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP POLICY reimbursement_claim_files_update ON reimbursement_claim_files;
REVOKE UPDATE (removed_at) ON reimbursement_claim_files FROM acube_app;
DROP TRIGGER reimbursement_claim_files_removal ON reimbursement_claim_files;
DROP FUNCTION app.reimbursement_claim_file_removal();
DELETE FROM reimbursement_claim_files WHERE removed_at IS NOT NULL;
CREATE TRIGGER reimbursement_claim_files_append_only BEFORE UPDATE OR DELETE ON reimbursement_claim_files FOR EACH ROW EXECUTE FUNCTION app.reject_change();
ALTER TABLE reimbursement_claim_files DROP CONSTRAINT reimbursement_claim_files_removed, DROP CONSTRAINT reimbursement_claim_files_removed_by,
  DROP COLUMN removed_by, DROP COLUMN removed_at;
DELETE FROM app.application_audit_actions WHERE action = 'reimbursement.bill_removed';
