-- Migration 00066 (IMP-142, HR-008): self-service profile edits and change requests.
-- Provisional defaults under the owner's directive of 2026-12-13 (BUSINESS_RULE_DECISIONS.md,
-- "Profile changes"); BR-APR-001 stays open, so routing uses its provisional default.
--
-- 1. employees gains personal email, current and permanent address (text, city, PIN) and an
--    emergency contact (name, relation, phone): personal data, read through the existing own and
--    branch-scope policies. acube_app has no direct write on employees (G1R-F1), so two definer
--    functions write them:
--      app.app_update_own_contact(version, fields): the bound user's own record, only the
--        self-edit list (preferred name, mobile, personal email, current address, city and PIN,
--        emergency contact); any other key is 22023. Audits employee.contact_updated with the
--        field names, never the values.
--      app.app_set_employee_contact(employee, version, fields): employees.records.manage covering
--        the employee's branch, every contact field including the permanent address. Audits
--        employee.updated with the field names.
--    Both check the record's version (updated_at; ACB06 when stale) and answer the new one.
-- 2. employee_bank_accounts gains bank name, branch name and account type (savings, current or
--    salary), optional so that accounts added before stay valid.
-- 3. employee_change_requests: a request by the employee for a new bank account or a PAN. The
--    account number and PAN are sealed by the application with the field cipher (D4), bound to
--    the account the approval creates (account_id, generated at the request) or to the employee
--    (PAN), so the approval copies the ciphertext without opening it; the last 4 or 5 characters
--    are kept in clear. An optional proof is one of the employee's own documents (bank_proof for
--    a bank account, pan_card for a PAN). One pending request per type per employee. Each is
--    registered as an approval_requests row (employee.bank_change or employee.pan_change).
--    Writes: the employee inserts their own, pending; the employee cancels their own pending
--    request; a holder of employees.bank.manage covering the employee who is not the requester
--    approves or rejects it (a rejection needs a reason). Nothing else changes; nothing is
--    deleted. Reads: the employee, and holders of employees.bank.view or .manage covering them.
-- 4. Audit actions and three notification types (titles carry no bank or identity data).

-- +goose Up
-- Rule 4.
-- The database writes the contact edit's event (app_update_own_contact), so its name is reserved.
INSERT INTO app.database_audit_actions (action) VALUES ('employee.contact_updated');
INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.bank_change_requested'), ('employee.bank_change_approved'), ('employee.bank_change_rejected'), ('employee.bank_change_cancelled'),
  ('employee.pan_change_requested'), ('employee.pan_change_approved'), ('employee.pan_change_rejected'), ('employee.pan_change_cancelled'),
  ('employee.change_request_revealed');
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (40, 'profile.change_requested', 'approvals', 'A change to someone''s details is waiting for your decision', '/team/approvals', true, false, 'People', 'Details change to approve',
     'To the approver when someone asks to change their bank details or tax ID',
     'A change to someone''s details is waiting for you', 'Hi {first_name}, a change to an employee''s details at {company} is waiting for your decision.'),
  (41, 'profile.change_approved', 'system', 'Your change request was approved', '/me/profile', true, false, 'People', 'Details change approved',
     'When the change someone asked for is approved',
     'Your change request was approved', 'Hi {first_name}, the change you asked for was approved.'),
  (42, 'profile.change_rejected', 'system', 'Your change request was not approved', '/me/profile', true, false, 'People', 'Details change not approved',
     'When the change someone asked for is not approved',
     'Your change request was not approved', 'Hi {first_name}, the change you asked for was not approved. Sign in to see why.');

-- Rule 1.
ALTER TABLE employees
  ADD COLUMN personal_email             text CHECK (personal_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(personal_email) <= 320),
  ADD COLUMN current_address            text CHECK (length(btrim(current_address)) BETWEEN 1 AND 500),
  ADD COLUMN current_city               text CHECK (length(btrim(current_city)) BETWEEN 1 AND 100),
  ADD COLUMN current_pin                text CHECK (current_pin ~ '^[1-9][0-9]{5}$'),
  ADD COLUMN permanent_address          text CHECK (length(btrim(permanent_address)) BETWEEN 1 AND 500),
  ADD COLUMN permanent_city             text CHECK (length(btrim(permanent_city)) BETWEEN 1 AND 100),
  ADD COLUMN permanent_pin              text CHECK (permanent_pin ~ '^[1-9][0-9]{5}$'),
  ADD COLUMN emergency_contact_name     text CHECK (length(btrim(emergency_contact_name)) BETWEEN 1 AND 200),
  ADD COLUMN emergency_contact_relation text CHECK (length(btrim(emergency_contact_relation)) BETWEEN 1 AND 50),
  ADD COLUMN emergency_contact_phone    text CHECK (emergency_contact_phone ~ '^\+?[0-9 ()-]{6,20}$');
