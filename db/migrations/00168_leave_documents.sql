-- Migration 00168 (Z-30a2; KL-91 part; owner decision D-20 (2)): the document (a medical
-- certificate) of a leave request. The employee attaches files of purpose leave_document they uploaded
-- and the scan passed, up to three, to their own pending or approved request; append-only. Whoever reads
-- the request reads its documents (the request's own read policy, and app.bound_user_reads_file's new
-- branch). A request that needs a document stops showing it missing once one is attached.
--   1. leave_request_files, its guard and policies.
--   2. app.bound_user_reads_file gains its leave_document branch (as 00151 made it, plus the branch).
--   3. The audit action leave.document_attached.

-- +goose Up
-- 1.
CREATE TABLE leave_request_files (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  leave_request_id uuid NOT NULL,
  file_id          uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, file_id),
  -- The retention purge of leave removes a request with its documents (below).
  FOREIGN KEY (tenant_id, leave_request_id) REFERENCES leave_requests (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id)
);
COMMENT ON TABLE leave_request_files IS 'Z-30a2 (D-20 (2)): the documents of a leave request, files of purpose leave_document the employee uploaded and the scan passed, at most three, added to their own pending or approved request; append-only.';
CREATE INDEX leave_request_files_by_request ON leave_request_files (tenant_id, leave_request_id);
SELECT app.apply_tenant_policy('leave_request_files');

-- +goose StatementBegin
CREATE FUNCTION app.leave_request_file_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_employee uuid;
  v_status text;
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds)
  END IF;
  SELECT r.employee_id, r.status INTO v_employee, v_status FROM public.leave_requests r
   WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.leave_request_id;
  IF v_employee IS NULL OR NOT app.bound_user_is_employee(v_employee) THEN
    RAISE EXCEPTION 'only the employee adds documents to their leave request' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('pending', 'approved') THEN
    RAISE EXCEPTION 'documents are added to a pending or approved request' USING ERRCODE = '23514';
  END IF;
  NEW.created_at := now();
  IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'leave_document' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'add a ready leave_document file you uploaded' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.leave_request_files x WHERE x.tenant_id = NEW.tenant_id AND x.leave_request_id = NEW.leave_request_id) >= 3 THEN
    RAISE EXCEPTION 'a leave request has at most three documents' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_request_file_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER leave_request_files_guard BEFORE INSERT ON leave_request_files FOR EACH ROW EXECUTE FUNCTION app.leave_request_file_guard();
CREATE TRIGGER leave_request_files_no_update BEFORE UPDATE ON leave_request_files FOR EACH ROW EXECUTE FUNCTION app.reject_change();
-- Removed only by the retention purge (owner code under its mark, 00089), with the request it belongs to;
-- the document's file goes with it and its stored object is queued for deletion, as for employee documents.
CREATE TRIGGER leave_request_files_no_delete BEFORE DELETE ON leave_request_files FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
CREATE TRIGGER leave_request_files_no_truncate BEFORE TRUNCATE ON leave_request_files FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
-- +goose StatementBegin
CREATE FUNCTION app.leave_request_file_purged() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_key text;
BEGIN
  SELECT f.object_key INTO v_key FROM public.files f WHERE f.tenant_id = OLD.tenant_id AND f.id = OLD.file_id;
  IF v_key IS NOT NULL THEN
    INSERT INTO public.file_object_purges (tenant_id, object_key) VALUES (OLD.tenant_id, v_key) ON CONFLICT DO NOTHING;
    DELETE FROM public.files WHERE tenant_id = OLD.tenant_id AND id = OLD.file_id;
  END IF;
  RETURN OLD;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_request_file_purged() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER leave_request_files_purged AFTER DELETE ON leave_request_files FOR EACH ROW EXECUTE FUNCTION app.leave_request_file_purged();

REVOKE ALL ON leave_request_files FROM acube_app, acube_platform;
GRANT SELECT ON leave_request_files TO acube_app;
GRANT INSERT (tenant_id, leave_request_id, file_id) ON leave_request_files TO acube_app;
-- Whoever reads the request (its own read policy applies in the subquery) reads its documents.
CREATE POLICY leave_request_files_select ON leave_request_files AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.leave_requests r WHERE r.tenant_id = leave_request_files.tenant_id AND r.id = leave_request_files.leave_request_id));
CREATE POLICY leave_request_files_insert ON leave_request_files AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM public.leave_requests r WHERE r.tenant_id = leave_request_files.tenant_id AND r.id = leave_request_files.leave_request_id
                       AND app.bound_user_is_employee(r.employee_id)));

