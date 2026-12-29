-- +goose Up
-- Migration 00290 (owner decisions D-85 and D-86, 2026-12-28; IMP-414): common data for a new
-- company, and demo companies.
--   1. tenants.demo: the platform admin marks a company as Demo when creating it (D-86); only a
--      demo company can receive demo data. It never changes afterwards.
--   2. app.load_common_data(tenant), owner only: the common data a company the platform creates
--      starts with, all of it the company's own rows to edit (D-85): eight departments, six grades
--      and twelve designations (a starter list, ACUBE HRMS); the editable lists' suggested values
--      (app.master_lists.suggested); the owner's claim types of 2026-12-16 (claimplan
--      ownerSet20261216, with its source; Go TestCommonDataClaimTypes keeps the two the same);
--      draft holiday calendars for this year and the next with Republic Day, Independence Day and
--      Gandhi Jayanti; leave types and salary components by name only, inactive, paid leave at 0
--      days and earnings counted as wages and taxable (the inclusive choice) until HR sets their
--      rules and turns them on. Nothing else is assumed: the onboarding checklist already falls back
--      to its suggested template, help desk categories are a fixed list, and a new company already
--      gets its settings, a general shift and three accessory categories from earlier migrations.
--   3. app.platform_create_tenant gains p_demo (default false), records it, calls the loader in
--      the same transaction and says demo in the platform log. A company made any other way (the
--      test fixtures, a migration) gets no common data.
--   4. app.platform_get_tenant and app.platform_list_tenants return demo as well.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE tenants ADD COLUMN demo boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN tenants.demo IS 'D-86: a demo company, set by the platform admin when creating it; only a demo company receives demo data. Never changes.';
-- +goose StatementBegin
CREATE FUNCTION app.tenant_demo_fixed() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.demo IS DISTINCT FROM OLD.demo THEN
    RAISE EXCEPTION 'a company''s demo mark never changes' USING ERRCODE = 'ACB04';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tenant_demo_fixed() FROM PUBLIC;
