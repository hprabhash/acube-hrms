-- +goose Up
-- Z-41e (IMP-345; KL-117): "Ask HR to change" carries the new value. A person asks for a new legal
-- name, birth date, gender or permanent address as a change request of type personal_details, one
-- field at a time (one pending per field), optionally with one of their own documents as proof. It
-- is decided in the approvals inbox (employee.detail_change) by an active holder of
-- employees.records.manage and approvals.decide covering them who did not ask (the provisional
-- approver default of BR-APR-001, as for bank and PAN changes); the approval writes the record.
-- Records holders see personal_details requests only, bank holders bank and PAN requests only. A
-- personal-data erasure deletes them with the other profile extras (profile_extras). Fields the
-- company decides (position, dates of service, codes) stay a help desk ticket naming the field.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

ALTER TABLE employee_change_requests
  DROP CONSTRAINT employee_change_requests_change_type_check,
  ADD CONSTRAINT employee_change_requests_change_type_check CHECK (change_type IN ('bank_account', 'pan', 'personal_details')),
  ADD COLUMN detail_field text CHECK (detail_field IN ('legal_name', 'birth_date', 'gender', 'permanent_address')),
  ADD COLUMN new_first_name text CHECK (length(btrim(new_first_name)) BETWEEN 1 AND 100),
  ADD COLUMN new_middle_name text CHECK (length(btrim(new_middle_name)) BETWEEN 1 AND 100),
  ADD COLUMN new_last_name text CHECK (length(btrim(new_last_name)) BETWEEN 1 AND 100),
  ADD COLUMN new_birth_date date CHECK (new_birth_date >= '1900-01-01'),
  ADD COLUMN new_gender text CHECK (new_gender IN ('female', 'male', 'other')),
  ADD COLUMN new_permanent_address text CHECK (length(btrim(new_permanent_address)) BETWEEN 1 AND 500),
  ADD COLUMN new_permanent_city text CHECK (length(btrim(new_permanent_city)) BETWEEN 1 AND 100),
  ADD COLUMN new_permanent_pin text CHECK (new_permanent_pin ~ '^[1-9][0-9]{5}$'),
  ADD CONSTRAINT employee_change_requests_details CHECK ((change_type = 'personal_details') = (detail_field IS NOT NULL)),
  ADD CONSTRAINT employee_change_requests_detail_values CHECK (CASE detail_field
    WHEN 'legal_name' THEN new_first_name IS NOT NULL AND new_last_name IS NOT NULL
                           AND num_nonnulls(new_birth_date, new_gender, new_permanent_address, new_permanent_city, new_permanent_pin) = 0
    WHEN 'birth_date' THEN new_birth_date IS NOT NULL
                           AND num_nonnulls(new_first_name, new_middle_name, new_last_name, new_gender, new_permanent_address, new_permanent_city, new_permanent_pin) = 0
    WHEN 'gender' THEN new_gender IS NOT NULL
                       AND num_nonnulls(new_first_name, new_middle_name, new_last_name, new_birth_date, new_permanent_address, new_permanent_city, new_permanent_pin) = 0
    WHEN 'permanent_address' THEN new_permanent_address IS NOT NULL AND new_permanent_city IS NOT NULL AND new_permanent_pin IS NOT NULL
                                  AND num_nonnulls(new_first_name, new_middle_name, new_last_name, new_birth_date, new_gender) = 0
    ELSE num_nonnulls(new_first_name, new_middle_name, new_last_name, new_birth_date, new_gender, new_permanent_address, new_permanent_city, new_permanent_pin) = 0
  END);
COMMENT ON COLUMN employee_change_requests.detail_field IS 'For personal_details: which field the person asks HR to change (Z-41e).';
DROP INDEX employee_change_requests_one_pending;
CREATE UNIQUE INDEX employee_change_requests_one_pending ON employee_change_requests (tenant_id, employee_id, change_type, coalesce(detail_field, ''))
  WHERE status = 'pending';
GRANT INSERT (detail_field, new_first_name, new_middle_name, new_last_name, new_birth_date, new_gender, new_permanent_address, new_permanent_city, new_permanent_pin) ON employee_change_requests TO acube_app;

ALTER POLICY employee_change_requests_select ON employee_change_requests USING (
    employee_id IN (SELECT app.bound_user_employees())
    OR (change_type <> 'personal_details'
        AND ((SELECT app.bound_user_all_scope('employees.bank.manage')) OR (SELECT app.bound_user_all_scope('employees.bank.view'))
             OR employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.view'))
             OR employee_id IN (SELECT app.bound_user_covered_employees('employees.bank.manage'))))
    OR (change_type = 'personal_details'
        AND ((SELECT app.bound_user_all_scope('employees.records.manage')) OR (SELECT app.bound_user_all_scope('employees.records.view'))
             OR employee_id IN (SELECT app.bound_user_covered_employees('employees.records.view'))
             OR employee_id IN (SELECT app.bound_user_covered_employees('employees.records.manage')))));
