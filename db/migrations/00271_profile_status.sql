-- The profile's presence, "Verified by HR" and Profile strength (UX-B-016, UX-B-019; owner
-- decisions D-80 (1), (2), (3), 2026-12-27):
-- * Profile strength (D-80 (1)): employee_record_settings.profile_strength_items, the items the
--   company counts, by default the ten of the decision (personal email, mobile, current address,
--   emergency contact, bank account, PAN, Aadhaar consent, education, family, one document);
--   editable by HR for all branches, versioned with the area (IMP-152).
-- * Verified by HR (D-80 (3)): employee_verifications, one row a person. A records manager covering
--   them marks it (the API audits it); an approved profile change, or a change of bank account,
--   PAN or address, clears it (cleared_at with the reason) through the triggers below, whoever
--   makes the change.
-- * user_presence (D-80 (2)): when each user was last active, written by app.app_note_presence()
--   at most once every 2 minutes as they use the app. It is kept apart from sessions, whose row is
--   written only when half the idle window has passed (TENANT_CONTEXT_DESIGN.md section 8), so a
--   read stays a read in all but one request in 2 minutes. Only the user's own row is readable;
--   nobody else's time is ever shown.
-- * app.employee_profile_signals(employee): whether the person was active in the last 5 minutes
--   (D-80 (2): seen within 5 minutes with a live web session; never a last-seen time), and which of the ten
--   items their record fills. Only for the caller's own record or one they read
--   (employees.records.view or .manage covering the person); otherwise nothing. The values are
--   yes or no only, never a bank account, PAN or Aadhaar value.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
ALTER TABLE employee_record_settings ADD COLUMN profile_strength_items text[] NOT NULL
  DEFAULT '{personal_email,mobile,current_address,emergency_contact,bank_account,pan,aadhaar_consent,education,family,document}'
  CONSTRAINT employee_record_settings_profile_strength_items_check CHECK (
    cardinality(profile_strength_items) BETWEEN 1 AND 10
    AND profile_strength_items <@ '{personal_email,mobile,current_address,emergency_contact,bank_account,pan,aadhaar_consent,education,family,document}'::text[]);
-- The API refuses an item named twice.
COMMENT ON COLUMN employee_record_settings.profile_strength_items IS 'D-80 (1): the items Profile strength counts, of personal_email, mobile, current_address, emergency_contact, bank_account, pan, aadhaar_consent, education, family, document (all ten by default).';
GRANT UPDATE (profile_strength_items) ON employee_record_settings TO acube_app;

CREATE TABLE employee_verifications (
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  employee_id    uuid NOT NULL,
  verified_at    timestamptz NOT NULL DEFAULT now(),
  verified_by    uuid NOT NULL,
  cleared_at     timestamptz,
  cleared_reason text CHECK (cleared_reason IN ('profile_change', 'bank_account', 'pan', 'address')),
  PRIMARY KEY (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id),
  CHECK ((cleared_at IS NULL) = (cleared_reason IS NULL)),
  CHECK (cleared_at IS NULL OR cleared_at >= verified_at)
);
COMMENT ON TABLE employee_verifications IS 'D-80 (3): "Verified by HR": who marked the person''s record checked and when; cleared (with the reason) by an approved profile change or a bank account, PAN or address change.';
SELECT app.apply_tenant_policy('employee_verifications');
REVOKE ALL ON employee_verifications FROM acube_app;
GRANT SELECT, INSERT (tenant_id, employee_id, verified_at, verified_by), UPDATE (verified_at, verified_by, cleared_at, cleared_reason) ON employee_verifications TO acube_app;
-- A records manager covering the person marks it, as themselves, now; clearing is the triggers'.
CREATE POLICY employee_verifications_insert ON employee_verifications AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (verified_by = app.current_user_id() AND app.current_user_covers_employee('employees.records.manage', employee_id));
CREATE POLICY employee_verifications_update ON employee_verifications AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.current_user_covers_employee('employees.records.manage', employee_id))
  WITH CHECK (verified_by = app.current_user_id() AND cleared_at IS NULL);

