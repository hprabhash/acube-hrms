-- Migration 00046 (IMP-105, TAX-001, TAX-003, PAY-012; BR-TAX-001, BR-TAX-002 open): employees'
-- income-tax declarations. Provisional defaults under the owner's directives (IMPLEMENTATION_DECISIONS
-- IMP-105; BUSINESS_RULE_DECISIONS "Tax declarations (IMP-105)"). No compliance is claimed.
--
-- 1. tax_declarations: one working copy per employee and tax year (the year it starts: 2026 is
--    2026-27), every amount app.tax_amount (rupees and paise, never negative). The employee edits
--    their own; payroll readers read everyone's.
-- 2. tax_declaration_windows: per company and tax year, when employees may edit. With no window
--    the year is open. Outside the window an employee's write is refused (55000), in the company's
--    timezone.
-- 3. tax_declaration_changes: payroll's reason for changing someone's declaration, append-only. A
--    write by anyone but the employee needs a reason recorded by the same person in the same
--    transaction; nobody changes their own declaration through payroll.
-- 4. tax_declaration_submissions: an append-only copy made each time a declaration is submitted.
--    Payroll runs read the latest one, so later edits change nothing until submitted again.
-- 5. Audit actions tax_declaration.saved, .submitted, .changed_by_payroll, .viewed and
--    tax_declaration_window.set.
-- 6. app.payroll_input_marks (00043) gains a 'declarations' fingerprint: the tax year's submissions
--    of the run's people, so approving a run is refused once someone submits after computing.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('tax_declaration.saved'), ('tax_declaration.submitted'), ('tax_declaration.changed_by_payroll'),
  ('tax_declaration.viewed'), ('tax_declaration_window.set');

CREATE DOMAIN app.tax_amount AS numeric(12, 2) CHECK (VALUE >= 0 AND VALUE <= 9999999999.99);

CREATE TABLE tax_declaration_windows (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  tax_year   int NOT NULL CHECK (tax_year BETWEEN 2020 AND 2100),
  opens_on   date NOT NULL,
  closes_on  date NOT NULL,
  proofs_due date NOT NULL,
  updated_by uuid NOT NULL DEFAULT app.current_user_id(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, tax_year),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK (opens_on <= closes_on AND closes_on <= proofs_due),
  CHECK (opens_on >= make_date(tax_year, 4, 1) AND proofs_due <= make_date(tax_year + 1, 3, 31))
);
COMMENT ON TABLE tax_declaration_windows IS 'When employees may edit their tax declarations for a tax year (IMP-105, TAX-003).';
SELECT app.apply_tenant_policy('tax_declaration_windows');