-- 2.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id)
         AND (d.document_type <> 'aadhaar_card' OR app.bound_user_reads_aadhaar_card(d.employee_id)))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'claim_bill' THEN EXISTS (
      SELECT 1 FROM public.reimbursement_claim_files x
        JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR (c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id))
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'policy_document' THEN EXISTS (
      SELECT 1 FROM public.policy_document_versions v
        JOIN public.policy_documents d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
       WHERE v.tenant_id = app.current_tenant_id() AND v.file_id = p_file
         AND (NOT d.archived OR app.bound_user_all_scope('policies.manage')))
    -- Z-27e (D-14 (4)): a letterhead image, by its uploader, or by those who read the legal details
    -- while it is the company's logo or signature.
    WHEN 'letterhead_image' THEN EXISTS (
      SELECT 1 FROM public.files f
       WHERE f.tenant_id = app.current_tenant_id() AND f.id = p_file AND f.purpose = 'letterhead_image'
         AND (f.uploaded_by_user_id = app.current_user_id()
              OR ((app.current_user_has_permission('organization.settings.view') OR app.current_user_has_permission('organization.settings.manage'))
                  AND EXISTS (SELECT 1 FROM public.organization_legal_details d
                               WHERE d.tenant_id = f.tenant_id AND f.id IN (d.logo_file_id, d.signature_file_id)))))
    -- Z-30a2 (D-20 (2)): a leave request's document, by those who read the request.
    WHEN 'leave_document' THEN EXISTS (
      SELECT 1 FROM public.leave_request_files x
        JOIN public.leave_requests r ON r.tenant_id = x.tenant_id AND r.id = x.leave_request_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_all_scope('leave.manage') OR app.bound_user_all_scope('leave.view')
              OR r.employee_id IN (SELECT app.bound_user_employees())
              OR r.employee_id IN (SELECT app.bound_user_reports())
              OR (r.approval_request_id IS NOT NULL AND app.bound_user_approves(r.approval_request_id))
              OR r.employee_id IN (SELECT app.bound_user_covered_employees('leave.view'))
              OR r.employee_id IN (SELECT app.bound_user_covered_employees('leave.manage'))))
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
-- +goose StatementEnd

-- 3.
INSERT INTO app.application_audit_actions (action) VALUES ('leave.document_attached');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00168 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'leave.document_attached';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id)
         AND (d.document_type <> 'aadhaar_card' OR app.bound_user_reads_aadhaar_card(d.employee_id)))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'claim_bill' THEN EXISTS (
      SELECT 1 FROM public.reimbursement_claim_files x
        JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR (c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id))
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'policy_document' THEN EXISTS (
      SELECT 1 FROM public.policy_document_versions v
        JOIN public.policy_documents d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
       WHERE v.tenant_id = app.current_tenant_id() AND v.file_id = p_file
         AND (NOT d.archived OR app.bound_user_all_scope('policies.manage')))
    -- Z-27e (D-14 (4)): a letterhead image, by its uploader, or by those who read the legal details
    -- while it is the company's logo or signature.
    WHEN 'letterhead_image' THEN EXISTS (
      SELECT 1 FROM public.files f
       WHERE f.tenant_id = app.current_tenant_id() AND f.id = p_file AND f.purpose = 'letterhead_image'
         AND (f.uploaded_by_user_id = app.current_user_id()
              OR ((app.current_user_has_permission('organization.settings.view') OR app.current_user_has_permission('organization.settings.manage'))
                  AND EXISTS (SELECT 1 FROM public.organization_legal_details d
                               WHERE d.tenant_id = f.tenant_id AND f.id IN (d.logo_file_id, d.signature_file_id)))))
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
-- +goose StatementEnd
DROP TABLE leave_request_files;
DROP FUNCTION app.leave_request_file_guard();
DROP FUNCTION app.leave_request_file_purged();