COMMENT ON COLUMN employees.personal_email IS 'Personal data (IMP-142): the employee''s own email; the employee edits it.';
COMMENT ON COLUMN employees.current_address IS 'Personal data (IMP-142): where the employee lives now, without city and PIN; the employee edits it.';
COMMENT ON COLUMN employees.current_city IS 'Personal data (IMP-142): the current address''s city; the employee edits it.';
COMMENT ON COLUMN employees.current_pin IS 'Personal data (IMP-142): the current address''s six-digit PIN code; the employee edits it.';
COMMENT ON COLUMN employees.permanent_address IS 'Personal data (IMP-142): the permanent address, without city and PIN; HR-owned.';
COMMENT ON COLUMN employees.permanent_city IS 'Personal data (IMP-142): the permanent address''s city; HR-owned.';
COMMENT ON COLUMN employees.permanent_pin IS 'Personal data (IMP-142): the permanent address''s six-digit PIN code; HR-owned.';
COMMENT ON COLUMN employees.emergency_contact_name IS 'Personal data (IMP-142): who to call in an emergency; the employee edits it.';
COMMENT ON COLUMN employees.emergency_contact_relation IS 'Personal data (IMP-142): the emergency contact''s relation to the employee.';
COMMENT ON COLUMN employees.emergency_contact_phone IS 'Personal data (IMP-142): the emergency contact''s phone.';