CREATE TABLE tax_declarations (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  tax_year            int NOT NULL CHECK (tax_year BETWEEN 2020 AND 2100),
  regime              text NOT NULL DEFAULT 'new' CHECK (regime IN ('new', 'old')),
  status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  -- Section 80C items (Provident Fund is counted from payroll, not declared).
  c80_fixed_deposit   app.tax_amount NOT NULL DEFAULT 0,
  c80_tuition         app.tax_amount NOT NULL DEFAULT 0,
  c80_nsc             app.tax_amount NOT NULL DEFAULT 0,
  c80_nss             app.tax_amount NOT NULL DEFAULT 0,
  c80_post_office     app.tax_amount NOT NULL DEFAULT 0,
  c80_infra_bonds     app.tax_amount NOT NULL DEFAULT 0,
  c80_nsc_interest    app.tax_amount NOT NULL DEFAULT 0,
  c80_life_insurance  app.tax_amount NOT NULL DEFAULT 0,
  c80_elss            app.tax_amount NOT NULL DEFAULT 0,
  c80_nhb             app.tax_amount NOT NULL DEFAULT 0,
  c80_home_principal  app.tax_amount NOT NULL DEFAULT 0,
  c80_ppf             app.tax_amount NOT NULL DEFAULT 0,
  c80_pension_80ccc   app.tax_amount NOT NULL DEFAULT 0,
  -- Other Chapter VI-A deductions: stored and shown, not yet applied (KL-104).
  d80dd               app.tax_amount NOT NULL DEFAULT 0,
  d80ddb              app.tax_amount NOT NULL DEFAULT 0,
  d80e                app.tax_amount NOT NULL DEFAULT 0,
  d80g                app.tax_amount NOT NULL DEFAULT 0,
  -- House rent.
  rent_monthly        app.tax_amount NOT NULL DEFAULT 0,
  rent_metro          boolean NOT NULL DEFAULT false,
  landlord_name       text CHECK (length(btrim(landlord_name)) BETWEEN 1 AND 120),
  -- Home loan.
  home_loan_interest  app.tax_amount NOT NULL DEFAULT 0,
  lender              text CHECK (length(btrim(lender)) BETWEEN 1 AND 120),
  -- Other income.
  income_savings      app.tax_amount NOT NULL DEFAULT 0,
  income_deposits     app.tax_amount NOT NULL DEFAULT 0,
  income_rental       app.tax_amount NOT NULL DEFAULT 0,
  income_other        app.tax_amount NOT NULL DEFAULT 0,
  -- Previous employer this tax year.
  previous_employer   boolean NOT NULL DEFAULT false,
  previous_income     app.tax_amount NOT NULL DEFAULT 0,
  previous_pf         app.tax_amount NOT NULL DEFAULT 0,
  previous_pt         app.tax_amount NOT NULL DEFAULT 0,
  previous_tds        app.tax_amount NOT NULL DEFAULT 0,
  updated_by          uuid,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  submitted_at        timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, tax_year),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK (previous_employer OR (previous_income = 0 AND previous_pf = 0 AND previous_pt = 0 AND previous_tds = 0)),
  CHECK ((status = 'submitted') = (submitted_at IS NOT NULL))
);
COMMENT ON TABLE tax_declarations IS 'An employee''s income-tax declaration for a tax year, the working copy (IMP-105, TAX-001); runs read tax_declaration_submissions.';
SELECT app.apply_tenant_policy('tax_declarations');

