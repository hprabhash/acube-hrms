-- +goose Up
-- Z-41d2 (IMP-344): a personal-data erasure (IMP-186) also takes the person's skills,
-- certifications, passport and visas (Z-41c1, Z-41d), counted as profile_extras, and its preview
-- shows the family members it keeps (family): their nominations back PF and gratuity claims, kept
-- with the statutory records (a provisional default). The functions are otherwise as in 00145.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00214 Down is for local test databases only';
  END IF;
END
$$;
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
                          WHERE i.tenant_id = e.tenant_id AND c.employee_id = e.id AND c.status <> 'withdrawn' AND (i.notes IS NOT NULL OR i.rehire IS NOT NULL))),
    'keep', pg_catalog.jsonb_build_object(
      'identity', 1,
      'payroll', (SELECT count(*) FROM public.payroll_run_lines l WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id)
                 + (SELECT count(*) FROM public.employee_bank_accounts b WHERE b.tenant_id = e.tenant_id AND b.employee_id = e.id),
      'tax', (SELECT count(*) FROM public.employee_tax_ids x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_declarations x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
             + (SELECT count(*) FROM public.tax_proofs x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'pf_esi', (SELECT count(*) FROM public.employee_statutory_numbers x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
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
  v_result := pg_catalog.jsonb_build_object('contact_details', v_contact, 'aadhaar', v_aadhaar, 'personal_documents', v_docs,
                                            'notifications', v_notes, 'helpdesk_tickets', v_tickets, 'exit_interview', v_interview);
  PERFORM app.write_audit(p_tenant, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
                          'employee.personal_data_erased', 'employee', p_employee,
                          v_result || pg_catalog.jsonb_build_object('requestId', p_request::text));
  RETURN v_result;
END
$function$;
-- +goose StatementEnd