-- The writer both functions share: the listed fields from p_fields (a key present with null
-- clears it). The owner's rights only; acube_app never calls it.
-- +goose StatementBegin
CREATE FUNCTION app.write_employee_contact(p_tenant uuid, p_employee uuid, p_fields jsonb, p_allowed text[]) RETURNS public.employees
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE k text; e public.employees;
BEGIN
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN
    RAISE EXCEPTION 'contact fields are an object' USING ERRCODE = '22023';
  END IF;
  FOR k IN SELECT jsonb_object_keys(p_fields) LOOP
    IF NOT (k = ANY (p_allowed)) THEN
      RAISE EXCEPTION 'field % cannot be changed here', k USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(p_fields -> k) NOT IN ('string', 'null') THEN
      RAISE EXCEPTION 'field % is text', k USING ERRCODE = '22023';
    END IF;
  END LOOP;
  UPDATE public.employees x SET
    preferred_name = CASE WHEN p_fields ? 'preferred_name' THEN nullif(btrim(p_fields ->> 'preferred_name'), '') ELSE x.preferred_name END,
    mobile_phone = CASE WHEN p_fields ? 'mobile_phone' THEN nullif(btrim(p_fields ->> 'mobile_phone'), '') ELSE x.mobile_phone END,
    personal_email = CASE WHEN p_fields ? 'personal_email' THEN nullif(btrim(p_fields ->> 'personal_email'), '') ELSE x.personal_email END,
    current_address = CASE WHEN p_fields ? 'current_address' THEN nullif(btrim(p_fields ->> 'current_address'), '') ELSE x.current_address END,
    current_city = CASE WHEN p_fields ? 'current_city' THEN nullif(btrim(p_fields ->> 'current_city'), '') ELSE x.current_city END,
    current_pin = CASE WHEN p_fields ? 'current_pin' THEN nullif(btrim(p_fields ->> 'current_pin'), '') ELSE x.current_pin END,
    permanent_address = CASE WHEN p_fields ? 'permanent_address' THEN nullif(btrim(p_fields ->> 'permanent_address'), '') ELSE x.permanent_address END,
    permanent_city = CASE WHEN p_fields ? 'permanent_city' THEN nullif(btrim(p_fields ->> 'permanent_city'), '') ELSE x.permanent_city END,
    permanent_pin = CASE WHEN p_fields ? 'permanent_pin' THEN nullif(btrim(p_fields ->> 'permanent_pin'), '') ELSE x.permanent_pin END,
    emergency_contact_name = CASE WHEN p_fields ? 'emergency_contact_name' THEN nullif(btrim(p_fields ->> 'emergency_contact_name'), '') ELSE x.emergency_contact_name END,
    emergency_contact_relation = CASE WHEN p_fields ? 'emergency_contact_relation' THEN nullif(btrim(p_fields ->> 'emergency_contact_relation'), '') ELSE x.emergency_contact_relation END,
    emergency_contact_phone = CASE WHEN p_fields ? 'emergency_contact_phone' THEN nullif(btrim(p_fields ->> 'emergency_contact_phone'), '') ELSE x.emergency_contact_phone END
   WHERE x.tenant_id = p_tenant AND x.id = p_employee RETURNING x.* INTO e;
  RETURN e;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.write_employee_contact(uuid, uuid, jsonb, text[]) FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION app.app_update_own_contact(p_expected_updated_at timestamptz, p_fields jsonb) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e public.employees; v_changed jsonb := '[]'::jsonb; k text;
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
  e := app.write_employee_contact(b.tenant_id, e.id, p_fields, ARRAY['preferred_name', 'mobile_phone', 'personal_email', 'current_address',
    'current_city', 'current_pin', 'emergency_contact_name', 'emergency_contact_relation', 'emergency_contact_phone']);
  FOR k IN SELECT jsonb_object_keys(p_fields) ORDER BY 1 LOOP
    v_changed := v_changed || to_jsonb(k);
  END LOOP;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.contact_updated', 'employee', e.id, jsonb_build_object('fields', v_changed));
  RETURN e.updated_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_update_own_contact(timestamptz, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_update_own_contact(timestamptz, jsonb) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.app_set_employee_contact(p_employee_id uuid, p_expected_updated_at timestamptz, p_fields jsonb) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e public.employees; br uuid; d date; v_changed jsonb := '[]'::jsonb; k text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('employees.records.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO e FROM public.employees x WHERE x.tenant_id = b.tenant_id AND x.id = p_employee_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  d := app.company_today(b.tenant_id);
  SELECT p.branch_id INTO br FROM public.employee_positions p
   WHERE p.tenant_id = b.tenant_id AND p.employee_id = e.id
     AND p.effective_from <= d AND (p.effective_to IS NULL OR p.effective_to > d);
  IF NOT app.records_manage_covers(br) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF e.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'employee record is stale' USING ERRCODE = 'ACB06';
  END IF;
  e := app.write_employee_contact(b.tenant_id, e.id, p_fields, ARRAY['personal_email', 'current_address', 'current_city', 'current_pin',
    'permanent_address', 'permanent_city', 'permanent_pin', 'emergency_contact_name', 'emergency_contact_relation', 'emergency_contact_phone']);
  FOR k IN SELECT jsonb_object_keys(p_fields) ORDER BY 1 LOOP
    v_changed := v_changed || to_jsonb(k);
  END LOOP;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.updated', 'employee', e.id, jsonb_build_object('fields', v_changed));
  RETURN e.updated_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_set_employee_contact(uuid, timestamptz, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_employee_contact(uuid, timestamptz, jsonb) TO acube_app;

-- Rule 2.
ALTER TABLE employee_bank_accounts
  ADD COLUMN bank_name    text CHECK (length(btrim(bank_name)) BETWEEN 1 AND 100),
  ADD COLUMN branch_name  text CHECK (length(btrim(branch_name)) BETWEEN 1 AND 100),
  ADD COLUMN account_type text CHECK (account_type IN ('savings', 'current', 'salary'));
COMMENT ON COLUMN employee_bank_accounts.bank_name IS 'The bank''s name as the employee gave it (IMP-142); null for accounts added before.';
COMMENT ON COLUMN employee_bank_accounts.branch_name IS 'The bank branch, optional (IMP-142).';
COMMENT ON COLUMN employee_bank_accounts.account_type IS 'savings, current or salary (IMP-142); null for accounts added before.';

-- Rule 3.
CREATE TABLE employee_change_requests (
  id                        uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                 uuid NOT NULL REFERENCES tenants (id),
  employee_id               uuid NOT NULL,
  change_type               text NOT NULL CHECK (change_type IN ('bank_account', 'pan')),
  status                    text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by_user_id      uuid NOT NULL,
  note                      text CHECK (length(btrim(note)) BETWEEN 1 AND 500),
  account_id                uuid,
  account_holder_name       text CHECK (length(btrim(account_holder_name)) BETWEEN 1 AND 200),
  account_number_ciphertext bytea CHECK (octet_length(account_number_ciphertext) BETWEEN 16 AND 512),
  account_number_last4      text CHECK (account_number_last4 ~ '^[0-9]{4}$'),
  ifsc                      text CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_name                 text CHECK (length(btrim(bank_name)) BETWEEN 1 AND 100),
  branch_name               text CHECK (length(btrim(branch_name)) BETWEEN 1 AND 100),
  account_type              text CHECK (account_type IN ('savings', 'current', 'salary')),
  make_primary              boolean,
  pan_ciphertext            bytea CHECK (octet_length(pan_ciphertext) BETWEEN 16 AND 512),
  pan_last5                 text CHECK (pan_last5 ~ '^[0-9]{4}[A-Z]$'),
  proof_document_id         uuid,
  approval_request_id       uuid,
  decided_by_user_id        uuid,
  decided_at                timestamptz,
  decision_reason           text CHECK (length(btrim(decision_reason)) BETWEEN 1 AND 2000),
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  FOREIGN KEY (tenant_id, proof_document_id) REFERENCES employee_documents (tenant_id, id),
  CONSTRAINT employee_change_requests_bank CHECK ((change_type = 'bank_account') = (account_id IS NOT NULL AND account_holder_name IS NOT NULL
    AND account_number_ciphertext IS NOT NULL AND account_number_last4 IS NOT NULL AND ifsc IS NOT NULL AND bank_name IS NOT NULL
    AND account_type IS NOT NULL AND make_primary IS NOT NULL)),
  CONSTRAINT employee_change_requests_bank_only CHECK (change_type = 'bank_account' OR (account_id IS NULL AND account_holder_name IS NULL
    AND account_number_ciphertext IS NULL AND account_number_last4 IS NULL AND ifsc IS NULL AND bank_name IS NULL AND branch_name IS NULL
    AND account_type IS NULL AND make_primary IS NULL)),
  CONSTRAINT employee_change_requests_pan CHECK ((change_type = 'pan') = (pan_ciphertext IS NOT NULL AND pan_last5 IS NOT NULL)),
  CONSTRAINT employee_change_requests_decided CHECK ((status IN ('approved', 'rejected')) = (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT employee_change_requests_reason CHECK (status <> 'rejected' OR decision_reason IS NOT NULL),
  CONSTRAINT employee_change_requests_not_own CHECK (decided_by_user_id IS NULL OR decided_by_user_id <> requested_by_user_id)
);
CREATE UNIQUE INDEX employee_change_requests_one_pending ON employee_change_requests (tenant_id, employee_id, change_type) WHERE status = 'pending';
CREATE UNIQUE INDEX employee_change_requests_account ON employee_change_requests (tenant_id, account_id) WHERE account_id IS NOT NULL;
CREATE INDEX employee_change_requests_status_idx ON employee_change_requests (tenant_id, status, created_at);
SELECT app.apply_tenant_policy('employee_change_requests');
COMMENT ON TABLE employee_change_requests IS 'An employee''s request to add a bank account or change their PAN (IMP-142, HR-008), decided through the approvals inbox. Sensitive: the number and PAN are sealed; never deleted.';
COMMENT ON COLUMN employee_change_requests.change_type IS 'bank_account (a new account, optionally primary) or pan.';
COMMENT ON COLUMN employee_change_requests.status IS 'pending, approved, rejected (with decision_reason) or cancelled by the employee.';
COMMENT ON COLUMN employee_change_requests.requested_by_user_id IS 'The employee''s own user; never the one who decides.';
COMMENT ON COLUMN employee_change_requests.note IS 'Why the employee asks, optional.';
COMMENT ON COLUMN employee_change_requests.account_id IS 'The ID the approved account takes; the account number''s ciphertext is bound to it (D4).';
COMMENT ON COLUMN employee_change_requests.account_holder_name IS 'The name as per the bank.';
COMMENT ON COLUMN employee_change_requests.account_number_ciphertext IS 'The account number sealed with the field cipher, bound to the company and account_id (D4).';
COMMENT ON COLUMN employee_change_requests.account_number_last4 IS 'The account number''s last four digits, in clear for masked answers.';
COMMENT ON COLUMN employee_change_requests.ifsc IS 'The account''s IFSC.';
COMMENT ON COLUMN employee_change_requests.bank_name IS 'The bank''s name.';
COMMENT ON COLUMN employee_change_requests.branch_name IS 'The bank branch, optional.';
COMMENT ON COLUMN employee_change_requests.account_type IS 'savings, current or salary.';
COMMENT ON COLUMN employee_change_requests.make_primary IS 'Whether the approved account becomes the primary one, for salary.';
COMMENT ON COLUMN employee_change_requests.pan_ciphertext IS 'The PAN sealed with the field cipher, bound to the company and employee (D4).';
COMMENT ON COLUMN employee_change_requests.pan_last5 IS 'The PAN''s last five characters, in clear for masked answers.';
COMMENT ON COLUMN employee_change_requests.proof_document_id IS 'The employee''s own document offered as proof: bank_proof for an account, pan_card for a PAN.';
COMMENT ON COLUMN employee_change_requests.approval_request_id IS 'Its approval request (employee.bank_change or employee.pan_change).';
COMMENT ON COLUMN employee_change_requests.decided_by_user_id IS 'Who approved or rejected it.';
COMMENT ON COLUMN employee_change_requests.decided_at IS 'When it was approved or rejected.';
COMMENT ON COLUMN employee_change_requests.decision_reason IS 'Why it was rejected (required), or the approver''s comment.';

-- The guard fires before the checks (triggers fire by name).
-- +goose StatementBegin
CREATE FUNCTION app.employee_change_request_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.employee_change_request_verify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_change_request_guard(), app.employee_change_request_verify() FROM PUBLIC;
CREATE TRIGGER employee_change_requests_guard BEFORE INSERT OR UPDATE ON employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.employee_change_request_guard();
CREATE TRIGGER employee_change_requests_verify BEFORE INSERT OR UPDATE ON employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.employee_change_request_verify();
CREATE TRIGGER employee_change_requests_no_delete BEFORE DELETE ON employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER employee_change_requests_no_truncate BEFORE TRUNCATE ON employee_change_requests FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON employee_change_requests FROM acube_app;
GRANT SELECT ON employee_change_requests TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, change_type, note, account_id, account_holder_name, account_number_ciphertext, account_number_last4,
              ifsc, bank_name, branch_name, account_type, make_primary, pan_ciphertext, pan_last5, proof_document_id),
      UPDATE (status, decision_reason, approval_request_id) ON employee_change_requests TO acube_app;
CREATE POLICY employee_change_requests_select ON employee_change_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id)
         OR app.bound_user_covers_employee('employees.bank.view', employee_id)
         OR app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY employee_change_requests_insert ON employee_change_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY employee_change_requests_update ON employee_change_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.manage', employee_id))
  WITH CHECK (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.manage', employee_id));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00066 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE employee_change_requests;
DROP FUNCTION app.employee_change_request_guard();
DROP FUNCTION app.employee_change_request_verify();
ALTER TABLE employee_bank_accounts DROP COLUMN bank_name, DROP COLUMN branch_name, DROP COLUMN account_type;
DROP FUNCTION app.app_set_employee_contact(uuid, timestamptz, jsonb);
DROP FUNCTION app.app_update_own_contact(timestamptz, jsonb);
DROP FUNCTION app.write_employee_contact(uuid, uuid, jsonb, text[]);
ALTER TABLE employees DROP COLUMN personal_email, DROP COLUMN current_address, DROP COLUMN current_city, DROP COLUMN current_pin,
  DROP COLUMN permanent_address, DROP COLUMN permanent_city, DROP COLUMN permanent_pin,
  DROP COLUMN emergency_contact_name, DROP COLUMN emergency_contact_relation, DROP COLUMN emergency_contact_phone;
DELETE FROM app.notification_types WHERE notification_type IN ('profile.change_requested', 'profile.change_approved', 'profile.change_rejected');
DELETE FROM app.database_audit_actions WHERE action = 'employee.contact_updated';
DELETE FROM app.application_audit_actions WHERE action IN (
  'employee.bank_change_requested', 'employee.bank_change_approved', 'employee.bank_change_rejected', 'employee.bank_change_cancelled',
  'employee.pan_change_requested', 'employee.pan_change_approved', 'employee.pan_change_rejected', 'employee.pan_change_cancelled',
  'employee.change_request_revealed');
