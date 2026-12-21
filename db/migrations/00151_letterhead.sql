-- Migration 00151 (Z-27e; owner decision D-14 (4), 2026-12-20): letters on the company letterhead.
-- 1. The legal details gain the company's logo and the authorised signatory's signature image: files of
--    purpose letterhead_image (PNG or JPEG, scanned), ready, which the org admin uploaded. They are
--    versioned, audited and lockable with the rest of the legal details (area legal_details).
-- 2. app.bound_user_reads_file gains the letterhead_image branch: the uploader, or those who read the
--    legal details while the file is the logo or signature.
-- 3. app.letterhead_image_key(file): the storage key of a logo or signature that is, or was in a recorded
--    version, the bound company's, for the server to draw it on a letter or statement; any bound user,
--    since letters reach the people the exit module lets see them.
-- 4. exit_settings gains the two letter templates (relieving letter and service certificate), plain
--    paragraphs with placeholders the API checks; null keeps the built-in wording. Versioned with the
--    exits area.

-- +goose Up
-- 1.
ALTER TABLE organization_legal_details
  ADD COLUMN logo_file_id uuid,
  ADD COLUMN signature_file_id uuid,
  ADD CONSTRAINT legal_details_logo FOREIGN KEY (tenant_id, logo_file_id) REFERENCES files (tenant_id, id),
  ADD CONSTRAINT legal_details_signature FOREIGN KEY (tenant_id, signature_file_id) REFERENCES files (tenant_id, id);
COMMENT ON COLUMN organization_legal_details.logo_file_id IS 'The company logo printed on letters and statements (Z-27e, D-14 (4)): a ready letterhead_image file.';
COMMENT ON COLUMN organization_legal_details.signature_file_id IS 'The authorised signatory''s signature image printed above their name (Z-27e, D-14 (4)): a ready letterhead_image file.';
GRANT UPDATE (logo_file_id, signature_file_id) ON organization_legal_details TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.legal_details_images_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF (NEW.logo_file_id IS DISTINCT FROM OLD.logo_file_id AND NEW.logo_file_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.logo_file_id
                         AND f.purpose = 'letterhead_image' AND f.status = 'ready' AND f.uploaded_by_user_id = app.current_user_id()))
     OR (NEW.signature_file_id IS DISTINCT FROM OLD.signature_file_id AND NEW.signature_file_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.signature_file_id
                         AND f.purpose = 'letterhead_image' AND f.status = 'ready' AND f.uploaded_by_user_id = app.current_user_id())) THEN
    RAISE EXCEPTION 'use a ready letterhead image you uploaded' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.legal_details_images_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER b_legal_details_images BEFORE UPDATE ON organization_legal_details
  FOR EACH ROW EXECUTE FUNCTION app.legal_details_images_guard();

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
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
-- +goose StatementEnd

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.letterhead_image_key(p_file uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT f.object_key FROM public.files f
   WHERE app.current_user_id() IS NOT NULL AND f.tenant_id = app.current_tenant_id() AND f.id = p_file
     AND f.purpose = 'letterhead_image' AND f.status = 'ready'
     AND (EXISTS (SELECT 1 FROM public.organization_legal_details d
                   WHERE d.tenant_id = f.tenant_id AND f.id IN (d.logo_file_id, d.signature_file_id))
          OR EXISTS (SELECT 1 FROM public.policy_setting_versions v
                      WHERE v.tenant_id = f.tenant_id AND v.area = 'legal_details'
                        AND f.id::text IN (v.value ->> 'logo_file_id', v.value ->> 'signature_file_id')))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.letterhead_image_key(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.letterhead_image_key(uuid) TO acube_app;

-- 4.
ALTER TABLE exit_settings
  ADD COLUMN relieving_letter text CONSTRAINT exit_settings_relieving_letter
    CHECK (relieving_letter IS NULL OR (length(relieving_letter) BETWEEN 1 AND 4000 AND relieving_letter = btrim(relieving_letter)
           AND replace(relieving_letter, E'\n', '') !~ '[[:cntrl:]]')),
  ADD COLUMN service_certificate text CONSTRAINT exit_settings_service_certificate
    CHECK (service_certificate IS NULL OR (length(service_certificate) BETWEEN 1 AND 4000 AND service_certificate = btrim(service_certificate)
           AND replace(service_certificate, E'\n', '') !~ '[[:cntrl:]]'));
COMMENT ON COLUMN exit_settings.relieving_letter IS 'The relieving letter''s paragraphs with placeholders (Z-27e, D-14 (4)); null keeps the built-in wording.';
COMMENT ON COLUMN exit_settings.service_certificate IS 'The service certificate''s paragraphs with placeholders (Z-27e, D-14 (4)); null keeps the built-in wording.';
GRANT INSERT (relieving_letter, service_certificate), UPDATE (relieving_letter, service_certificate) ON exit_settings TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00151 Down is for local test databases only';
  END IF;
END
$$;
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
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
REVOKE UPDATE (relieving_letter, service_certificate), INSERT (relieving_letter, service_certificate) ON exit_settings FROM acube_app;
ALTER TABLE exit_settings DROP COLUMN relieving_letter, DROP COLUMN service_certificate;
DROP FUNCTION app.letterhead_image_key(uuid);
DROP TRIGGER b_legal_details_images ON organization_legal_details;
DROP FUNCTION app.legal_details_images_guard();
REVOKE UPDATE (logo_file_id, signature_file_id) ON organization_legal_details FROM acube_app;
ALTER TABLE organization_legal_details DROP COLUMN logo_file_id, DROP COLUMN signature_file_id;
-- +goose StatementEnd
