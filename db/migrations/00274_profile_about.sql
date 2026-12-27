-- A person's About paragraph on the profile (Profile.dc.html L1116-1131 "About"; UX-B-019; owner
-- decision D-79, 2026-12-27: the design's stored fields are built). The person writes it about
-- themself on My profile, at most 500 characters, plain text; those who read the person's record
-- read it. It is personal: erasure clears it with the contact details and counts it with them.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
ALTER TABLE employees ADD COLUMN about text CHECK (about = btrim(about) AND length(about) BETWEEN 1 AND 500);
COMMENT ON COLUMN employees.about IS 'UX-B-019: the person''s About paragraph, written by themself (app.app_set_own_about); personal, erased with the contact details.';

INSERT INTO app.database_audit_actions (action) VALUES ('employee.about_updated');

-- The caller's own paragraph, against the record's version; empty clears it. Audited.
-- +goose StatementBegin
CREATE FUNCTION app.app_set_own_about(p_expected_updated_at timestamptz, p_about text) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e public.employees;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO e FROM public.employees x WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF e.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'employee record is stale' USING ERRCODE = 'ACB06';
  END IF;
  UPDATE public.employees SET about = nullif(btrim(p_about), ''), updated_at = now()
   WHERE tenant_id = e.tenant_id AND id = e.id RETURNING * INTO e;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.about_updated', 'employee', e.id, '{}'::jsonb);
  RETURN e.updated_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_set_own_about(timestamptz, text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.app_set_own_about(timestamptz, text) TO acube_app;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.clear_employee_contact(p_tenant uuid, p_employee uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  n integer;
  o integer;
  v_prev text;
BEGIN
  SELECT num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                      e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                      e.emergency_contact_relation, e.emergency_contact_phone, e.about)
    INTO n FROM public.employees e WHERE e.tenant_id = p_tenant AND e.id = p_employee;
  n := coalesce(n, 0);
  IF n > 0 THEN
    UPDATE public.employees SET preferred_name = NULL, mobile_phone = NULL, personal_email = NULL, current_address = NULL,
           current_city = NULL, current_pin = NULL, permanent_address = NULL, permanent_city = NULL, permanent_pin = NULL,
           emergency_contact_name = NULL, emergency_contact_relation = NULL, emergency_contact_phone = NULL, about = NULL
     WHERE tenant_id = p_tenant AND id = p_employee;
  END IF;
  -- The personal email the onboarding was sent to (NOT NULL there): replaced by a placeholder that
  -- never reaches anyone, past the onboarding guards (app.retention_purging).
  SELECT count(*) INTO o FROM public.onboardings x
   WHERE x.tenant_id = p_tenant AND x.employee_id = p_employee AND x.personal_email <> app.erased_email();
  IF o > 0 THEN
    v_prev := coalesce(current_setting('app.retention_purge', true), '');
    PERFORM set_config('app.retention_purge', 'on', true);
    UPDATE public.onboardings SET personal_email = app.erased_email()
     WHERE tenant_id = p_tenant AND employee_id = p_employee AND personal_email <> app.erased_email();
    PERFORM set_config('app.retention_purge', v_prev, true);
  END IF;
  RETURN n + o;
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
                                      e.emergency_contact_relation, e.emergency_contact_phone, e.about)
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00274 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.clear_employee_contact(p_tenant uuid, p_employee uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  n integer;
  o integer;
  v_prev text;
BEGIN
  SELECT num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                      e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                      e.emergency_contact_relation, e.emergency_contact_phone)
    INTO n FROM public.employees e WHERE e.tenant_id = p_tenant AND e.id = p_employee;
  n := coalesce(n, 0);
  IF n > 0 THEN
    UPDATE public.employees SET preferred_name = NULL, mobile_phone = NULL, personal_email = NULL, current_address = NULL,
           current_city = NULL, current_pin = NULL, permanent_address = NULL, permanent_city = NULL, permanent_pin = NULL,
           emergency_contact_name = NULL, emergency_contact_relation = NULL, emergency_contact_phone = NULL
     WHERE tenant_id = p_tenant AND id = p_employee;
  END IF;
  -- The personal email the onboarding was sent to (NOT NULL there): replaced by a placeholder that
  -- never reaches anyone, past the onboarding guards (app.retention_purging).
  SELECT count(*) INTO o FROM public.onboardings x
   WHERE x.tenant_id = p_tenant AND x.employee_id = p_employee AND x.personal_email <> app.erased_email();
  IF o > 0 THEN
    v_prev := coalesce(current_setting('app.retention_purge', true), '');
    PERFORM set_config('app.retention_purge', 'on', true);
    UPDATE public.onboardings SET personal_email = app.erased_email()
     WHERE tenant_id = p_tenant AND employee_id = p_employee AND personal_email <> app.erased_email();
    PERFORM set_config('app.retention_purge', v_prev, true);
  END IF;
  RETURN n + o;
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

DROP FUNCTION app.app_set_own_about(timestamptz, text);
DELETE FROM app.database_audit_actions WHERE action = 'employee.about_updated';
ALTER TABLE employees DROP COLUMN about;