CREATE TRIGGER tenants_demo_fixed BEFORE UPDATE OF demo ON tenants FOR EACH ROW EXECUTE FUNCTION app.tenant_demo_fixed();

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.load_common_data(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE y integer := pg_catalog.date_part('year', app.company_today(p_tenant))::integer; yr integer; cal uuid;
BEGIN
  INSERT INTO public.departments (tenant_id, name)
  SELECT p_tenant, d FROM pg_catalog.unnest(ARRAY['Human Resources', 'Finance', 'Engineering', 'Sales', 'Marketing', 'Operations',
    'Administration', 'Information Technology']) d;
  INSERT INTO public.grades (tenant_id, code, name, level)
  SELECT p_tenant, 'G' || g.n, g.name, g.n
    FROM pg_catalog.unnest(ARRAY['Associate', 'Senior associate', 'Lead', 'Manager', 'Senior manager', 'Director']) WITH ORDINALITY g(name, n);
  INSERT INTO public.designations (tenant_id, name, grade_id)
  SELECT p_tenant, d.name, (SELECT gr.id FROM public.grades gr WHERE gr.tenant_id = p_tenant AND gr.code = d.grade)
    FROM (VALUES ('Associate', 'G1'), ('Executive', 'G1'), ('Software Engineer', 'G1'), ('Senior Executive', 'G2'),
                 ('Senior Software Engineer', 'G2'), ('Team Lead', 'G3'), ('Tech Lead', 'G3'), ('HR Business Partner', 'G3'),
                 ('Manager', 'G4'), ('Engineering Manager', 'G4'), ('Senior Manager', 'G5'), ('Director', 'G6')) d(name, grade);
  INSERT INTO public.master_values (tenant_id, list_key, label, sort_order)
  SELECT p_tenant, l.list_key, v.label, v.n - 1
    FROM app.master_lists l, pg_catalog.unnest(l.suggested) WITH ORDINALITY v(label, n)
   WHERE l.editable AND l.suggested IS NOT NULL;
  INSERT INTO public.claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, limit_note, proof,
    bill_required, manager_step, tax_treatment, active, sort_order, source)
  SELECT p_tenant, c.code, c.name, 'business', NULL, 'none', c.note, c.proof, false, true, 'exempt', true, c.n,
         'Owner decision 2026-12-16 (item 13); provisional default (BR-CLM-001): business expense types at actuals, manager then payroll, a bill upload above the company''s threshold; tax-free benefit types off until the CA sets them'
    FROM (VALUES (1, 'TRAVEL', 'Travel', 'Actuals', 'Tickets, boarding passes or hotel invoice'),
                 (2, 'CONVEY', 'Local conveyance', 'Actuals', 'Cab or auto receipts, or a trip log'),
                 (3, 'FOOD', 'Food & meals', 'Actuals', 'Restaurant bill'),
                 (4, 'INTERNET', 'Internet & phone', 'Actuals · business use', 'Bill for the connection'),
                 (5, 'ENTERTAIN', 'Client entertainment', 'Actuals', 'Bill, with the client named in the purpose'),
                 (6, 'OTHER', 'Other business expense', 'Actuals', 'Bill or receipt')) c(n, code, name, note, proof);
  FOR yr IN y .. y + 1 LOOP
    INSERT INTO public.holiday_calendars (tenant_id, branch_id, year) VALUES (p_tenant, NULL, yr) RETURNING id INTO cal;
    INSERT INTO public.holidays (tenant_id, holiday_calendar_id, holiday_date, name, holiday_type) VALUES
      (p_tenant, cal, pg_catalog.make_date(yr, 1, 26), 'Republic Day', 'national'),
      (p_tenant, cal, pg_catalog.make_date(yr, 8, 15), 'Independence Day', 'national'),
      (p_tenant, cal, pg_catalog.make_date(yr, 10, 2), 'Gandhi Jayanti', 'national');
  END LOOP;
  -- By name only (D-85): HR sets the days and the rules, then turns each on.
  INSERT INTO public.leave_types (tenant_id, code, name, paid, kind, accrual, annual_days, status)
  VALUES (p_tenant, 'CL', 'Casual leave', true, 'regular', 'yearly_upfront', 0, 'inactive'),
         (p_tenant, 'SL', 'Sick leave', true, 'regular', 'yearly_upfront', 0, 'inactive'),
         (p_tenant, 'EL', 'Earned leave', true, 'regular', 'yearly_upfront', 0, 'inactive'),
         (p_tenant, 'ML', 'Maternity leave', true, 'maternity', 'none', NULL, 'inactive'),
         (p_tenant, 'PL', 'Paternity leave', true, 'paternity', 'none', NULL, 'inactive'),
         (p_tenant, 'BL', 'Bereavement leave', true, 'bereavement', 'none', NULL, 'inactive'),
         (p_tenant, 'CO', 'Compensatory off', true, 'comp_off', 'none', NULL, 'inactive'),
         (p_tenant, 'LOP', 'Loss of pay', false, 'unpaid', 'yearly_upfront', NULL, 'inactive');
  INSERT INTO public.salary_components (tenant_id, code, name, kind, wage_class, taxable, active)
  VALUES (p_tenant, 'BASIC', 'Basic', 'earning', 'wages', true, false),
         (p_tenant, 'HRA', 'House rent allowance', 'earning', 'wages', true, false),
         (p_tenant, 'SPECIAL', 'Special allowance', 'earning', 'wages', true, false),
         (p_tenant, 'LTA', 'Leave travel allowance', 'earning', 'wages', true, false),
         (p_tenant, 'CONVEYANCE', 'Conveyance allowance', 'earning', 'wages', true, false);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.load_common_data(uuid) FROM PUBLIC, acube_app, acube_platform;