ALTER POLICY employee_change_requests_update ON employee_change_requests
  USING (app.bound_user_is_employee(employee_id)
    OR app.bound_user_covers_employee(CASE WHEN change_type = 'personal_details' THEN 'employees.records.manage' ELSE 'employees.bank.manage' END, employee_id))
  WITH CHECK (app.bound_user_is_employee(employee_id)
    OR app.bound_user_covers_employee(CASE WHEN change_type = 'personal_details' THEN 'employees.records.manage' ELSE 'employees.bank.manage' END, employee_id));

-- +goose StatementBegin
CREATE FUNCTION app.employee_change_request_no_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Only a personal-data erasure (app.erase_personal_data, run as the owner) removes a request for
  -- new personal details; bank and PAN requests are never deleted.
  IF current_user NOT IN ('acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer')
     AND OLD.change_type = 'personal_details'
     AND coalesce(current_setting('app.erasing_employee', true), '') = OLD.employee_id::text THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END
$$;
-- +goose StatementEnd
DROP TRIGGER employee_change_requests_no_delete ON employee_change_requests;
CREATE TRIGGER employee_change_requests_no_delete BEFORE DELETE ON employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.employee_change_request_no_delete();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.employee_change_request_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT app.bound_user_is_employee(NEW.employee_id) THEN
      RAISE EXCEPTION 'only the employee asks for a change to their own details' USING ERRCODE = '42501';
    END IF;
    IF NEW.status <> 'pending' OR NEW.decided_by_user_id IS NOT NULL OR NEW.decided_at IS NOT NULL OR NEW.decision_reason IS NOT NULL THEN
      RAISE EXCEPTION 'a change request starts pending' USING ERRCODE = '42501';
    END IF;
    NEW.requested_by_user_id := v_user; NEW.created_at := now(); NEW.updated_at := now();
    RETURN NEW;
  END IF;
  -- Only the status, the decision and the approval request link change.
  IF (NEW.id, NEW.tenant_id, NEW.employee_id, NEW.change_type, NEW.requested_by_user_id, NEW.note, NEW.account_id, NEW.account_holder_name,
      NEW.account_number_ciphertext, NEW.account_number_last4, NEW.ifsc, NEW.bank_name, NEW.branch_name, NEW.account_type, NEW.make_primary,
      NEW.pan_ciphertext, NEW.pan_last5, NEW.proof_document_id, NEW.created_at, NEW.detail_field, NEW.new_first_name, NEW.new_middle_name,
      NEW.new_last_name, NEW.new_birth_date, NEW.new_gender, NEW.new_permanent_address, NEW.new_permanent_city, NEW.new_permanent_pin)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.employee_id, OLD.change_type, OLD.requested_by_user_id, OLD.note, OLD.account_id, OLD.account_holder_name,
      OLD.account_number_ciphertext, OLD.account_number_last4, OLD.ifsc, OLD.bank_name, OLD.branch_name, OLD.account_type, OLD.make_primary,
      OLD.pan_ciphertext, OLD.pan_last5, OLD.proof_document_id, OLD.created_at, OLD.detail_field, OLD.new_first_name, OLD.new_middle_name,
      OLD.new_last_name, OLD.new_birth_date, OLD.new_gender, OLD.new_permanent_address, OLD.new_permanent_city, OLD.new_permanent_pin) THEN
    RAISE EXCEPTION 'a change request''s values never change' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  IF NEW.status = OLD.status THEN
    IF OLD.status = 'pending' AND OLD.approval_request_id IS NULL AND NEW.approval_request_id IS NOT NULL
       AND NEW.decided_by_user_id IS NULL AND NEW.decision_reason IS NULL AND v_user = OLD.requested_by_user_id THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'a change request moves only from pending' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'pending' OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id THEN
    RAISE EXCEPTION 'change request % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'cancelled' THEN
    IF v_user <> OLD.requested_by_user_id THEN
      RAISE EXCEPTION 'only the employee cancels their request' USING ERRCODE = '42501';
    END IF;
    NEW.decided_by_user_id := NULL; NEW.decided_at := NULL; NEW.decision_reason := NULL;
    RETURN NEW;
  END IF;
  IF v_user = OLD.requested_by_user_id OR app.bound_user_is_employee(OLD.employee_id)
     OR NOT app.bound_user_covers_employee(CASE WHEN OLD.change_type = 'personal_details' THEN 'employees.records.manage' ELSE 'employees.bank.manage' END, OLD.employee_id) THEN
    RAISE EXCEPTION 'a change request is decided by a bank details (or, for personal details, a records) manager who did not ask for it' USING ERRCODE = '42501';
  END IF;
  NEW.decided_by_user_id := v_user; NEW.decided_at := now();
  RETURN NEW;