-- +goose StatementBegin
CREATE FUNCTION app.clear_employee_verification() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE who uuid;
BEGIN
  -- TG_ARGV[0] is the reason. Each table's fields are read only in its own branch.
  IF TG_TABLE_NAME = 'employees' THEN
    IF (NEW.current_address, NEW.current_city, NEW.current_pin, NEW.permanent_address, NEW.permanent_city, NEW.permanent_pin)
       IS NOT DISTINCT FROM (OLD.current_address, OLD.current_city, OLD.current_pin, OLD.permanent_address, OLD.permanent_city, OLD.permanent_pin) THEN
      RETURN NULL;
    END IF;
    who := NEW.id;
  ELSIF TG_TABLE_NAME = 'employee_change_requests' THEN
    -- A change request clears only when it is approved.
    IF NOT (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved') THEN
      RETURN NULL;
    END IF;
    who := NEW.employee_id;
  ELSE
    who := NEW.employee_id;
  END IF;
  UPDATE public.employee_verifications v SET cleared_at = greatest(now(), v.verified_at), cleared_reason = TG_ARGV[0]
   WHERE v.tenant_id = NEW.tenant_id AND v.employee_id = who AND v.cleared_at IS NULL;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.clear_employee_verification() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employee_verification_cleared AFTER UPDATE OF status ON employee_change_requests
  FOR EACH ROW EXECUTE FUNCTION app.clear_employee_verification('profile_change');
CREATE TRIGGER employee_verification_cleared AFTER INSERT OR UPDATE OF account_number_ciphertext, ifsc, account_holder_name, is_primary, closed_at ON employee_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION app.clear_employee_verification('bank_account');
CREATE TRIGGER employee_verification_cleared AFTER INSERT OR UPDATE OF pan_ciphertext ON employee_tax_ids
  FOR EACH ROW EXECUTE FUNCTION app.clear_employee_verification('pan');
CREATE TRIGGER employee_verification_cleared AFTER UPDATE OF current_address, current_city, current_pin, permanent_address, permanent_city, permanent_pin ON employees
  FOR EACH ROW EXECUTE FUNCTION app.clear_employee_verification('address');

CREATE TABLE user_presence (
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  user_id   uuid NOT NULL,
  seen_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE user_presence IS 'D-80 (2): when each user was last active in the app, kept to at most one write in 2 minutes; read only to say online (seen within 5 minutes), never shown as a time.';
SELECT app.apply_tenant_policy('user_presence');
REVOKE ALL ON user_presence FROM acube_app;
GRANT SELECT ON user_presence TO acube_app;
CREATE POLICY user_presence_select ON user_presence AS RESTRICTIVE FOR SELECT TO acube_app
  USING (user_id = app.current_user_id());

-- +goose StatementBegin
CREATE FUNCTION app.app_note_presence() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR b.user_id IS NULL THEN RETURN; END IF;
  INSERT INTO public.user_presence AS p (tenant_id, user_id, seen_at) VALUES (b.tenant_id, b.user_id, now())
  ON CONFLICT (tenant_id, user_id) DO UPDATE SET seen_at = now() WHERE p.seen_at < now() - interval '2 minutes';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_note_presence() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.app_note_presence() TO acube_app;
-- Signing in is activity too: a new web session notes its user.
-- +goose StatementBegin
CREATE FUNCTION app.note_presence_on_sign_in() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.purpose = 'web' AND NEW.user_id IS NOT NULL THEN
    INSERT INTO public.user_presence AS p (tenant_id, user_id, seen_at) VALUES (NEW.tenant_id, NEW.user_id, now())
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET seen_at = now();
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.note_presence_on_sign_in() FROM PUBLIC;
CREATE TRIGGER user_presence_on_sign_in AFTER INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION app.note_presence_on_sign_in();

-- +goose StatementBegin
CREATE FUNCTION app.employee_profile_signals(p_employee uuid) RETURNS TABLE (online boolean, filled text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); e public.employees%ROWTYPE;
BEGIN
  SELECT * INTO e FROM public.employees x WHERE x.tenant_id = t AND x.id = p_employee;
  IF NOT FOUND OR NOT (e.user_id IS NOT DISTINCT FROM app.current_user_id() AND e.user_id IS NOT NULL
      OR app.current_user_covers_employee('employees.records.view', p_employee)
      OR app.current_user_covers_employee('employees.records.manage', p_employee)) THEN
    RETURN;
  END IF;
  online := e.user_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.user_presence p WHERE p.tenant_id = t AND p.user_id = e.user_id AND p.seen_at > now() - interval '5 minutes')
    AND EXISTS (SELECT 1 FROM public.sessions s
      WHERE s.tenant_id = t AND s.user_id = e.user_id AND s.revoked_at IS NULL AND s.purpose = 'web'
        AND s.idle_expires_at > now() AND s.absolute_expires_at > now());
  filled := array_remove(ARRAY[
    CASE WHEN nullif(btrim(e.personal_email), '') IS NOT NULL THEN 'personal_email' END,
    CASE WHEN nullif(btrim(e.mobile_phone), '') IS NOT NULL THEN 'mobile' END,
    CASE WHEN nullif(btrim(e.current_address), '') IS NOT NULL THEN 'current_address' END,
    CASE WHEN nullif(btrim(e.emergency_contact_name), '') IS NOT NULL AND nullif(btrim(e.emergency_contact_phone), '') IS NOT NULL THEN 'emergency_contact' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.employee_bank_accounts b WHERE b.tenant_id = t AND b.employee_id = p_employee AND b.closed_at IS NULL) THEN 'bank_account' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.employee_tax_ids x WHERE x.tenant_id = t AND x.employee_id = p_employee) THEN 'pan' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.employee_aadhaar a WHERE a.tenant_id = t AND a.employee_id = p_employee AND a.consent_at IS NOT NULL) THEN 'aadhaar_consent' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.employee_qualifications q WHERE q.tenant_id = t AND q.employee_id = p_employee) THEN 'education' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.employee_family_members f WHERE f.tenant_id = t AND f.employee_id = p_employee) THEN 'family' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.employee_documents d WHERE d.tenant_id = t AND d.employee_id = p_employee AND d.status <> 'rejected') THEN 'document' END
  ], NULL);
  RETURN NEXT;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_profile_signals(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.employee_profile_signals(uuid) TO acube_app;

INSERT INTO app.application_audit_actions (action) VALUES ('employee.verified');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00271 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'employee.verified';
DROP FUNCTION app.employee_profile_signals(uuid);
DROP TRIGGER user_presence_on_sign_in ON sessions;
DROP FUNCTION app.note_presence_on_sign_in();
DROP FUNCTION app.app_note_presence();
DROP TABLE user_presence;
DROP TRIGGER employee_verification_cleared ON employees;
DROP TRIGGER employee_verification_cleared ON employee_tax_ids;
DROP TRIGGER employee_verification_cleared ON employee_bank_accounts;
DROP TRIGGER employee_verification_cleared ON employee_change_requests;
DROP FUNCTION app.clear_employee_verification();
DROP TABLE employee_verifications;
ALTER TABLE employee_record_settings DROP COLUMN profile_strength_items;