-- 3.
DROP FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text);
-- +goose StatementBegin
CREATE FUNCTION app.platform_create_tenant(p_token text, p_name text, p_legal_name text, p_slug text, p_prefix text, p_timezone text, p_admin_email text, p_admin_display_name text, p_demo boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE s public.platform_sessions; nm text := pg_catalog.btrim(p_name); ln text := pg_catalog.btrim(p_legal_name);
        em text := pg_catalog.btrim(p_admin_email); dn text := pg_catalog.btrim(p_admin_display_name);
        exp timestamptz; tid uuid; uid uuid; oa uuid; gid uuid; tok text; inv uuid;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF nm IS NULL OR pg_catalog.length(nm) NOT BETWEEN 1 AND 200 OR nm ~ '[[:cntrl:]]'
     OR (p_legal_name IS NOT NULL AND (pg_catalog.length(ln) NOT BETWEEN 1 AND 300 OR ln ~ '[[:cntrl:]]'))
     OR p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR pg_catalog.length(p_slug) > 63
     OR p_prefix IS NULL OR p_prefix !~ '^[A-Z][A-Z0-9]{1,9}$'
     OR p_timezone IS NULL OR pg_catalog.length(p_timezone) > 64
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone)
     OR em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
     OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  exp := now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds'));
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;

  INSERT INTO public.tenants (name, legal_name, slug, employee_id_prefix, timezone, demo)
  VALUES (nm, ln, p_slug, p_prefix, p_timezone, coalesce(p_demo, false)) RETURNING id INTO tid;
  INSERT INTO public.organization_settings (tenant_id) VALUES (tid);
  INSERT INTO public.employee_id_sequences (tenant_id) VALUES (tid);
  INSERT INTO public.roles (tenant_id, key, name, is_system, requires_two_step)
  SELECT tid, d.key, d.name, true, d.requires_two_step FROM app.default_roles d;
  INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT tid, r.id, d.permission_code, d.grant_kind
    FROM app.default_role_permissions d JOIN public.roles r ON r.tenant_id = tid AND r.key = d.role_key;
  BEGIN
    INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (tid, em, dn, 'invited') RETURNING id INTO uid;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END;
  UPDATE public.tenants t SET first_admin_user_id = uid, first_admin_email = em WHERE t.id = tid;
  SELECT r.id INTO oa FROM public.roles r WHERE r.tenant_id = tid AND r.key = 'org_admin';
  INSERT INTO app.tenant_creations (tenant_id, xact_id) VALUES (tid, pg_catalog.pg_current_xact_id());
  INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance)
  VALUES (tid, uid, oa, true, NULL, 'bootstrap_first_admin') RETURNING id INTO gid;
  DELETE FROM app.tenant_creations c WHERE c.tenant_id = tid;
  -- D-85 (00290): the company starts with common data it can edit.
  PERFORM app.load_common_data(tid);
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (tid, uid, app.token_hash(tok), NULL, exp) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (tid, uid, 'first_admin_invitation', app.mailer_encrypt(tok)),
         (tid, uid, 'first_admin_notice', app.mailer_encrypt('{"notice":"company_ready"}'));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', exp, 'account_created', true, 'platform_admin_id', s.platform_user_id));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.role_granted', 'user', uid,
    app.grant_audit_details(gid, NULL) || pg_catalog.jsonb_build_object('platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.tenant_created', tid, pg_catalog.jsonb_build_object('demo', coalesce(p_demo, false)));
  RETURN tid;
END
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text, boolean) TO acube_platform;