END
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.employee_change_request_verify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF app.current_user_id() IS NULL OR TG_OP <> 'INSERT' OR NEW.proof_document_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.proof_document_id
                   AND d.employee_id = NEW.employee_id AND d.status <> 'rejected'
                   AND (NEW.change_type = 'personal_details' OR d.document_type = CASE NEW.change_type WHEN 'bank_account' THEN 'bank_proof' ELSE 'pan_card' END)) THEN
    RAISE EXCEPTION 'the proof is one of your own documents of the right type' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_step_role(p_step uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
           -- Never the requester, even one named as the approver (APR-006; Codex, IMP-158).
           WHEN r.requested_by_user_id = app.current_user_id() THEN NULL
           WHEN s.approver_user_id = app.current_user_id() THEN 'approver'
           WHEN s.status <> 'pending' OR r.status <> 'pending' THEN NULL
           WHEN EXISTS (SELECT 1 FROM public.approval_step_events e
                         WHERE e.tenant_id = s.tenant_id AND e.approval_step_id = s.id AND e.kind = 'escalated'
                           AND e.user_id = app.current_user_id()) THEN 'escalated'
           WHEN r.request_type NOT IN ('employee.bank_change', 'employee.pan_change', 'employee.detail_change')
                AND coalesce((SELECT x.delegation_enabled FROM public.approval_settings x WHERE x.tenant_id = s.tenant_id), true)
                AND EXISTS (SELECT 1 FROM public.approval_delegations d
                             WHERE d.tenant_id = s.tenant_id AND d.from_user_id = s.approver_user_id AND d.to_user_id = app.current_user_id()
                               AND d.cancelled_at IS NULL AND app.company_today(s.tenant_id) BETWEEN d.start_date AND d.end_date)
                AND app.user_has_use(s.tenant_id, app.current_user_id(), 'approvals.decide') THEN 'delegate'
         END
    FROM public.approval_steps s
    JOIN public.approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
   WHERE s.id = p_step AND s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_escalation_target(p_tenant uuid, p_type text, p_approver uuid, p_requester uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code = CASE p_type WHEN 'attendance.correction' THEN 'attendance.manage'
                                          WHEN 'exit.resignation' THEN 'exits.manage'
                                          WHEN 'employee.bank_change' THEN 'employees.bank.manage'
                                          WHEN 'employee.pan_change' THEN 'employees.bank.manage'
                                          WHEN 'employee.detail_change' THEN 'employees.records.manage'
                                          ELSE 'leave.manage' END
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = p_tenant AND ur.all_branches AND ur.user_id <> p_approver AND ur.user_id <> p_requester
     AND (p_type NOT IN ('employee.bank_change', 'employee.pan_change', 'employee.detail_change') OR app.user_has_use(p_tenant, ur.user_id, 'approvals.decide'))
   ORDER BY ur.user_id
   LIMIT 1
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_hr_target(p_tenant uuid, p_type text, p_request uuid, p_requester uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code = CASE p_type WHEN 'attendance.correction' THEN 'attendance.manage'
                                          WHEN 'exit.resignation' THEN 'exits.manage'
                                          WHEN 'employee.bank_change' THEN 'employees.bank.manage'
                                          WHEN 'employee.pan_change' THEN 'employees.bank.manage'
                                          WHEN 'employee.detail_change' THEN 'employees.records.manage'
                                          ELSE 'leave.manage' END
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = p_tenant AND ur.all_branches AND ur.user_id <> p_requester
     AND NOT EXISTS (SELECT 1 FROM public.approval_steps s
                      WHERE s.tenant_id = p_tenant AND s.approval_request_id = p_request
                        AND (s.approver_user_id = ur.user_id OR s.decided_by_user_id = ur.user_id))
     AND (p_type NOT IN ('employee.bank_change', 'employee.pan_change', 'employee.detail_change') OR app.user_has_use(p_tenant, ur.user_id, 'approvals.decide'))
   ORDER BY ur.user_id
   LIMIT 1
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erasure_counts(p_tenant uuid, p_employee uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT pg_catalog.jsonb_build_object(
    'erase', pg_catalog.jsonb_build_object(
      'contact_details', num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                                      e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                                      e.emergency_contact_relation, e.emergency_contact_phone)
                         + (SELECT count(*) FROM public.onboardings o WHERE o.tenant_id = e.tenant_id AND o.employee_id = e.id
                              AND o.personal_email <> app.erased_email()),
      'aadhaar', (SELECT count(*) FROM public.employee_aadhaar a WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_documents d WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type = 'aadhaar_card'
                      AND NOT EXISTS (SELECT 1 FROM public.employee_aadhaar a WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id)),
      'personal_documents', (SELECT count(*) FROM public.employee_documents d
                              WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type = ANY (app.personal_document_types(p_tenant))
                                AND NOT EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id)),
      'notifications', (SELECT count(*) FROM public.notifications n WHERE n.tenant_id = e.tenant_id AND e.user_id IS NOT NULL AND n.recipient_user_id = e.user_id),
      'helpdesk_tickets', (SELECT count(*) FROM public.helpdesk_tickets t
                            WHERE t.tenant_id = e.tenant_id AND (t.requester_employee_id = e.id OR (e.user_id IS NOT NULL AND t.requester_user_id = e.user_id))),
      'exit_interview', (SELECT count(*) FROM public.exit_interviews i JOIN public.exit_cases c ON c.tenant_id = i.tenant_id AND c.id = i.case_id
                          WHERE i.tenant_id = e.tenant_id AND c.employee_id = e.id AND c.status <> 'withdrawn' AND (i.notes IS NOT NULL OR i.rehire IS NOT NULL)),
      'profile_extras', (SELECT count(*) FROM public.employee_skills x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                        + (SELECT count(*) FROM public.employee_certifications x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                        + (SELECT count(*) FROM public.employee_passports x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                        + (SELECT count(*) FROM public.employee_visas x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                        + (SELECT count(*) FROM public.employee_change_requests x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id
                             AND x.change_type = 'personal_details')),
    'keep', pg_catalog.jsonb_build_object(
      'identity', 1,
      'payroll', (SELECT count(*) FROM public.payroll_run_lines l WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_bank_accounts b WHERE b.tenant_id = e.tenant_id AND b.employee_id = e.id),
      'tax', (SELECT count(*) FROM public.employee_tax_ids x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_declarations x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_proofs x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'pf_esi', (SELECT count(*) FROM public.employee_statutory_numbers x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'family', (SELECT count(*) FROM public.employee_family_members x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'settlements', (SELECT count(*) FROM public.exit_cases x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                     + (SELECT count(*) FROM public.settlements x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'employment_letters', (SELECT count(*) FROM public.employee_documents d
                              WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type <> 'aadhaar_card'
                                AND (NOT (d.document_type = ANY (app.personal_document_types(p_tenant)))
                                     OR EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id))),
      'work_records', (SELECT count(*) FROM public.attendance_punches x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.leave_requests x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.timesheet_weeks x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'audit', (SELECT count(*) FROM public.audit_events x WHERE x.tenant_id = e.tenant_id AND x.entity_id = e.id),
      'sign_in_account', CASE WHEN e.user_id IS NULL THEN 0 ELSE 1 END))
    FROM public.employees e
   WHERE e.tenant_id = p_tenant AND e.id = p_employee
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erase_personal_data(p_tenant uuid, p_employee uuid, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  e record;
  v_contact integer;
  v_aadhaar integer;
  v_docs integer;
  v_notes integer;
  v_tickets integer;
  v_interview integer;
  v_extras integer;
  v_n integer;
  v_ids uuid[];
  v_result jsonb;
BEGIN
  SELECT x.id, x.user_id, x.status INTO e FROM public.employees x WHERE x.tenant_id = p_tenant AND x.id = p_employee FOR UPDATE;
  IF e.id IS NULL OR e.status <> 'exited' THEN
    RAISE EXCEPTION 'only a former employee''s data is erased' USING ERRCODE = '23514';
  END IF;
  v_contact := app.clear_employee_contact(p_tenant, p_employee);
  DELETE FROM public.employee_aadhaar WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_aadhaar = ROW_COUNT;
  -- A card left without its digits (00081 removes it with them) goes too, counted with them.
  SELECT coalesce(array_agg(d.id), '{}') INTO v_ids FROM public.employee_documents d
   WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = 'aadhaar_card';
  v_aadhaar := v_aadhaar + app.delete_employee_documents(p_tenant, v_ids);
  SELECT coalesce(array_agg(d.id), '{}') INTO v_ids FROM public.employee_documents d
   WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = ANY (app.personal_document_types(p_tenant));
  v_docs := app.delete_employee_documents(p_tenant, v_ids);
  v_notes := 0;
  IF e.user_id IS NOT NULL THEN
    DELETE FROM public.notifications WHERE tenant_id = p_tenant AND recipient_user_id = e.user_id;
    GET DIAGNOSTICS v_notes = ROW_COUNT;
  END IF;
  SELECT coalesce(array_agg(t.id), '{}') INTO v_ids FROM public.helpdesk_tickets t
   WHERE t.tenant_id = p_tenant AND (t.requester_employee_id = p_employee OR (e.user_id IS NOT NULL AND t.requester_user_id = e.user_id));
  v_tickets := app.delete_helpdesk_tickets(p_tenant, v_ids);
  UPDATE public.exit_interviews i SET notes = NULL, rehire = NULL
    FROM public.exit_cases c
   WHERE i.tenant_id = p_tenant AND c.tenant_id = i.tenant_id AND c.id = i.case_id AND c.employee_id = p_employee
     AND c.status <> 'withdrawn' AND (i.notes IS NOT NULL OR i.rehire IS NOT NULL);
  GET DIAGNOSTICS v_interview = ROW_COUNT;
  -- Z-41d2 (IMP-344): skills, certifications, the passport and visas.
  DELETE FROM public.employee_skills WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_extras = ROW_COUNT;
  DELETE FROM public.employee_certifications WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_extras := v_extras + v_n;
  DELETE FROM public.employee_passports WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_extras := v_extras + v_n;
  DELETE FROM public.employee_visas WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_extras := v_extras + v_n;
  -- 00215 (Z-41e): their requests for new personal details, a pending one's approval withdrawn.
  UPDATE public.approval_requests r SET status = 'cancelled', decided_at = now()
    FROM public.employee_change_requests c
   WHERE c.tenant_id = p_tenant AND c.employee_id = p_employee AND c.change_type = 'personal_details' AND c.status = 'pending'
     AND r.tenant_id = c.tenant_id AND r.id = c.approval_request_id AND r.status = 'pending';
  PERFORM pg_catalog.set_config('app.erasing_employee', p_employee::text, true);
  DELETE FROM public.employee_change_requests WHERE tenant_id = p_tenant AND employee_id = p_employee AND change_type = 'personal_details';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_extras := v_extras + v_n;
  PERFORM pg_catalog.set_config('app.erasing_employee', '', true);
  v_result := pg_catalog.jsonb_build_object('contact_details', v_contact, 'aadhaar', v_aadhaar, 'personal_documents', v_docs,
                                            'notifications', v_notes, 'helpdesk_tickets', v_tickets, 'exit_interview', v_interview,
                                            'profile_extras', v_extras);
  PERFORM app.write_audit(p_tenant, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
                          'employee.personal_data_erased', 'employee', p_employee,
                          v_result || pg_catalog.jsonb_build_object('requestId', p_request::text));
  RETURN v_result;
END
$function$;
-- +goose StatementEnd

INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.detail_change_requested'), ('employee.detail_change_approved'), ('employee.detail_change_rejected'), ('employee.detail_change_cancelled');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00215 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action LIKE 'employee.detail_change\_%';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erase_personal_data(p_tenant uuid, p_employee uuid, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  e record;
  v_contact integer;
  v_aadhaar integer;
  v_docs integer;
  v_notes integer;
  v_tickets integer;
  v_interview integer;
  v_extras integer;
  v_n integer;
  v_ids uuid[];
  v_result jsonb;
BEGIN
  SELECT x.id, x.user_id, x.status INTO e FROM public.employees x WHERE x.tenant_id = p_tenant AND x.id = p_employee FOR UPDATE;
  IF e.id IS NULL OR e.status <> 'exited' THEN
    RAISE EXCEPTION 'only a former employee''s data is erased' USING ERRCODE = '23514';
  END IF;
  v_contact := app.clear_employee_contact(p_tenant, p_employee);
  DELETE FROM public.employee_aadhaar WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_aadhaar = ROW_COUNT;
  -- A card left without its digits (00081 removes it with them) goes too, counted with them.
  SELECT coalesce(array_agg(d.id), '{}') INTO v_ids FROM public.employee_documents d
   WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = 'aadhaar_card';
  v_aadhaar := v_aadhaar + app.delete_employee_documents(p_tenant, v_ids);
  SELECT coalesce(array_agg(d.id), '{}') INTO v_ids FROM public.employee_documents d
   WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = ANY (app.personal_document_types(p_tenant));
  v_docs := app.delete_employee_documents(p_tenant, v_ids);
  v_notes := 0;
  IF e.user_id IS NOT NULL THEN
    DELETE FROM public.notifications WHERE tenant_id = p_tenant AND recipient_user_id = e.user_id;
    GET DIAGNOSTICS v_notes = ROW_COUNT;
  END IF;
  SELECT coalesce(array_agg(t.id), '{}') INTO v_ids FROM public.helpdesk_tickets t
   WHERE t.tenant_id = p_tenant AND (t.requester_employee_id = p_employee OR (e.user_id IS NOT NULL AND t.requester_user_id = e.user_id));
  v_tickets := app.delete_helpdesk_tickets(p_tenant, v_ids);
  UPDATE public.exit_interviews i SET notes = NULL, rehire = NULL
    FROM public.exit_cases c
   WHERE i.tenant_id = p_tenant AND c.tenant_id = i.tenant_id AND c.id = i.case_id AND c.employee_id = p_employee
     AND c.status <> 'withdrawn' AND (i.notes IS NOT NULL OR i.rehire IS NOT NULL);
  GET DIAGNOSTICS v_interview = ROW_COUNT;
  -- Z-41d2 (IMP-344): skills, certifications, the passport and visas.
  DELETE FROM public.employee_skills WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_extras = ROW_COUNT;
  DELETE FROM public.employee_certifications WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_extras := v_extras + v_n;
  DELETE FROM public.employee_passports WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_extras := v_extras + v_n;
  DELETE FROM public.employee_visas WHERE tenant_id = p_tenant AND employee_id = p_employee;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_extras := v_extras + v_n;
  v_result := pg_catalog.jsonb_build_object('contact_details', v_contact, 'aadhaar', v_aadhaar, 'personal_documents', v_docs,
                                            'notifications', v_notes, 'helpdesk_tickets', v_tickets, 'exit_interview', v_interview,
                                            'profile_extras', v_extras);
  PERFORM app.write_audit(p_tenant, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
                          'employee.personal_data_erased', 'employee', p_employee,
                          v_result || pg_catalog.jsonb_build_object('requestId', p_request::text));
  RETURN v_result;
END
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erasure_counts(p_tenant uuid, p_employee uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT pg_catalog.jsonb_build_object(
    'erase', pg_catalog.jsonb_build_object(
      'contact_details', num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                                      e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                                      e.emergency_contact_relation, e.emergency_contact_phone)
                         + (SELECT count(*) FROM public.onboardings o WHERE o.tenant_id = e.tenant_id AND o.employee_id = e.id
                              AND o.personal_email <> app.erased_email()),
      'aadhaar', (SELECT count(*) FROM public.employee_aadhaar a WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_documents d WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type = 'aadhaar_card'
                      AND NOT EXISTS (SELECT 1 FROM public.employee_aadhaar a WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id)),
      'personal_documents', (SELECT count(*) FROM public.employee_documents d
                              WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type = ANY (app.personal_document_types(p_tenant))
                                AND NOT EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id)),
      'notifications', (SELECT count(*) FROM public.notifications n WHERE n.tenant_id = e.tenant_id AND e.user_id IS NOT NULL AND n.recipient_user_id = e.user_id),
      'helpdesk_tickets', (SELECT count(*) FROM public.helpdesk_tickets t
                            WHERE t.tenant_id = e.tenant_id AND (t.requester_employee_id = e.id OR (e.user_id IS NOT NULL AND t.requester_user_id = e.user_id))),
      'exit_interview', (SELECT count(*) FROM public.exit_interviews i JOIN public.exit_cases c ON c.tenant_id = i.tenant_id AND c.id = i.case_id
                          WHERE i.tenant_id = e.tenant_id AND c.employee_id = e.id AND c.status <> 'withdrawn' AND (i.notes IS NOT NULL OR i.rehire IS NOT NULL)),
      'profile_extras', (SELECT count(*) FROM public.employee_skills x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                        + (SELECT count(*) FROM public.employee_certifications x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                        + (SELECT count(*) FROM public.employee_passports x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                        + (SELECT count(*) FROM public.employee_visas x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)),
    'keep', pg_catalog.jsonb_build_object(
      'identity', 1,
      'payroll', (SELECT count(*) FROM public.payroll_run_lines l WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_bank_accounts b WHERE b.tenant_id = e.tenant_id AND b.employee_id = e.id),
      'tax', (SELECT count(*) FROM public.employee_tax_ids x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_declarations x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_proofs x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'pf_esi', (SELECT count(*) FROM public.employee_statutory_numbers x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'family', (SELECT count(*) FROM public.employee_family_members x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'settlements', (SELECT count(*) FROM public.exit_cases x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                     + (SELECT count(*) FROM public.settlements x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'employment_letters', (SELECT count(*) FROM public.employee_documents d
                              WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type <> 'aadhaar_card'
                                AND (NOT (d.document_type = ANY (app.personal_document_types(p_tenant)))
                                     OR EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id))),
      'work_records', (SELECT count(*) FROM public.attendance_punches x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.leave_requests x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.timesheet_weeks x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'audit', (SELECT count(*) FROM public.audit_events x WHERE x.tenant_id = e.tenant_id AND x.entity_id = e.id),
      'sign_in_account', CASE WHEN e.user_id IS NULL THEN 0 ELSE 1 END))
    FROM public.employees e
   WHERE e.tenant_id = p_tenant AND e.id = p_employee
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_hr_target(p_tenant uuid, p_type text, p_request uuid, p_requester uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code = CASE p_type WHEN 'attendance.correction' THEN 'attendance.manage'
                                          WHEN 'exit.resignation' THEN 'exits.manage'
                                          WHEN 'employee.bank_change' THEN 'employees.bank.manage'
                                          WHEN 'employee.pan_change' THEN 'employees.bank.manage'
                                          ELSE 'leave.manage' END
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = p_tenant AND ur.all_branches AND ur.user_id <> p_requester
     AND NOT EXISTS (SELECT 1 FROM public.approval_steps s
                      WHERE s.tenant_id = p_tenant AND s.approval_request_id = p_request
                        AND (s.approver_user_id = ur.user_id OR s.decided_by_user_id = ur.user_id))
     AND (p_type NOT IN ('employee.bank_change', 'employee.pan_change') OR app.user_has_use(p_tenant, ur.user_id, 'approvals.decide'))
   ORDER BY ur.user_id
   LIMIT 1
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_escalation_target(p_tenant uuid, p_type text, p_approver uuid, p_requester uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code = CASE p_type WHEN 'attendance.correction' THEN 'attendance.manage'
                                          WHEN 'exit.resignation' THEN 'exits.manage'
                                          WHEN 'employee.bank_change' THEN 'employees.bank.manage'
                                          WHEN 'employee.pan_change' THEN 'employees.bank.manage'
                                          ELSE 'leave.manage' END
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = p_tenant AND ur.all_branches AND ur.user_id <> p_approver AND ur.user_id <> p_requester
     AND (p_type NOT IN ('employee.bank_change', 'employee.pan_change') OR app.user_has_use(p_tenant, ur.user_id, 'approvals.decide'))
   ORDER BY ur.user_id
   LIMIT 1
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_step_role(p_step uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
           -- Never the requester, even one named as the approver (APR-006; Codex, IMP-158).
           WHEN r.requested_by_user_id = app.current_user_id() THEN NULL
           WHEN s.approver_user_id = app.current_user_id() THEN 'approver'
           WHEN s.status <> 'pending' OR r.status <> 'pending' THEN NULL
           WHEN EXISTS (SELECT 1 FROM public.approval_step_events e
                         WHERE e.tenant_id = s.tenant_id AND e.approval_step_id = s.id AND e.kind = 'escalated'
                           AND e.user_id = app.current_user_id()) THEN 'escalated'
           WHEN r.request_type NOT IN ('employee.bank_change', 'employee.pan_change')
                AND coalesce((SELECT x.delegation_enabled FROM public.approval_settings x WHERE x.tenant_id = s.tenant_id), true)
                AND EXISTS (SELECT 1 FROM public.approval_delegations d
                             WHERE d.tenant_id = s.tenant_id AND d.from_user_id = s.approver_user_id AND d.to_user_id = app.current_user_id()
                               AND d.cancelled_at IS NULL AND app.company_today(s.tenant_id) BETWEEN d.start_date AND d.end_date)
                AND app.user_has_use(s.tenant_id, app.current_user_id(), 'approvals.decide') THEN 'delegate'
         END
    FROM public.approval_steps s
    JOIN public.approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
   WHERE s.id = p_step AND s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.employee_change_request_verify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF app.current_user_id() IS NULL OR TG_OP <> 'INSERT' OR NEW.proof_document_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.proof_document_id
                   AND d.employee_id = NEW.employee_id AND d.status <> 'rejected'
                   AND d.document_type = CASE NEW.change_type WHEN 'bank_account' THEN 'bank_proof' ELSE 'pan_card' END) THEN
    RAISE EXCEPTION 'the proof is one of your own documents of the right type' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.employee_change_request_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT app.bound_user_is_employee(NEW.employee_id) THEN
      RAISE EXCEPTION 'only the employee asks for a change to their own details' USING ERRCODE = '42501';
    END IF;
    IF NEW.status <> 'pending' OR NEW.decided_by_user_id IS NOT NULL OR NEW.decided_at IS NOT NULL OR NEW.decision_reason IS NOT NULL THEN
      RAISE EXCEPTION 'a change request starts pending' USING ERRCODE = '42501';
    END IF;
    NEW.requested_by_user_id := v_user; NEW.created_at := now(); NEW.updated_at := now();
    RETURN NEW;
  END IF;
  -- Only the status, the decision and the approval request link change.
  IF (NEW.id, NEW.tenant_id, NEW.employee_id, NEW.change_type, NEW.requested_by_user_id, NEW.note, NEW.account_id, NEW.account_holder_name,
      NEW.account_number_ciphertext, NEW.account_number_last4, NEW.ifsc, NEW.bank_name, NEW.branch_name, NEW.account_type, NEW.make_primary,
      NEW.pan_ciphertext, NEW.pan_last5, NEW.proof_document_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.employee_id, OLD.change_type, OLD.requested_by_user_id, OLD.note, OLD.account_id, OLD.account_holder_name,
      OLD.account_number_ciphertext, OLD.account_number_last4, OLD.ifsc, OLD.bank_name, OLD.branch_name, OLD.account_type, OLD.make_primary,
      OLD.pan_ciphertext, OLD.pan_last5, OLD.proof_document_id, OLD.created_at) THEN
    RAISE EXCEPTION 'a change request''s values never change' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  IF NEW.status = OLD.status THEN
    IF OLD.status = 'pending' AND OLD.approval_request_id IS NULL AND NEW.approval_request_id IS NOT NULL
       AND NEW.decided_by_user_id IS NULL AND NEW.decision_reason IS NULL AND v_user = OLD.requested_by_user_id THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'a change request moves only from pending' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'pending' OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id THEN
    RAISE EXCEPTION 'change request % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'cancelled' THEN
    IF v_user <> OLD.requested_by_user_id THEN
      RAISE EXCEPTION 'only the employee cancels their request' USING ERRCODE = '42501';
    END IF;
    NEW.decided_by_user_id := NULL; NEW.decided_at := NULL; NEW.decision_reason := NULL;
    RETURN NEW;
  END IF;
  IF v_user = OLD.requested_by_user_id OR app.bound_user_is_employee(OLD.employee_id)
     OR NOT app.bound_user_covers_employee('employees.bank.manage', OLD.employee_id) THEN
    RAISE EXCEPTION 'a change request is decided by a bank details manager who did not ask for it' USING ERRCODE = '42501';
  END IF;
  NEW.decided_by_user_id := v_user; NEW.decided_at := now();
  RETURN NEW;
END
$function$;
-- +goose StatementEnd
ALTER TABLE employee_change_requests DISABLE TRIGGER employee_change_requests_no_delete;
DELETE FROM employee_change_requests WHERE change_type = 'personal_details';
DROP TRIGGER employee_change_requests_no_delete ON employee_change_requests;
CREATE TRIGGER employee_change_requests_no_delete BEFORE DELETE ON employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.reject_change();
DROP FUNCTION app.employee_change_request_no_delete();
ALTER POLICY employee_change_requests_select ON employee_change_requests USING ((( SELECT app.bound_user_all_scope('employees.bank.manage'::text) AS bound_user_all_scope) OR ( SELECT app.bound_user_all_scope('employees.bank.view'::text) AS bound_user_all_scope) OR ((employee_id IN ( SELECT app.bound_user_employees() AS bound_user_employees)) OR (employee_id IN ( SELECT app.bound_user_covered_employees('employees.bank.view'::text) AS bound_user_covered_employees)) OR (employee_id IN ( SELECT app.bound_user_covered_employees('employees.bank.manage'::text) AS bound_user_covered_employees)))));
ALTER POLICY employee_change_requests_update ON employee_change_requests USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id))) WITH CHECK ((app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)));
DROP INDEX employee_change_requests_one_pending;
CREATE UNIQUE INDEX employee_change_requests_one_pending ON employee_change_requests (tenant_id, employee_id, change_type) WHERE status = 'pending';
ALTER TABLE employee_change_requests
  DROP CONSTRAINT employee_change_requests_detail_values, DROP CONSTRAINT employee_change_requests_details,
  DROP COLUMN detail_field, DROP COLUMN new_first_name, DROP COLUMN new_middle_name, DROP COLUMN new_last_name, DROP COLUMN new_birth_date,
  DROP COLUMN new_gender, DROP COLUMN new_permanent_address, DROP COLUMN new_permanent_city, DROP COLUMN new_permanent_pin,
  DROP CONSTRAINT employee_change_requests_change_type_check,
  ADD CONSTRAINT employee_change_requests_change_type_check CHECK (change_type IN ('bank_account', 'pan'));
