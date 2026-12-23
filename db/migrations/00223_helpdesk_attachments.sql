-- Migration 00223 (Z-44b; KL-109; IMP-358): a help desk ticket's attachments. The requester or a
-- handler of the ticket's queue adds files of purpose ticket_attachment they uploaded and the scan
-- passed, up to five a ticket, while the ticket is active; append-only. The requester and the
-- ticket's handlers read them (app.bound_user_reads_file's new branch). The retention purge of
-- tickets removes them with their files, as for leave documents (00168).
--   1. helpdesk_ticket_files, its guard and policies.
--   2. app.bound_user_reads_file gains its ticket_attachment branch (as 00168 made it, plus the branch).
--   3. The audit action helpdesk.attachment_added.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
-- 1.
CREATE TABLE helpdesk_ticket_files (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  ticket_id  uuid NOT NULL,
  file_id    uuid NOT NULL,
  added_by   uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, file_id),
  -- The retention purge (app.delete_helpdesk_tickets, 00089) removes a ticket with its attachments.
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES helpdesk_tickets (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id),
  FOREIGN KEY (tenant_id, added_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE helpdesk_ticket_files IS 'Z-44b (KL-109; IMP-358): a help desk ticket''s attachments, files of purpose ticket_attachment the requester or a handler uploaded and the scan passed, at most five, added while the ticket is active; append-only.';
CREATE INDEX helpdesk_ticket_files_by_ticket ON helpdesk_ticket_files (tenant_id, ticket_id);
SELECT app.apply_tenant_policy('helpdesk_ticket_files');

-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_ticket_file_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  t record;
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds)
  END IF;
  NEW.added_by := v_user; NEW.created_at := now();
  SELECT x.requester_user_id, x.category, x.branch_id, app.helpdesk_ticket_state(x.tenant_id, x.status, x.resolved_at) AS state INTO t
    FROM public.helpdesk_tickets x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.ticket_id;
  IF NOT FOUND OR NOT (t.requester_user_id = v_user OR app.bound_user_handles_ticket(t.category, t.branch_id)) THEN
    RAISE EXCEPTION 'only the requester and the ticket''s handlers attach files' USING ERRCODE = '42501';
  END IF;
  IF t.state NOT IN ('open', 'in_progress', 'waiting') THEN
    RAISE EXCEPTION 'the ticket is %', t.state USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'ticket_attachment' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'attach a ready ticket_attachment file you uploaded' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.helpdesk_ticket_files x WHERE x.tenant_id = NEW.tenant_id AND x.ticket_id = NEW.ticket_id) >= 5 THEN
    RAISE EXCEPTION 'a ticket has at most five attachments' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.helpdesk_ticket_file_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER helpdesk_ticket_files_guard BEFORE INSERT ON helpdesk_ticket_files FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_file_guard();
CREATE TRIGGER helpdesk_ticket_files_no_update BEFORE UPDATE ON helpdesk_ticket_files FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER helpdesk_ticket_files_no_delete BEFORE DELETE ON helpdesk_ticket_files FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
CREATE TRIGGER helpdesk_ticket_files_no_truncate BEFORE TRUNCATE ON helpdesk_ticket_files FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_ticket_file_purged() RETURNS trigger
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
REVOKE EXECUTE ON FUNCTION app.helpdesk_ticket_file_purged() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER helpdesk_ticket_files_purged AFTER DELETE ON helpdesk_ticket_files FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_file_purged();

REVOKE ALL ON helpdesk_ticket_files FROM acube_app, acube_platform;
GRANT SELECT ON helpdesk_ticket_files TO acube_app;
GRANT INSERT (tenant_id, ticket_id, file_id) ON helpdesk_ticket_files TO acube_app;
-- Whoever reads the ticket (its own read policy applies in the subquery) reads its attachments.
CREATE POLICY helpdesk_ticket_files_select ON helpdesk_ticket_files AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.helpdesk_tickets t WHERE t.tenant_id = helpdesk_ticket_files.tenant_id AND t.id = helpdesk_ticket_files.ticket_id));
CREATE POLICY helpdesk_ticket_files_insert ON helpdesk_ticket_files AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM public.helpdesk_tickets t WHERE t.tenant_id = helpdesk_ticket_files.tenant_id AND t.id = helpdesk_ticket_files.ticket_id
                       AND (t.requester_user_id = app.current_user_id() OR app.bound_user_handles_ticket(t.category, t.branch_id))));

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
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
-- +goose StatementEnd

-- 3.
INSERT INTO app.application_audit_actions (action) VALUES ('helpdesk.attachment_added');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00223 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'helpdesk.attachment_added';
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
DROP TABLE helpdesk_ticket_files;
DROP FUNCTION app.helpdesk_ticket_file_purged();
DROP FUNCTION app.helpdesk_ticket_file_guard();
