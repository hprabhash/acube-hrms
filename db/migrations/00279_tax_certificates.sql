-- Migration 00279 (UX-D-014; owner decision D-81 (4)): an employee's issued Form 16 / Form 130.
-- Payroll (payroll.filings.export for all branches) issues an employee's certificate for a tax year by
-- attaching the signed PDF generated from the income-tax portal (TRACES), a part at a time: A and B
-- (Form 16, tax years to 2025-26) or A, B and C (Form 130, from 2026-27, Income-tax Rules 2026 rule
-- 215; the parts are provisional until the CA confirms, BR-TAX-002). Issuing again replaces the part
-- (append-only: the latest one is in force). Never a draft: the Form 130 Part B/C draft (IMP-178)
-- stays an export of payroll's. The employee reads their own and downloads them (the file read rule;
-- every download link is audited, file.download_link_issued), and is told when one is issued.
--   1. tax_certificates, its guard and policies.
--   2. app.bound_user_reads_file gains its tax_certificate branch (as 00223 made it, plus the branch).
--   3. The notification payroll.tax_certificate_issued and the audit action payroll.tax_certificate_issued.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
-- 1.
CREATE TABLE tax_certificates (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  employee_id uuid NOT NULL,
  tax_year    smallint NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
  part        text NOT NULL CHECK (part IN ('A', 'B', 'C')),
  file_id     uuid NOT NULL,
  issued_by   uuid NOT NULL,
  issued_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, file_id),
  -- Part C is Form 130's (from 2026-27); Form 16 has parts A and B.
  CONSTRAINT tax_certificates_part_c CHECK (part <> 'C' OR tax_year >= 2026),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id),
  FOREIGN KEY (tenant_id, issued_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE tax_certificates IS 'UX-D-014 (D-81 (4)): an employee''s issued Form 16 (to 2025-26) or Form 130 (from 2026-27) part for a tax year, the signed PDF from the income-tax portal attached by payroll; append-only, the latest of a part is in force; never a draft.';
CREATE INDEX tax_certificates_by_employee ON tax_certificates (tenant_id, employee_id, tax_year, part, issued_at DESC);
SELECT app.apply_tenant_policy('tax_certificates');
-- +goose StatementBegin
CREATE FUNCTION app.tax_certificate_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds)
  END IF;
  NEW.issued_by := v_user; NEW.issued_at := now();
  IF NOT app.bound_user_all_scope('payroll.filings.export') THEN
    RAISE EXCEPTION 'only payroll for all branches issues tax certificates' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'tax_certificate' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'attach a ready tax_certificate file you uploaded' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_certificate_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tax_certificates_guard BEFORE INSERT ON tax_certificates FOR EACH ROW EXECUTE FUNCTION app.tax_certificate_guard();
CREATE TRIGGER tax_certificates_no_update BEFORE UPDATE ON tax_certificates FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_certificates_no_delete BEFORE DELETE ON tax_certificates FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_certificates_no_truncate BEFORE TRUNCATE ON tax_certificates FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON tax_certificates FROM acube_app, acube_platform;
GRANT SELECT ON tax_certificates TO acube_app;
GRANT INSERT (tenant_id, employee_id, tax_year, part, file_id) ON tax_certificates TO acube_app;
-- The employee reads their own; payroll for all branches reads and issues every employee's.
-- The constant permission checks run once a statement (00255; db test 266).
CREATE POLICY tax_certificates_select ON tax_certificates AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.filings.export'))
         OR (SELECT app.bound_user_all_scope('payroll.salary.view')) OR (SELECT app.bound_user_all_scope('payroll.salary.manage')));
CREATE POLICY tax_certificates_insert ON tax_certificates AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.filings.export')));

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
    -- Z-44b (KL-109): a ticket's attachment, by the requester and the ticket's handlers.
    WHEN 'ticket_attachment' THEN EXISTS (
      SELECT 1 FROM public.helpdesk_ticket_files x
        JOIN public.helpdesk_tickets t ON t.tenant_id = x.tenant_id AND t.id = x.ticket_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (t.requester_user_id = app.current_user_id() OR app.bound_user_handles_ticket(t.category, t.branch_id)))
    -- UX-D-014 (D-81 (4)): an issued Form 16/130 certificate, by its employee and by payroll for all branches.
    WHEN 'tax_certificate' THEN EXISTS (
      SELECT 1 FROM public.tax_certificates c
       WHERE c.tenant_id = app.current_tenant_id() AND c.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR app.bound_user_all_scope('payroll.filings.export') OR app.bound_user_all_scope('payroll.salary.view')
              OR app.bound_user_all_scope('payroll.salary.manage')))
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
-- +goose StatementEnd

-- 3.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (110, 'payroll.tax_certificate_issued', 'payroll', 'Your tax certificate for the tax year from April {year} is ready to download', '/me/payroll', true, false, 'Payroll', 'Tax certificate issued',
     'When payroll issues an employee''s Form 16 or Form 130', 'Your tax certificate is ready',
     'Hi {first_name}, payroll has issued your tax certificate (Form 16 or Form 130). Sign in to {company} to download it; the email holds no attachment.');
INSERT INTO app.application_audit_actions (action) VALUES ('payroll.tax_certificate_issued');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00279 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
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
    -- Z-44b (KL-109): a ticket's attachment, by the requester and the ticket's handlers.
    WHEN 'ticket_attachment' THEN EXISTS (
      SELECT 1 FROM public.helpdesk_ticket_files x
        JOIN public.helpdesk_tickets t ON t.tenant_id = x.tenant_id AND t.id = x.ticket_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (t.requester_user_id = app.current_user_id() OR app.bound_user_handles_ticket(t.category, t.branch_id)))
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'payroll.tax_certificate_issued';
DELETE FROM public.notifications WHERE notification_type = 'payroll.tax_certificate_issued';
DELETE FROM app.notification_types WHERE notification_type = 'payroll.tax_certificate_issued';
DROP TABLE tax_certificates;
DROP FUNCTION app.tax_certificate_guard();
DELETE FROM public.files WHERE purpose = 'tax_certificate';