CREATE TABLE tax_declaration_submissions (LIKE tax_declarations INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
ALTER TABLE tax_declaration_submissions
  ADD COLUMN declaration_id uuid NOT NULL,
  ADD COLUMN submitted_by uuid,
  ADD PRIMARY KEY (id),
  ADD UNIQUE (tenant_id, id),
  ADD FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  ADD FOREIGN KEY (tenant_id, declaration_id) REFERENCES tax_declarations (tenant_id, id),
  ADD FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  ADD FOREIGN KEY (tenant_id, submitted_by) REFERENCES users (tenant_id, id),
  ALTER COLUMN submitted_at SET NOT NULL;
COMMENT ON TABLE tax_declaration_submissions IS 'A copy of a tax declaration as submitted, append-only; payroll runs use the latest (IMP-105).';
CREATE INDEX tax_declaration_submissions_latest ON tax_declaration_submissions (tenant_id, employee_id, tax_year, submitted_at DESC);
SELECT app.apply_tenant_policy('tax_declaration_submissions');

CREATE TABLE tax_declaration_changes (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  employee_id uuid NOT NULL,
  tax_year    int NOT NULL CHECK (tax_year BETWEEN 2020 AND 2100),
  reason      text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  created_by  uuid NOT NULL DEFAULT app.current_user_id(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE tax_declaration_changes IS 'Payroll''s reason for changing an employee''s tax declaration (IMP-105, TAX-003); append-only.';
CREATE INDEX tax_declaration_changes_by_year ON tax_declaration_changes (tenant_id, employee_id, tax_year);
SELECT app.apply_tenant_policy('tax_declaration_changes');

-- Who and when come from the session; identity columns never change; the window and the reason
-- rules (2, 3) for bound sessions.
-- +goose StatementBegin
CREATE FUNCTION app.tax_declaration_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_today date;
  w public.tax_declaration_windows;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.tax_year := OLD.tax_year;
  END IF;
  NEW.updated_by := v_user;
  NEW.updated_at := now();
  NEW.submitted_at := CASE WHEN NEW.status = 'submitted' THEN now() END;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound sessions are checked below
  END IF;
  IF app.bound_user_is_employee(NEW.employee_id) THEN
    SELECT * INTO w FROM public.tax_declaration_windows WHERE tenant_id = NEW.tenant_id AND tax_year = NEW.tax_year;
    IF w.id IS NOT NULL THEN
      -- The company's today, read directly: app.company_today is not granted to acube_app.
      SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
      IF v_today < w.opens_on OR v_today > w.closes_on THEN
        RAISE EXCEPTION 'the declaration window for tax year % is closed', NEW.tax_year USING ERRCODE = '55000';
      END IF;
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.tax_declaration_changes c
                     WHERE c.tenant_id = NEW.tenant_id AND c.employee_id = NEW.employee_id AND c.tax_year = NEW.tax_year
                       AND c.created_by = v_user AND c.created_at = now()) THEN
    RAISE EXCEPTION 'changing someone else''s tax declaration needs a reason' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_declaration_write() FROM PUBLIC;
CREATE TRIGGER tax_declarations_write BEFORE INSERT OR UPDATE ON tax_declarations
  FOR EACH ROW EXECUTE FUNCTION app.tax_declaration_write();

-- Rule 4: each submission is copied, with the owner's rights (the employee may not write copies).
-- +goose StatementBegin
CREATE FUNCTION app.tax_declaration_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v public.tax_declarations;
BEGIN
  IF NEW.status = 'submitted' THEN
    v := NEW;
    v.id := uuidv7(); -- each copy its own id; declaration_id names the working copy
    INSERT INTO public.tax_declaration_submissions SELECT (v).*, NEW.id, app.current_user_id();
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_declaration_snapshot() FROM PUBLIC;
CREATE TRIGGER tax_declarations_snapshot AFTER INSERT OR UPDATE ON tax_declarations
  FOR EACH ROW EXECUTE FUNCTION app.tax_declaration_snapshot();

CREATE TRIGGER tax_declarations_no_delete BEFORE DELETE ON tax_declarations FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_declarations_no_truncate BEFORE TRUNCATE ON tax_declarations FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_declaration_submissions_append_only BEFORE UPDATE OR DELETE ON tax_declaration_submissions FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_declaration_submissions_no_truncate BEFORE TRUNCATE ON tax_declaration_submissions FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_declaration_changes_append_only BEFORE UPDATE OR DELETE ON tax_declaration_changes FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_declaration_changes_no_truncate BEFORE TRUNCATE ON tax_declaration_changes FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Windows: who and when come from the session.
-- +goose StatementBegin
CREATE FUNCTION app.tax_declaration_window_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.tax_year := OLD.tax_year;
  END IF;
  NEW.updated_by := coalesce(app.current_user_id(), NEW.updated_by);
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_declaration_window_write() FROM PUBLIC;
CREATE TRIGGER tax_declaration_windows_write BEFORE INSERT OR UPDATE ON tax_declaration_windows
  FOR EACH ROW EXECUTE FUNCTION app.tax_declaration_window_write();
CREATE TRIGGER tax_declaration_windows_no_delete BEFORE DELETE ON tax_declaration_windows FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- Payroll readers: salary readers, and run managers (computing reads submissions).
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_reads_declarations() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')
      OR app.bound_user_all_scope('payroll.runs.manage')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_reads_declarations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_reads_declarations() TO acube_app;

REVOKE ALL ON tax_declaration_windows, tax_declarations, tax_declaration_submissions, tax_declaration_changes FROM acube_app;
GRANT SELECT ON tax_declaration_windows, tax_declarations, tax_declaration_submissions, tax_declaration_changes TO acube_app;
GRANT INSERT (tenant_id, tax_year, opens_on, closes_on, proofs_due), UPDATE (opens_on, closes_on, proofs_due) ON tax_declaration_windows TO acube_app;
GRANT INSERT (tenant_id, employee_id, tax_year, regime, status,
  c80_fixed_deposit, c80_tuition, c80_nsc, c80_nss, c80_post_office, c80_infra_bonds, c80_nsc_interest, c80_life_insurance,
  c80_elss, c80_nhb, c80_home_principal, c80_ppf, c80_pension_80ccc, d80dd, d80ddb, d80e, d80g, rent_monthly, rent_metro,
  landlord_name, home_loan_interest, lender, income_savings, income_deposits, income_rental, income_other,
  previous_employer, previous_income, previous_pf, previous_pt, previous_tds),
  UPDATE (regime, status,
  c80_fixed_deposit, c80_tuition, c80_nsc, c80_nss, c80_post_office, c80_infra_bonds, c80_nsc_interest, c80_life_insurance,
  c80_elss, c80_nhb, c80_home_principal, c80_ppf, c80_pension_80ccc, d80dd, d80ddb, d80e, d80g, rent_monthly, rent_metro,
  landlord_name, home_loan_interest, lender, income_savings, income_deposits, income_rental, income_other,
  previous_employer, previous_income, previous_pf, previous_pt, previous_tds) ON tax_declarations TO acube_app;
GRANT INSERT (tenant_id, employee_id, tax_year, reason) ON tax_declaration_changes TO acube_app;

CREATE POLICY tax_declaration_windows_write ON tax_declaration_windows AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY tax_declaration_windows_update ON tax_declaration_windows AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));

