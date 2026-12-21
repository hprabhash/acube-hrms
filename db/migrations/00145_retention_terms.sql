-- Z-42 (owner decision D-19, 2026-12-20; KL-173): the retention terms become per company and are
-- confirmed and locked by the legal adviser, with D-10's confirm-and-lock control.
-- * retention_terms: a company's own covers text, legal basis, date basis and recommended period
--   (a suggestion only) for a category; without a row the platform default applies.
-- * retention_erasure_documents: the document types an erasure (and the documents category)
--   removes; without a row the default list. The Aadhaar card keeps its own rule.
-- * retention_terms_confirmations: the adviser's confirm-and-lock of what they read (SHA-256 of
--   the company's terms). privacy.retention.confirm (sensitive) confirms; no default role uses it,
--   the Organization admin may assign it. While confirmed, only the adviser changes the terms, and
--   each change of theirs is recorded as confirmed by them.
-- Retention periods themselves stay the company's setting (retention_settings). Nothing claims
-- compliance: until confirmed the screens say "Owner-approved; awaiting legal adviser confirmation".

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('privacy.retention.confirm', 'tenant', 'admin_assignable', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('org_admin', 'privacy.retention.confirm', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'privacy.retention.confirm'
ON CONFLICT DO NOTHING;

INSERT INTO app.database_audit_actions (action) VALUES ('retention_terms.updated'), ('retention_terms.confirmed');

CREATE TABLE retention_terms (
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  category           text NOT NULL REFERENCES app.retention_categories (key),
  covers             text NOT NULL CHECK (length(covers) BETWEEN 1 AND 500),
  legal_basis        text NOT NULL CHECK (length(legal_basis) BETWEEN 1 AND 600),
  counts_from        text CHECK (length(counts_from) BETWEEN 1 AND 200),
  recommended_months smallint CHECK (recommended_months BETWEEN 1 AND 1200),
  updated_by         uuid NOT NULL,
  updated_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, category),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE retention_terms IS 'A company''s own retention terms for a category (Z-42, D-19): what it covers, the legal basis, the date it counts from and a recommended period shown as a suggestion only. No row: the platform default (app.retention_categories). Written only through app.set_retention_terms.';
SELECT app.apply_tenant_policy('retention_terms');

CREATE TABLE retention_erasure_documents (
  tenant_id      uuid PRIMARY KEY REFERENCES tenants (id),
  document_types text[] NOT NULL CHECK (cardinality(document_types) <= 20),
  updated_by     uuid NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE retention_erasure_documents IS 'The employee document types an erasure and the documents category remove, per company (Z-42, D-19). No row: app.personal_document_types(). Never the Aadhaar card (its own rule).';
SELECT app.apply_tenant_policy('retention_erasure_documents');

CREATE TABLE retention_terms_confirmations (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  terms_sha    text NOT NULL CHECK (terms_sha ~ '^[0-9a-f]{64}$'),
  confirmed_by uuid NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, confirmed_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX retention_terms_confirmations_idx ON retention_terms_confirmations (tenant_id, confirmed_at DESC);
COMMENT ON TABLE retention_terms_confirmations IS 'The legal adviser''s confirm-and-lock of a company''s retention terms (Z-42, D-19): the SHA-256 of the terms they read. Append-only; written only through the functions.';
SELECT app.apply_tenant_policy('retention_terms_confirmations');
CREATE TRIGGER retention_terms_confirmations_append_only BEFORE UPDATE OR DELETE ON retention_terms_confirmations FOR EACH ROW EXECUTE FUNCTION app.reject_change();
-- No grants: read and written only through the functions below.

-- The document types an erasure may remove: every employee document type but the Aadhaar card.
-- +goose StatementBegin
CREATE FUNCTION app.erasable_document_types() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ARRAY['offer_letter', 'appointment_letter', 'pan_card', 'passport', 'degree_certificate', 'experience_letter',
               'relieving_letter', 'address_proof', 'bank_proof', 'other']
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.erasable_document_types() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.erasable_document_types() TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.personal_document_types(p_tenant uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT d.document_types FROM public.retention_erasure_documents d WHERE d.tenant_id = p_tenant),
                  app.personal_document_types())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.personal_document_types(uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.personal_document_types(uuid) IS 'The document types an erasure and the documents category remove for a company (Z-42): its own list, else the default. Internal.';

-- The company's terms, merged over the defaults.
-- +goose StatementBegin
CREATE FUNCTION app.company_retention_terms()
RETURNS TABLE (key text, kind text, title text, covers text, counts_from text, legal_basis text, source text, sort_order smallint,
               recommended_months smallint, customised boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.key, c.kind, c.title, coalesce(t.covers, c.covers), CASE WHEN c.kind = 'setting' THEN coalesce(t.counts_from, c.counts_from) END,
         coalesce(t.legal_basis, c.legal_basis), c.source, c.sort_order, t.recommended_months, t.category IS NOT NULL
    FROM app.retention_categories c
    LEFT JOIN public.retention_terms t ON t.tenant_id = app.current_tenant_id() AND t.category = c.key
   WHERE app.current_tenant_id() IS NOT NULL
   ORDER BY c.sort_order
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.company_retention_terms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.company_retention_terms() TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.retention_terms_sha(p_tenant uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'terms', (SELECT jsonb_agg(jsonb_build_object('key', c.key, 'covers', coalesce(t.covers, c.covers),
                'counts_from', CASE WHEN c.kind = 'setting' THEN coalesce(t.counts_from, c.counts_from) END,
                'legal_basis', coalesce(t.legal_basis, c.legal_basis), 'recommended_months', t.recommended_months) ORDER BY c.sort_order)
                FROM app.retention_categories c
                LEFT JOIN public.retention_terms t ON t.tenant_id = p_tenant AND t.category = c.key),
    'erasure_documents', to_jsonb(app.personal_document_types(p_tenant)))::text, 'UTF8')), 'hex')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_terms_sha(uuid) FROM PUBLIC, acube_app, acube_platform;

-- The status: the terms' fingerprint, the erasure documents and the confirmation in force (the
-- latest one whose fingerprint is the current terms').
-- +goose StatementBegin
CREATE FUNCTION app.company_retention_status()
RETURNS TABLE (terms_sha text, erasure_document_types text[], confirmed_by uuid, confirmed_by_name text, confirmed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id(); v_sha text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  v_sha := app.retention_terms_sha(v_tenant);
  RETURN QUERY
  SELECT v_sha, app.personal_document_types(v_tenant), c.confirmed_by, u.display_name, c.confirmed_at
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (SELECT x.confirmed_by, x.confirmed_at FROM public.retention_terms_confirmations x
                        WHERE x.tenant_id = v_tenant AND x.terms_sha = v_sha ORDER BY x.confirmed_at DESC LIMIT 1) c ON true
    LEFT JOIN public.users u ON u.tenant_id = v_tenant AND u.id = c.confirmed_by;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.company_retention_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.company_retention_status() TO acube_app;

-- Who may change the terms now: the adviser always; the settings holder until they are confirmed.
-- +goose StatementBegin
CREATE FUNCTION app.retention_terms_writer(p_tenant uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_locked boolean;
BEGIN
  v_locked := EXISTS (SELECT 1 FROM public.retention_terms_confirmations c WHERE c.tenant_id = p_tenant);
  RETURN app.current_user_has_permission('privacy.retention.confirm')
      OR (NOT v_locked AND app.current_user_has_permission('organization.settings.manage'));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_terms_writer(uuid) FROM PUBLIC, acube_app, acube_platform;

-- After an adviser's change the terms stay confirmed (D-10's rule).
-- +goose StatementBegin
CREATE FUNCTION app.retention_terms_changed(p_tenant uuid, p_user uuid, p_detail jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_locked boolean; cid uuid;
BEGIN
  v_locked := EXISTS (SELECT 1 FROM public.retention_terms_confirmations c WHERE c.tenant_id = p_tenant);
  PERFORM app.write_audit(p_tenant, 'user', p_user, 'retention_terms.updated', 'retention_terms', NULL,
    p_detail || jsonb_build_object('confirmed', v_locked));
  IF v_locked THEN
    INSERT INTO public.retention_terms_confirmations (tenant_id, terms_sha, confirmed_by)
    VALUES (p_tenant, app.retention_terms_sha(p_tenant), p_user) RETURNING id INTO cid;
    PERFORM app.write_audit(p_tenant, 'user', p_user, 'retention_terms.confirmed', 'retention_terms_confirmation', cid,
      jsonb_build_object('terms_sha', app.retention_terms_sha(p_tenant), 'with_change', true));
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.retention_terms_changed(uuid, uuid, jsonb) FROM PUBLIC, acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.set_retention_terms(p_category text, p_covers text, p_legal_basis text, p_counts_from text, p_recommended_months smallint)
RETURNS app.action_outcome
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; c record; cur record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT app.retention_terms_writer(b.tenant_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO c FROM app.retention_categories rc WHERE rc.key = p_category;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such category' USING ERRCODE = '22023';
  END IF;
  p_covers := nullif(btrim(p_covers), ''); p_legal_basis := nullif(btrim(p_legal_basis), ''); p_counts_from := nullif(btrim(p_counts_from), '');
  IF p_covers IS NULL OR length(p_covers) > 500 OR p_legal_basis IS NULL OR length(p_legal_basis) > 600 THEN
    RAISE EXCEPTION 'what it covers (up to 500) and the legal basis (up to 600) are required' USING ERRCODE = '22023';
  END IF;
  IF c.kind = 'setting' THEN
    IF p_counts_from IS NULL OR length(p_counts_from) > 200 THEN
      RAISE EXCEPTION 'the date it counts from is required (up to 200)' USING ERRCODE = '22023';
    END IF;
    IF p_recommended_months IS NOT NULL AND p_recommended_months NOT BETWEEN 1 AND 1200 THEN
      RAISE EXCEPTION 'a recommended period is 1 to 1200 months' USING ERRCODE = '22023';
    END IF;
  ELSIF p_counts_from IS NOT NULL OR p_recommended_months IS NOT NULL THEN
    RAISE EXCEPTION 'a kept or fixed category has no date basis or period' USING ERRCODE = '22023';
  END IF;
  SELECT t.covers, t.legal_basis, t.counts_from, t.recommended_months INTO cur FROM app.company_retention_terms() t WHERE t.key = p_category;
  IF cur.covers = p_covers AND cur.legal_basis = p_legal_basis AND cur.counts_from IS NOT DISTINCT FROM p_counts_from
     AND cur.recommended_months IS NOT DISTINCT FROM p_recommended_months THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  INSERT INTO public.retention_terms (tenant_id, category, covers, legal_basis, counts_from, recommended_months, updated_by)
  VALUES (b.tenant_id, p_category, p_covers, p_legal_basis, p_counts_from, p_recommended_months, b.user_id)
  ON CONFLICT (tenant_id, category) DO UPDATE SET covers = EXCLUDED.covers, legal_basis = EXCLUDED.legal_basis,
    counts_from = EXCLUDED.counts_from, recommended_months = EXCLUDED.recommended_months, updated_by = EXCLUDED.updated_by,
    updated_at = clock_timestamp();
  PERFORM app.retention_terms_changed(b.tenant_id, b.user_id, jsonb_build_object('category', p_category,
    'recommended_months', p_recommended_months));
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.set_retention_terms(text, text, text, text, smallint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.set_retention_terms(text, text, text, text, smallint) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.set_erasure_document_types(p_types text[]) RETURNS app.action_outcome
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v_types text[];
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT app.retention_terms_writer(b.tenant_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_types IS NULL OR array_position(p_types, NULL) IS NOT NULL OR NOT (p_types <@ app.erasable_document_types()) THEN
    RAISE EXCEPTION 'only document types an erasure may remove (never the Aadhaar card)' USING ERRCODE = '22023';
  END IF;
  -- Kept in the catalogue's order, once each.
  SELECT coalesce(array_agg(t ORDER BY o), '{}') INTO v_types FROM unnest(app.erasable_document_types()) WITH ORDINALITY AS x (t, o) WHERE t = ANY (p_types);
  IF v_types = app.personal_document_types(b.tenant_id) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  INSERT INTO public.retention_erasure_documents (tenant_id, document_types, updated_by) VALUES (b.tenant_id, v_types, b.user_id)
  ON CONFLICT (tenant_id) DO UPDATE SET document_types = EXCLUDED.document_types, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp();
  PERFORM app.retention_terms_changed(b.tenant_id, b.user_id, jsonb_build_object('erasure_document_types', to_jsonb(v_types)));
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.set_erasure_document_types(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.set_erasure_document_types(text[]) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.confirm_retention_terms(p_terms_sha text) RETURNS app.action_outcome
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v_sha text; cid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('privacy.retention.confirm') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  v_sha := app.retention_terms_sha(b.tenant_id);
  IF p_terms_sha IS DISTINCT FROM v_sha THEN
    RETURN ROW('conflict', 'changed', NULL)::app.action_outcome;
  END IF;
  IF EXISTS (SELECT 1 FROM public.retention_terms_confirmations c WHERE c.tenant_id = b.tenant_id AND c.terms_sha = v_sha) THEN
    RETURN ROW('conflict', 'already_confirmed', NULL)::app.action_outcome;
  END IF;
  INSERT INTO public.retention_terms_confirmations (tenant_id, terms_sha, confirmed_by) VALUES (b.tenant_id, v_sha, b.user_id) RETURNING id INTO cid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'retention_terms.confirmed', 'retention_terms_confirmation', cid,
    jsonb_build_object('terms_sha', v_sha, 'with_change', false));
  RETURN ROW('done', NULL, cid)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.confirm_retention_terms(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.confirm_retention_terms(text) TO acube_app;

-- The purge and the erasure follow the company's document list (as 00089 made them, otherwise).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.retention_purge(p_tenant uuid, p_key text, p_cutoff date, p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n integer := 0;
  m integer := 0;
  v_ids uuid[];
  v_closed date;
  v_from timestamptz;
  v_tz text;
BEGIN
  IF p_cutoff IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100000 THEN
    RAISE EXCEPTION 'give a cutoff and a limit of 1 to 100000' USING ERRCODE = '22023';
  END IF;
  SELECT tn.timezone INTO v_tz FROM public.tenants tn WHERE tn.id = p_tenant;
  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'no such company' USING ERRCODE = '22023';
  END IF;
  v_from := p_cutoff::timestamp AT TIME ZONE v_tz;
  v_closed := app.policy_closed_through_of(p_tenant, 'payroll');
  -- Never past a month without an approved or disbursed regular run (an open run, or one not made, before
  -- a later approved month): attendance and leave stay until every month up to them is paid.
  SELECT least(v_closed, min(m.m)::date - 1) INTO v_closed
    FROM generate_series((SELECT min(r.period) FROM public.payroll_runs r WHERE r.tenant_id = p_tenant AND r.kind = 'regular')::timestamp,
                         date_trunc('month', v_closed)::timestamp, interval '1 month') m(m)
   WHERE NOT EXISTS (SELECT 1 FROM public.payroll_runs r
                      WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.period = m.m::date AND r.status IN ('approved', 'disbursed'));
  PERFORM set_config('app.retention_purge', 'on', true);
  CASE p_key
    WHEN 'attendance' THEN
      IF v_closed IS NOT NULL THEN
        WITH d AS (DELETE FROM public.attendance_punches x
                    WHERE x.tenant_id = p_tenant AND x.id IN (
                      SELECT y.id FROM public.attendance_punches y
                       WHERE y.tenant_id = p_tenant AND y.work_date < p_cutoff AND y.work_date <= v_closed
                       ORDER BY y.work_date LIMIT p_limit)
                   RETURNING 1)
        SELECT count(*) INTO n FROM d;
        IF n < p_limit THEN
          WITH d AS (DELETE FROM public.attendance_corrections x
                      WHERE x.tenant_id = p_tenant AND x.id IN (
                        SELECT y.id FROM public.attendance_corrections y
                         WHERE y.tenant_id = p_tenant AND y.status <> 'pending' AND y.work_date < p_cutoff AND y.work_date <= v_closed
                         ORDER BY y.work_date LIMIT p_limit - n)
                     RETURNING 1)
          SELECT count(*) INTO m FROM d;
          n := n + m;
        END IF;
      END IF;
    WHEN 'leave' THEN
      IF v_closed IS NOT NULL THEN
        SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
          SELECT r.id FROM public.leave_requests r
           WHERE r.tenant_id = p_tenant AND r.status <> 'pending' AND r.end_date < p_cutoff AND r.end_date <= v_closed
             AND EXISTS (SELECT 1 FROM public.leave_year_closings c
                          WHERE c.tenant_id = r.tenant_id AND c.year >= extract(year FROM r.end_date)::integer)
           ORDER BY r.end_date LIMIT p_limit) y;
        DELETE FROM public.leave_refusals WHERE tenant_id = p_tenant AND leave_request_id = ANY (v_ids);
        DELETE FROM public.leave_requests WHERE tenant_id = p_tenant AND id = ANY (v_ids);
        GET DIAGNOSTICS n = ROW_COUNT;
      END IF;
    WHEN 'timesheets' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT w.id FROM public.timesheet_weeks w
         WHERE w.tenant_id = p_tenant AND w.status <> 'submitted' AND w.week_start + 6 < p_cutoff
         ORDER BY w.week_start LIMIT p_limit) y;
      DELETE FROM public.timesheet_entries WHERE tenant_id = p_tenant AND week_id = ANY (v_ids);
      DELETE FROM public.timesheet_weeks WHERE tenant_id = p_tenant AND id = ANY (v_ids);
      GET DIAGNOSTICS n = ROW_COUNT;
    WHEN 'helpdesk' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT t.id FROM public.helpdesk_tickets t
         WHERE t.tenant_id = p_tenant AND t.status = 'closed' AND t.closed_at < v_from
         ORDER BY t.closed_at LIMIT p_limit) y;
      n := app.delete_helpdesk_tickets(p_tenant, v_ids);
      PERFORM set_config('app.retention_purge', 'on', true);
    WHEN 'notifications' THEN
      WITH d AS (DELETE FROM public.notifications x
                  WHERE x.tenant_id = p_tenant AND x.id IN (
                    SELECT y.id FROM public.notifications y
                     WHERE y.tenant_id = p_tenant AND y.created_at < v_from
                       AND NOT EXISTS (SELECT 1 FROM public.notification_deliveries q
                                        WHERE q.tenant_id = y.tenant_id AND q.notification_id = y.id AND q.status = 'queued')
                     ORDER BY y.created_at LIMIT p_limit)
                 RETURNING 1)
      SELECT count(*) INTO n FROM d;
    WHEN 'documents' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT d.id FROM public.employee_documents d
          JOIN public.employees e ON e.tenant_id = d.tenant_id AND e.id = d.employee_id
         WHERE d.tenant_id = p_tenant AND e.status = 'exited' AND e.exit_date < p_cutoff
           AND d.document_type = ANY (app.personal_document_types(p_tenant))
           AND NOT EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id)
         ORDER BY e.exit_date, d.id LIMIT p_limit) y;
      n := app.delete_employee_documents(p_tenant, v_ids);
      PERFORM set_config('app.retention_purge', 'on', true);
    WHEN 'former_employee_details' THEN
      FOR v_ids IN SELECT ARRAY[e.id] FROM public.employees e
                    WHERE e.tenant_id = p_tenant AND e.status = 'exited' AND e.exit_date < p_cutoff
                      AND (num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                                       e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                                       e.emergency_contact_relation, e.emergency_contact_phone) > 0
                          OR EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = e.tenant_id AND o.employee_id = e.id
                                       AND o.personal_email <> app.erased_email()))
                    ORDER BY e.exit_date, e.id LIMIT p_limit LOOP
        PERFORM app.clear_employee_contact(p_tenant, v_ids[1]);
        n := n + 1;
      END LOOP;
    ELSE
      PERFORM set_config('app.retention_purge', '', true);
      RAISE EXCEPTION 'unknown retention category %', p_key USING ERRCODE = '22023';
  END CASE;
  PERFORM set_config('app.retention_purge', '', true);
  RETURN n;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erasure_counts(p_tenant uuid, p_employee uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erase_personal_data(p_tenant uuid, p_employee uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00145 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.retention_purge(p_tenant uuid, p_key text, p_cutoff date, p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n integer := 0;
  m integer := 0;
  v_ids uuid[];
  v_closed date;
  v_from timestamptz;
  v_tz text;
BEGIN
  IF p_cutoff IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100000 THEN
    RAISE EXCEPTION 'give a cutoff and a limit of 1 to 100000' USING ERRCODE = '22023';
  END IF;
  SELECT tn.timezone INTO v_tz FROM public.tenants tn WHERE tn.id = p_tenant;
  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'no such company' USING ERRCODE = '22023';
  END IF;
  v_from := p_cutoff::timestamp AT TIME ZONE v_tz;
  v_closed := app.policy_closed_through_of(p_tenant, 'payroll');
  -- Never past a month without an approved or disbursed regular run (an open run, or one not made, before
  -- a later approved month): attendance and leave stay until every month up to them is paid.
  SELECT least(v_closed, min(m.m)::date - 1) INTO v_closed
    FROM generate_series((SELECT min(r.period) FROM public.payroll_runs r WHERE r.tenant_id = p_tenant AND r.kind = 'regular')::timestamp,
                         date_trunc('month', v_closed)::timestamp, interval '1 month') m(m)
   WHERE NOT EXISTS (SELECT 1 FROM public.payroll_runs r
                      WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.period = m.m::date AND r.status IN ('approved', 'disbursed'));
  PERFORM set_config('app.retention_purge', 'on', true);
  CASE p_key
    WHEN 'attendance' THEN
      IF v_closed IS NOT NULL THEN
        WITH d AS (DELETE FROM public.attendance_punches x
                    WHERE x.tenant_id = p_tenant AND x.id IN (
                      SELECT y.id FROM public.attendance_punches y
                       WHERE y.tenant_id = p_tenant AND y.work_date < p_cutoff AND y.work_date <= v_closed
                       ORDER BY y.work_date LIMIT p_limit)
                   RETURNING 1)
        SELECT count(*) INTO n FROM d;
        IF n < p_limit THEN
          WITH d AS (DELETE FROM public.attendance_corrections x
                      WHERE x.tenant_id = p_tenant AND x.id IN (
                        SELECT y.id FROM public.attendance_corrections y
                         WHERE y.tenant_id = p_tenant AND y.status <> 'pending' AND y.work_date < p_cutoff AND y.work_date <= v_closed
                         ORDER BY y.work_date LIMIT p_limit - n)
                     RETURNING 1)
          SELECT count(*) INTO m FROM d;
          n := n + m;
        END IF;
      END IF;
    WHEN 'leave' THEN
      IF v_closed IS NOT NULL THEN
        SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
          SELECT r.id FROM public.leave_requests r
           WHERE r.tenant_id = p_tenant AND r.status <> 'pending' AND r.end_date < p_cutoff AND r.end_date <= v_closed
             AND EXISTS (SELECT 1 FROM public.leave_year_closings c
                          WHERE c.tenant_id = r.tenant_id AND c.year >= extract(year FROM r.end_date)::integer)
           ORDER BY r.end_date LIMIT p_limit) y;
        DELETE FROM public.leave_refusals WHERE tenant_id = p_tenant AND leave_request_id = ANY (v_ids);
        DELETE FROM public.leave_requests WHERE tenant_id = p_tenant AND id = ANY (v_ids);
        GET DIAGNOSTICS n = ROW_COUNT;
      END IF;
    WHEN 'timesheets' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT w.id FROM public.timesheet_weeks w
         WHERE w.tenant_id = p_tenant AND w.status <> 'submitted' AND w.week_start + 6 < p_cutoff
         ORDER BY w.week_start LIMIT p_limit) y;
      DELETE FROM public.timesheet_entries WHERE tenant_id = p_tenant AND week_id = ANY (v_ids);
      DELETE FROM public.timesheet_weeks WHERE tenant_id = p_tenant AND id = ANY (v_ids);
      GET DIAGNOSTICS n = ROW_COUNT;
    WHEN 'helpdesk' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT t.id FROM public.helpdesk_tickets t
         WHERE t.tenant_id = p_tenant AND t.status = 'closed' AND t.closed_at < v_from
         ORDER BY t.closed_at LIMIT p_limit) y;
      n := app.delete_helpdesk_tickets(p_tenant, v_ids);
      PERFORM set_config('app.retention_purge', 'on', true);
    WHEN 'notifications' THEN
      WITH d AS (DELETE FROM public.notifications x
                  WHERE x.tenant_id = p_tenant AND x.id IN (
                    SELECT y.id FROM public.notifications y
                     WHERE y.tenant_id = p_tenant AND y.created_at < v_from
                       AND NOT EXISTS (SELECT 1 FROM public.notification_deliveries q
                                        WHERE q.tenant_id = y.tenant_id AND q.notification_id = y.id AND q.status = 'queued')
                     ORDER BY y.created_at LIMIT p_limit)
                 RETURNING 1)
      SELECT count(*) INTO n FROM d;
    WHEN 'documents' THEN
      SELECT coalesce(array_agg(y.id), '{}') INTO v_ids FROM (
        SELECT d.id FROM public.employee_documents d
          JOIN public.employees e ON e.tenant_id = d.tenant_id AND e.id = d.employee_id
         WHERE d.tenant_id = p_tenant AND e.status = 'exited' AND e.exit_date < p_cutoff
           AND d.document_type = ANY (app.personal_document_types())
           AND NOT EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id)
         ORDER BY e.exit_date, d.id LIMIT p_limit) y;
      n := app.delete_employee_documents(p_tenant, v_ids);
      PERFORM set_config('app.retention_purge', 'on', true);
    WHEN 'former_employee_details' THEN
      FOR v_ids IN SELECT ARRAY[e.id] FROM public.employees e
                    WHERE e.tenant_id = p_tenant AND e.status = 'exited' AND e.exit_date < p_cutoff
                      AND (num_nonnulls(e.preferred_name, e.mobile_phone, e.personal_email, e.current_address, e.current_city, e.current_pin,
                                       e.permanent_address, e.permanent_city, e.permanent_pin, e.emergency_contact_name,
                                       e.emergency_contact_relation, e.emergency_contact_phone) > 0
                          OR EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = e.tenant_id AND o.employee_id = e.id
                                       AND o.personal_email <> app.erased_email()))
                    ORDER BY e.exit_date, e.id LIMIT p_limit LOOP
        PERFORM app.clear_employee_contact(p_tenant, v_ids[1]);
        n := n + 1;
      END LOOP;
    ELSE
      PERFORM set_config('app.retention_purge', '', true);
      RAISE EXCEPTION 'unknown retention category %', p_key USING ERRCODE = '22023';
  END CASE;
  PERFORM set_config('app.retention_purge', '', true);
  RETURN n;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erasure_counts(p_tenant uuid, p_employee uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
                              WHERE d.tenant_id = e.tenant_id AND d.employee_id = e.id AND d.document_type = ANY (app.personal_document_types())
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
                                AND (NOT (d.document_type = ANY (app.personal_document_types()))
                                     OR EXISTS (SELECT 1 FROM public.employee_change_requests c WHERE c.tenant_id = d.tenant_id AND c.proof_document_id = d.id))),
      'work_records', (SELECT count(*) FROM public.attendance_punches x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.leave_requests x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id)
                      + (SELECT count(*) FROM public.timesheet_weeks x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id),
      'audit', (SELECT count(*) FROM public.audit_events x WHERE x.tenant_id = e.tenant_id AND x.entity_id = e.id),
      'sign_in_account', CASE WHEN e.user_id IS NULL THEN 0 ELSE 1 END))
    FROM public.employees e
   WHERE e.tenant_id = p_tenant AND e.id = p_employee
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.erase_personal_data(p_tenant uuid, p_employee uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
   WHERE d.tenant_id = p_tenant AND d.employee_id = p_employee AND d.document_type = ANY (app.personal_document_types());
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
$$;
-- +goose StatementEnd
DROP FUNCTION app.confirm_retention_terms(text);
DROP FUNCTION app.set_erasure_document_types(text[]);
DROP FUNCTION app.set_retention_terms(text, text, text, text, smallint);
DROP FUNCTION app.retention_terms_changed(uuid, uuid, jsonb);
DROP FUNCTION app.retention_terms_writer(uuid);
DROP FUNCTION app.company_retention_status();
DROP FUNCTION app.retention_terms_sha(uuid);
DROP FUNCTION app.company_retention_terms();
DROP FUNCTION app.personal_document_types(uuid);
DROP FUNCTION app.erasable_document_types();
DROP TABLE retention_terms_confirmations;
DROP TABLE retention_erasure_documents;
DROP TABLE retention_terms;
DELETE FROM app.database_audit_actions WHERE action IN ('retention_terms.updated', 'retention_terms.confirmed');
DELETE FROM public.role_permissions WHERE permission_code = 'privacy.retention.confirm';
DELETE FROM app.default_role_permissions WHERE permission_code = 'privacy.retention.confirm';
DELETE FROM app.permission_codes WHERE code = 'privacy.retention.confirm';