-- 4. The platform's company reads carry demo.
DROP FUNCTION app.platform_get_tenant(text, uuid);
-- +goose StatementBegin
CREATE FUNCTION app.platform_get_tenant(p_token text, p_tenant_id uuid)
 RETURNS TABLE(id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text, timezone text, suspended_at timestamp with time zone, created_at timestamp with time zone, demo boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.legal_name, t.slug, t.employee_id_prefix, t.status, t.timezone, t.suspended_at, t.created_at, t.demo
    FROM public.tenants t WHERE t.id = p_tenant_id;
END
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_get_tenant(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_get_tenant(text, uuid) TO acube_platform;

DROP FUNCTION app.platform_list_tenants(text, text, uuid, integer);
-- +goose StatementBegin
CREATE FUNCTION app.platform_list_tenants(p_token text, p_status text, p_after_id uuid, p_page_size integer)
 RETURNS TABLE(id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text, timezone text, suspended_at timestamp with time zone, created_at timestamp with time zone, demo boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size NOT BETWEEN 1 AND 100
     OR (p_status IS NOT NULL AND p_status NOT IN ('active', 'suspended')) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.legal_name, t.slug, t.employee_id_prefix, t.status, t.timezone, t.suspended_at, t.created_at, t.demo
    FROM public.tenants t
   WHERE (p_status IS NULL OR t.status = p_status) AND (p_after_id IS NULL OR t.id > p_after_id)
   ORDER BY t.id LIMIT p_page_size;
END
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_list_tenants(text, text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_list_tenants(text, text, uuid, integer) TO acube_platform;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00290 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text, boolean);
-- +goose StatementBegin
CREATE FUNCTION app.platform_create_tenant(p_token text, p_name text, p_legal_name text, p_slug text, p_prefix text, p_timezone text, p_admin_email text, p_admin_display_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE s public.platform_sessions; nm text := pg_catalog.btrim(p_name); ln text := pg_catalog.btrim(p_legal_name);
        em text := pg_catalog.btrim(p_admin_email); dn text := pg_catalog.btrim(p_admin_display_name);
        exp timestamptz; tid uuid; uid uuid; oa uuid; gid uuid; tok text; inv uuid;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF nm IS NULL OR pg_catalog.length(nm) NOT BETWEEN 1 AND 200 OR nm ~ '[[:cntrl:]]'
     OR (p_legal_name IS NOT NULL AND (pg_catalog.length(ln) NOT BETWEEN 1 AND 300 OR ln ~ '[[:cntrl:]]'))
     OR p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR pg_catalog.length(p_slug) > 63
     OR p_prefix IS NULL OR p_prefix !~ '^[A-Z][A-Z0-9]{1,9}$'
     OR p_timezone IS NULL OR pg_catalog.length(p_timezone) > 64
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone)
     OR em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
     OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  exp := now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds'));
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;

  INSERT INTO public.tenants (name, legal_name, slug, employee_id_prefix, timezone)
  VALUES (nm, ln, p_slug, p_prefix, p_timezone) RETURNING id INTO tid;
  INSERT INTO public.organization_settings (tenant_id) VALUES (tid);
  INSERT INTO public.employee_id_sequences (tenant_id) VALUES (tid);
  INSERT INTO public.roles (tenant_id, key, name, is_system, requires_two_step)
  SELECT tid, d.key, d.name, true, d.requires_two_step FROM app.default_roles d;
  INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT tid, r.id, d.permission_code, d.grant_kind
    FROM app.default_role_permissions d JOIN public.roles r ON r.tenant_id = tid AND r.key = d.role_key;
  BEGIN
    INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (tid, em, dn, 'invited') RETURNING id INTO uid;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END;
  UPDATE public.tenants t SET first_admin_user_id = uid, first_admin_email = em WHERE t.id = tid;
  SELECT r.id INTO oa FROM public.roles r WHERE r.tenant_id = tid AND r.key = 'org_admin';
  INSERT INTO app.tenant_creations (tenant_id, xact_id) VALUES (tid, pg_catalog.pg_current_xact_id());
  INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance)
  VALUES (tid, uid, oa, true, NULL, 'bootstrap_first_admin') RETURNING id INTO gid;
  DELETE FROM app.tenant_creations c WHERE c.tenant_id = tid;
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (tid, uid, app.token_hash(tok), NULL, exp) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (tid, uid, 'first_admin_invitation', app.mailer_encrypt(tok)),
         (tid, uid, 'first_admin_notice', app.mailer_encrypt('{"notice":"company_ready"}'));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', exp, 'account_created', true, 'platform_admin_id', s.platform_user_id));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.role_granted', 'user', uid,
    app.grant_audit_details(gid, NULL) || pg_catalog.jsonb_build_object('platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.tenant_created', tid, '{}');
  RETURN tid;
END
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text) TO acube_platform;
DROP FUNCTION app.platform_get_tenant(text, uuid);
-- +goose StatementBegin
CREATE FUNCTION app.platform_get_tenant(p_token text, p_tenant_id uuid)
 RETURNS TABLE(id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text, timezone text, suspended_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.legal_name, t.slug, t.employee_id_prefix, t.status, t.timezone, t.suspended_at, t.created_at
    FROM public.tenants t WHERE t.id = p_tenant_id;
END
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_get_tenant(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_get_tenant(text, uuid) TO acube_platform;

DROP FUNCTION app.platform_list_tenants(text, text, uuid, integer);
-- +goose StatementBegin
CREATE FUNCTION app.platform_list_tenants(p_token text, p_status text, p_after_id uuid, p_page_size integer)
 RETURNS TABLE(id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text, timezone text, suspended_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size NOT BETWEEN 1 AND 100
     OR (p_status IS NOT NULL AND p_status NOT IN ('active', 'suspended')) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.legal_name, t.slug, t.employee_id_prefix, t.status, t.timezone, t.suspended_at, t.created_at
    FROM public.tenants t
   WHERE (p_status IS NULL OR t.status = p_status) AND (p_after_id IS NULL OR t.id > p_after_id)
   ORDER BY t.id LIMIT p_page_size;
END
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_list_tenants(text, text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_list_tenants(text, text, uuid, integer) TO acube_platform;
DROP FUNCTION app.load_common_data(uuid);
DROP TRIGGER tenants_demo_fixed ON tenants;
DROP FUNCTION app.tenant_demo_fixed();
ALTER TABLE tenants DROP COLUMN demo;