CREATE POLICY tax_declarations_select ON tax_declarations AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations());
CREATE POLICY tax_declarations_insert ON tax_declarations AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id)
              OR (app.bound_user_all_scope('payroll.salary.manage') AND NOT app.bound_user_is_employee(employee_id)));
CREATE POLICY tax_declarations_update ON tax_declarations AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'))
  WITH CHECK (app.bound_user_is_employee(employee_id)
              OR (app.bound_user_all_scope('payroll.salary.manage') AND NOT app.bound_user_is_employee(employee_id)));
CREATE POLICY tax_declaration_submissions_select ON tax_declaration_submissions AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations());
CREATE POLICY tax_declaration_submissions_insert ON tax_declaration_submissions AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (false);
CREATE POLICY tax_declaration_changes_select ON tax_declaration_changes AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations());
CREATE POLICY tax_declaration_changes_insert ON tax_declaration_changes AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage') AND NOT app.bound_user_is_employee(employee_id));

-- Rule 6.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
BEGIN
  IF NOT (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve')) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND tenant_id = app.current_tenant_id();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_last := (r.period + interval '1 month - 1 day')::date;
  v_year := make_date(extract(year FROM r.period - interval '3 months')::int, 4, 1);
  IF r.kind = 'off_cycle' THEN
    SELECT array_agg(DISTINCT v.employee_id) INTO v_people FROM public.payroll_run_variable v
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id;
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period);
  END IF;
  v_people := coalesce(v_people, '{}');
  RETURN jsonb_build_object(
    'people', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', e.id, e.joining_date, e.exit_date, e.birth_date, e.gender), ',' ORDER BY e.id)
        FROM public.employees e WHERE e.tenant_id = r.tenant_id AND e.id = ANY (v_people)), ''), 'UTF8')), 'hex'),
    'salaries', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', s.id, s.employee_id, s.effective_from, s.annual_ctc, s.structure_id), ',' ORDER BY s.id)
         FROM public.employee_salaries s WHERE s.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last),
      (SELECT string_agg(concat_ws('|', l.id, l.salary_id, l.component_id, l.monthly_amount, c.code, c.name, c.kind, c.wage_class, c.taxable), ','
                         ORDER BY l.id)
         FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
         JOIN public.salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
        WHERE l.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last)), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', u.employee_id, u.request_id, u.day, u.tenths), ',' ORDER BY u.employee_id, u.day, u.request_id)
        FROM app.payroll_unpaid_leave(v_people, r.period, v_last) u), ''), 'UTF8')), 'hex'),
    'bank', encode(sha256(convert_to(coalesce((
      SELECT string_agg(DISTINCT b.employee_id::text, ',' ORDER BY b.employee_id::text)
        FROM public.employee_bank_accounts b WHERE b.tenant_id = r.tenant_id AND b.employee_id = ANY (v_people) AND b.is_primary), ''), 'UTF8')), 'hex'),
    'tax_ids', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', x.employee_id, x.pan_last5, x.pan_status), ',' ORDER BY x.employee_id)
         FROM public.employee_tax_ids x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      (SELECT string_agg(concat_ws('|', x.employee_id, x.class), ',' ORDER BY x.employee_id)
         FROM public.employee_pt_exemptions x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people))), 'UTF8')), 'hex'),
    'earlier_pay', encode(sha256(convert_to(coalesce((
      SELECT string_agg(o.id::text, ',' ORDER BY o.id)
        FROM public.payroll_runs o
       WHERE o.tenant_id = r.tenant_id AND o.id <> r.id AND o.status IN ('approved', 'disbursed') AND o.period >= v_year
         AND CASE WHEN r.kind = 'off_cycle' THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set).
    'declarations', encode(sha256(convert_to(coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'));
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
    RAISE EXCEPTION 'migration 00046 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- The fingerprints as 00043 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
BEGIN
  IF NOT (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve')) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND tenant_id = app.current_tenant_id();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_last := (r.period + interval '1 month - 1 day')::date;
  v_year := make_date(extract(year FROM r.period - interval '3 months')::int, 4, 1);
  IF r.kind = 'off_cycle' THEN
    SELECT array_agg(DISTINCT v.employee_id) INTO v_people FROM public.payroll_run_variable v
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id;
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period);
  END IF;
  v_people := coalesce(v_people, '{}');
  RETURN jsonb_build_object(
    'people', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', e.id, e.joining_date, e.exit_date, e.birth_date, e.gender), ',' ORDER BY e.id)
        FROM public.employees e WHERE e.tenant_id = r.tenant_id AND e.id = ANY (v_people)), ''), 'UTF8')), 'hex'),
    'salaries', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', s.id, s.employee_id, s.effective_from, s.annual_ctc, s.structure_id), ',' ORDER BY s.id)
         FROM public.employee_salaries s WHERE s.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last),
      (SELECT string_agg(concat_ws('|', l.id, l.salary_id, l.component_id, l.monthly_amount, c.code, c.name, c.kind, c.wage_class, c.taxable), ','
                         ORDER BY l.id)
         FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
         JOIN public.salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
        WHERE l.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last)), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', u.employee_id, u.request_id, u.day, u.tenths), ',' ORDER BY u.employee_id, u.day, u.request_id)
        FROM app.payroll_unpaid_leave(v_people, r.period, v_last) u), ''), 'UTF8')), 'hex'),
    'bank', encode(sha256(convert_to(coalesce((
      SELECT string_agg(DISTINCT b.employee_id::text, ',' ORDER BY b.employee_id::text)
        FROM public.employee_bank_accounts b WHERE b.tenant_id = r.tenant_id AND b.employee_id = ANY (v_people) AND b.is_primary), ''), 'UTF8')), 'hex'),
    'tax_ids', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', x.employee_id, x.pan_last5, x.pan_status), ',' ORDER BY x.employee_id)
         FROM public.employee_tax_ids x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      (SELECT string_agg(concat_ws('|', x.employee_id, x.class), ',' ORDER BY x.employee_id)
         FROM public.employee_pt_exemptions x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people))), 'UTF8')), 'hex'),
    'earlier_pay', encode(sha256(convert_to(coalesce((
      SELECT string_agg(o.id::text, ',' ORDER BY o.id)
        FROM public.payroll_runs o
       WHERE o.tenant_id = r.tenant_id AND o.id <> r.id AND o.status IN ('approved', 'disbursed') AND o.period >= v_year
         AND CASE WHEN r.kind = 'off_cycle' THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'));
END
$$;
-- +goose StatementEnd
DROP TABLE tax_declaration_changes;
DROP TABLE tax_declaration_submissions;
DROP TABLE tax_declarations;
DROP TABLE tax_declaration_windows;
DROP FUNCTION app.bound_user_reads_declarations();
DROP FUNCTION app.tax_declaration_window_write();
DROP FUNCTION app.tax_declaration_snapshot();
DROP FUNCTION app.tax_declaration_write();
DROP DOMAIN app.tax_amount;
DELETE FROM app.application_audit_actions
 WHERE action IN ('tax_declaration.saved', 'tax_declaration.submitted', 'tax_declaration.changed_by_payroll',
                  'tax_declaration.viewed', 'tax_declaration_window.set');
