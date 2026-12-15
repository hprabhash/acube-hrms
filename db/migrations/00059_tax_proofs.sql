-- Migration 00059 (IMP-137, TAX-002; BR-TAX-001, BR-TAX-002 open): tax proofs. Provisional
-- defaults under the owner's directives (IMPLEMENTATION_DECISIONS "IMP-137 and IMP-138";
-- BUSINESS_RULE_DECISIONS "Tax proofs (IMP-137)"). No compliance is claimed.
--
-- 1. tax_proofs: one per employee, tax year and section (80C as one item, house rent, home-loan
--    interest, 80DD, 80DDB, 80E, 80G): the amount the proof supports, the status (submitted,
--    needs_info, verified, rejected), the verified amount, the reason, the round (each
--    submission is a round) and a version. Proofs apply to the old regime only: a section can be
--    proved only when the employee's latest submission is old-regime and declares it.
-- 2. Submitting: the employee only, with one to five ready tax_proof files they uploaded, added
--    in the same transaction (tax_proof_files; a file belongs to one proof). They submit again
--    before review, after "needs info" or after a rejection, never over a verified proof.
-- 3. Reviewing: payroll.salary.manage for all branches, never on their own proof. Verify at most
--    the lower of the proof and the declared amount, a lower amount with a reason, and only a
--    proof with files; ask for information or reject with a reason; undo a verification or a
--    rejection. Payroll never changes the amount claimed.
-- 4. Nothing changes once the tax year's March regular run is approved (55000).
-- 5. Reading: the employee and payroll readers (app.bound_user_reads_declarations: computing a
--    run reads proofs). The files: the employee and salary readers only
--    (app.bound_user_reads_file gains its tax_proof branch; downloads follow, 00057).
-- 6. tax_proof_events: every change, append-only, written by a definer trigger.
-- 7. app.payroll_input_marks: once a run's month ends after the tax year's proofs_due, its
--    'declarations' fingerprint also covers proofs_due and the proofs' states, because TDS then
--    uses verified amounts only. Before that, the fingerprint is unchanged.
-- 8. Audit actions tax_proof.submitted, .verified, .info_requested, .rejected, .undone, .viewed.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('tax_proof.submitted'), ('tax_proof.verified'), ('tax_proof.info_requested'), ('tax_proof.rejected'),
  ('tax_proof.undone'), ('tax_proof.viewed');

-- Rule 1.
CREATE TABLE tax_proofs (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  employee_id     uuid NOT NULL,
  tax_year        int NOT NULL CHECK (tax_year BETWEEN 2020 AND 2100),
  section         text NOT NULL CHECK (section IN ('c80', 'hra', 'home_loan', 'd80dd', 'd80ddb', 'd80e', 'd80g')),
  claimed_amount  app.tax_amount NOT NULL CHECK (claimed_amount > 0),
  status          text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'needs_info', 'verified', 'rejected')),
  verified_amount app.tax_amount,
  reason          text CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  round           int NOT NULL DEFAULT 1 CHECK (round >= 1),
  version         int NOT NULL DEFAULT 1 CHECK (version >= 1),
  submitted_by    uuid,
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  reviewed_by     uuid,
  reviewed_at     timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, tax_year, section),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, submitted_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, reviewed_by) REFERENCES users (tenant_id, id),
  CONSTRAINT tax_proofs_verified CHECK ((status = 'verified') = (verified_amount IS NOT NULL)),
  CONSTRAINT tax_proofs_verified_amount CHECK (verified_amount IS NULL OR (verified_amount > 0 AND verified_amount <= claimed_amount)),
  CONSTRAINT tax_proofs_reviewed CHECK ((status = 'submitted') = (reviewed_by IS NULL AND reviewed_at IS NULL)),
  CONSTRAINT tax_proofs_reason CHECK (CASE status WHEN 'submitted' THEN reason IS NULL WHEN 'verified' THEN true ELSE reason IS NOT NULL END)
);
COMMENT ON TABLE tax_proofs IS 'An employee''s proof for one declared section of a tax year (IMP-137, TAX-002): the amount it supports, payroll''s decision and the verified amount TDS uses after proofs are due.';
COMMENT ON COLUMN tax_proofs.section IS 'c80 (the 80C items as one), hra (rent for the year), home_loan (interest), d80dd, d80ddb, d80e or d80g.';
COMMENT ON COLUMN tax_proofs.round IS 'Each submission is a round; the files of the current round are the proof''s.';
COMMENT ON COLUMN tax_proofs.reason IS 'Why payroll asked for information or rejected, or why it verified less than the lower of the proof and the declared amount.';
CREATE INDEX tax_proofs_by_year ON tax_proofs (tenant_id, tax_year, status);
SELECT app.apply_tenant_policy('tax_proofs');

CREATE TABLE tax_proof_files (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  proof_id    uuid NOT NULL,
  employee_id uuid NOT NULL,
  round       int NOT NULL CHECK (round >= 1),
  file_id     uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, file_id),
  FOREIGN KEY (tenant_id, proof_id) REFERENCES tax_proofs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id)
);
COMMENT ON TABLE tax_proof_files IS 'The files of a tax proof, by round (IMP-137): files of purpose tax_proof, each attached once; append-only.';
CREATE INDEX tax_proof_files_by_proof ON tax_proof_files (tenant_id, proof_id, round);
SELECT app.apply_tenant_policy('tax_proof_files');

-- Rule 6.
CREATE TABLE tax_proof_events (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  proof_id        uuid NOT NULL,
  employee_id     uuid NOT NULL,
  action          text NOT NULL CHECK (action IN ('submitted', 'resubmitted', 'verified', 'needs_info', 'rejected', 'undone')),
  status          text NOT NULL,
  claimed_amount  app.tax_amount NOT NULL,
  verified_amount app.tax_amount,
  reason          text,
  round           int NOT NULL,
  actor           uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, proof_id) REFERENCES tax_proofs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, actor) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE tax_proof_events IS 'Every submission and decision on a tax proof, with its amounts and reason (IMP-137); append-only, written by a trigger.';
CREATE INDEX tax_proof_events_by_proof ON tax_proof_events (tenant_id, proof_id, created_at);
SELECT app.apply_tenant_policy('tax_proof_events');

-- The declared amount of a section, from the employee's latest submission of the tax year: nil
-- when there is none or it is new-regime (proofs apply to the old regime). Rent is for the year.
-- Invoker: the caller reads only the submissions row security shows them.
-- +goose StatementBegin
CREATE FUNCTION app.tax_proof_declared(p_employee uuid, p_year integer, p_section text) RETURNS numeric
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT CASE WHEN s.regime <> 'old' THEN 0 ELSE CASE p_section
      WHEN 'c80' THEN s.c80_fixed_deposit + s.c80_tuition + s.c80_nsc + s.c80_nss + s.c80_post_office + s.c80_infra_bonds
                      + s.c80_nsc_interest + s.c80_life_insurance + s.c80_elss + s.c80_nhb + s.c80_home_principal + s.c80_ppf
                      + s.c80_pension_80ccc
      WHEN 'hra' THEN s.rent_monthly * 12
      WHEN 'home_loan' THEN s.home_loan_interest
      WHEN 'd80dd' THEN s.d80dd
      WHEN 'd80ddb' THEN s.d80ddb
      WHEN 'd80e' THEN s.d80e
      WHEN 'd80g' THEN s.d80g
      ELSE 0 END END
      FROM public.tax_declaration_submissions s
     WHERE s.tenant_id = app.current_tenant_id() AND s.employee_id = p_employee AND s.tax_year = p_year
     ORDER BY s.submitted_at DESC, s.id DESC
     LIMIT 1), 0)::numeric(12, 2)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_proof_declared(uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.tax_proof_declared(uuid, integer, text) TO acube_app;
COMMENT ON FUNCTION app.tax_proof_declared(uuid, integer, text) IS 'The declared amount of a proof section in the employee''s latest submission of the tax year; nil without one or under the new regime (IMP-137).';

-- Rule 4: whether the bound company's March regular run of the tax year is approved or paid.
-- +goose StatementBegin
CREATE FUNCTION app.tax_year_payroll_closed(p_year integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.payroll_runs r
                  WHERE r.tenant_id = app.current_tenant_id() AND r.kind = 'regular' AND r.period = make_date(p_year + 1, 3, 1)
                    AND r.status IN ('approved', 'disbursed'))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_year_payroll_closed(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.tax_year_payroll_closed(integer) TO acube_app;
COMMENT ON FUNCTION app.tax_year_payroll_closed(integer) IS 'Whether the tax year''s March regular run is approved or paid, after which its tax proofs no longer change (IMP-137).';

-- Rules 2 and 3, who: the employee submits; payroll reviews, never their own. Who and when are
-- stamped; what was submitted never changes but by a new submission. The owner (migrations)
-- binds nobody and is not checked.
-- +goose StatementBegin
CREATE FUNCTION app.tax_proof_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT app.bound_user_is_employee(NEW.employee_id) THEN
      RAISE EXCEPTION 'only the employee submits their tax proof' USING ERRCODE = '42501';
    END IF;
    IF NEW.status <> 'submitted' OR NEW.verified_amount IS NOT NULL OR NEW.reason IS NOT NULL THEN
      RAISE EXCEPTION 'a tax proof starts submitted' USING ERRCODE = '42501';
    END IF;
    NEW.round := 1; NEW.version := 1; NEW.submitted_by := v_user; NEW.submitted_at := now();
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.updated_at := now();
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.tax_year := OLD.tax_year;
  NEW.section := OLD.section; NEW.version := OLD.version + 1; NEW.updated_at := now();
  IF app.bound_user_is_employee(OLD.employee_id) THEN
    IF NEW.status <> 'submitted' THEN
      RAISE EXCEPTION 'an employee only submits their tax proof again, never reviews it' USING ERRCODE = '42501';
    END IF;
    NEW.round := OLD.round + 1; NEW.verified_amount := NULL; NEW.reason := NULL;
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.submitted_by := v_user; NEW.submitted_at := now();
    RETURN NEW;
  END IF;
  IF NOT app.bound_user_all_scope('payroll.salary.manage') THEN
    RAISE EXCEPTION 'only payroll reviews a tax proof' USING ERRCODE = '42501';
  END IF;
  IF NEW.claimed_amount IS DISTINCT FROM OLD.claimed_amount THEN
    RAISE EXCEPTION 'payroll does not change the amount a proof claims' USING ERRCODE = '23514';
  END IF;
  NEW.round := OLD.round; NEW.submitted_by := OLD.submitted_by; NEW.submitted_at := OLD.submitted_at;
  IF NEW.status = 'submitted' THEN
    NEW.verified_amount := NULL; NEW.reason := NULL; NEW.reviewed_by := NULL; NEW.reviewed_at := NULL;
  ELSE
    NEW.reviewed_by := v_user; NEW.reviewed_at := now();
    IF NEW.status <> 'verified' THEN
      NEW.verified_amount := NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Rules 1 to 4, state.
-- +goose StatementBegin
CREATE FUNCTION app.tax_proof_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_declared numeric;
  v_cap numeric;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF app.tax_year_payroll_closed(NEW.tax_year) THEN
    RAISE EXCEPTION 'the payroll of tax year % is closed; its proofs no longer change', NEW.tax_year USING ERRCODE = '55000';
  END IF;
  v_declared := app.tax_proof_declared(NEW.employee_id, NEW.tax_year, NEW.section);
  IF TG_OP = 'INSERT' OR NEW.round > OLD.round THEN
    IF TG_OP = 'UPDATE' AND OLD.status = 'verified' THEN
      RAISE EXCEPTION 'a verified proof is undone by payroll before it is submitted again' USING ERRCODE = '23514';
    END IF;
    IF v_declared <= 0 THEN
      RAISE EXCEPTION 'prove only a section of a submitted old-regime declaration' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('submitted', 'needs_info') AND NEW.status = 'verified' THEN
    v_cap := least(NEW.claimed_amount, v_declared);
    IF NEW.verified_amount > v_cap THEN
      RAISE EXCEPTION 'a proof is verified at most at the lower of the proof and the declared amount' USING ERRCODE = '23514';
    END IF;
    IF NEW.verified_amount < v_cap AND NEW.reason IS NULL THEN
      RAISE EXCEPTION 'verifying a lower amount needs a reason' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tax_proof_files f WHERE f.tenant_id = NEW.tenant_id AND f.proof_id = NEW.id AND f.round = NEW.round) THEN
      RAISE EXCEPTION 'a proof without files is not verified' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT ((OLD.status = 'submitted' AND NEW.status = 'needs_info')
          OR (OLD.status IN ('submitted', 'needs_info') AND NEW.status = 'rejected')
          OR (OLD.status IN ('verified', 'rejected') AND NEW.status = 'submitted')) THEN
    RAISE EXCEPTION 'tax proof % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_proof_guard(), app.tax_proof_check() FROM PUBLIC;
-- The guard is named to fire before the checks (triggers fire by name).
CREATE TRIGGER tax_proofs_guard BEFORE INSERT OR UPDATE ON tax_proofs FOR EACH ROW EXECUTE FUNCTION app.tax_proof_guard();
CREATE TRIGGER tax_proofs_verify BEFORE INSERT OR UPDATE ON tax_proofs FOR EACH ROW EXECUTE FUNCTION app.tax_proof_check();
CREATE TRIGGER tax_proofs_no_delete BEFORE DELETE ON tax_proofs FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_proofs_no_truncate BEFORE TRUNCATE ON tax_proofs FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Rule 6: the log, with the owner's rights (nobody else writes it).
-- +goose StatementBegin
CREATE FUNCTION app.tax_proof_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.tax_proof_events (tenant_id, proof_id, employee_id, action, status, claimed_amount, verified_amount, reason, round, actor)
  VALUES (NEW.tenant_id, NEW.id, NEW.employee_id,
          CASE WHEN TG_OP = 'INSERT' THEN 'submitted'
               WHEN NEW.round > OLD.round THEN 'resubmitted'
               WHEN NEW.status = 'submitted' THEN 'undone'
               ELSE NEW.status END,
          NEW.status, NEW.claimed_amount, NEW.verified_amount, NEW.reason, NEW.round, app.current_user_id());
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_proof_log() FROM PUBLIC;
CREATE TRIGGER tax_proofs_log AFTER INSERT OR UPDATE ON tax_proofs FOR EACH ROW EXECUTE FUNCTION app.tax_proof_log();
CREATE TRIGGER tax_proof_events_append_only BEFORE UPDATE OR DELETE ON tax_proof_events FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_proof_events_no_truncate BEFORE TRUNCATE ON tax_proof_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Rule 2, files: the employee adds ready tax_proof files they uploaded to a proof submitted in
-- the same transaction, up to five a round; the employee and round come from the proof.
-- +goose StatementBegin
CREATE FUNCTION app.tax_proof_file_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  p public.tax_proofs;
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO p FROM public.tax_proofs x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.proof_id;
  IF NOT FOUND OR NOT app.bound_user_is_employee(p.employee_id) THEN
    RAISE EXCEPTION 'only the employee adds files to their tax proof' USING ERRCODE = '42501';
  END IF;
  NEW.employee_id := p.employee_id; NEW.round := p.round; NEW.created_at := now();
  IF p.status <> 'submitted' OR p.submitted_at <> now() THEN
    RAISE EXCEPTION 'files are added to a tax proof as it is submitted' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'tax_proof' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'add a ready tax_proof file you uploaded' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.tax_proof_files x WHERE x.tenant_id = NEW.tenant_id AND x.proof_id = NEW.proof_id AND x.round = p.round) >= 5 THEN
    RAISE EXCEPTION 'a tax proof has at most five files' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_proof_file_guard() FROM PUBLIC;
CREATE TRIGGER tax_proof_files_guard BEFORE INSERT OR UPDATE ON tax_proof_files FOR EACH ROW EXECUTE FUNCTION app.tax_proof_file_guard();
CREATE TRIGGER tax_proof_files_append_only BEFORE UPDATE OR DELETE ON tax_proof_files FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER tax_proof_files_no_truncate BEFORE TRUNCATE ON tax_proof_files FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Rule 5.
REVOKE ALL ON tax_proofs, tax_proof_files, tax_proof_events FROM acube_app;
GRANT SELECT ON tax_proofs, tax_proof_files, tax_proof_events TO acube_app;
GRANT INSERT (tenant_id, employee_id, tax_year, section, claimed_amount),
  UPDATE (claimed_amount, status, verified_amount, reason) ON tax_proofs TO acube_app;
GRANT INSERT (tenant_id, proof_id, file_id) ON tax_proof_files TO acube_app;
CREATE POLICY tax_proofs_select ON tax_proofs AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations());
CREATE POLICY tax_proofs_insert ON tax_proofs AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY tax_proofs_update ON tax_proofs AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'))
  WITH CHECK (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'));
-- A proof's files and history: the employee and salary readers, not run managers, who read the
-- amounts in tax_proofs only, to compute runs (Codex, IMP-137).
CREATE POLICY tax_proof_files_select ON tax_proof_files AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage'));
CREATE POLICY tax_proof_files_insert ON tax_proof_files AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY tax_proof_events_select ON tax_proof_events AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage'));
CREATE POLICY tax_proof_events_insert ON tax_proof_events AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (false);

-- Rule 5, files: a proof's file is read by the employee and by salary readers (not by run
-- managers, who read the amounts only).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    ELSE false END
$$;
-- +goose StatementEnd

-- Rule 7. As 00058 made it, but for the 'declarations' fingerprint.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
  v_marks jsonb;
  v_case public.exit_cases;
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
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id AND NOT app.joiner_never_joined(v.employee_id);
  ELSIF r.kind = 'settlement' THEN
    SELECT * INTO v_case FROM public.exit_cases c WHERE c.tenant_id = r.tenant_id AND c.id = r.exit_case_id;
    v_people := ARRAY[v_case.employee_id];
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period)
       AND NOT app.joiner_never_joined(e.id); -- IMP-121: paid once HR confirms the joining
  END IF;
  v_people := coalesce(v_people, '{}');
  v_marks := jsonb_build_object(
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
         AND (r.kind <> 'settlement' OR EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = o.tenant_id AND l.run_id = o.id
                                                  AND l.employee_id = ANY (v_people)))
         AND CASE WHEN r.kind IN ('off_cycle', 'settlement') THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set). IMP-137:
    -- once proofs are due before the month ends, the due date and the proofs' states too (concat_ws
    -- drops the part before then, so the fingerprint is the one 00046 gave).
    'declarations', encode(sha256(convert_to(concat_ws(';', coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''),
      (SELECT concat_ws('|', 'proofs_due', w.proofs_due, (
          SELECT string_agg(concat_ws('|', p.id, p.status, p.verified_amount, p.version), ',' ORDER BY p.id)
            FROM public.tax_proofs p
           WHERE p.tenant_id = r.tenant_id AND p.employee_id = ANY (v_people) AND p.tax_year = w.tax_year))
         FROM public.tax_declaration_windows w
        WHERE w.tenant_id = r.tenant_id AND w.tax_year = extract(year FROM v_year)::int AND w.proofs_due < v_last)), 'UTF8')), 'hex'),
    -- IMP-108: approved loans of the run's people (a decision or a settlement changes it), and
    -- their recoveries in other approved or paid runs.
    'loans', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', o.id, o.decided_at, o.settle_requested_at), ',' ORDER BY o.id)
         FROM public.employee_loans o WHERE o.tenant_id = r.tenant_id AND o.employee_id = ANY (v_people) AND o.status = 'approved'),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_loan_recoveries x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'),
    -- IMP-112: the people's verified claims up to the month's end, and their payments in other
    -- approved or paid runs.
    'claims', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', c.id, c.verified_at), ',' ORDER BY c.id)
         FROM public.reimbursement_claims c WHERE c.tenant_id = r.tenant_id AND c.employee_id = ANY (v_people)
          AND c.status = 'verified' AND c.expense_date <= v_last),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_claim_payments x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'));
  IF r.kind <> 'settlement' THEN
    RETURN v_marks;
  END IF;
  -- IMP-125: a settlement also reads the exit's terms (folded into people), the leaver's leave of
  -- the LWD's year and the working calendar for the due dates (into leave), and the exit settings
  -- (into settings). Folded so the reported categories stay the same.
  RETURN v_marks || jsonb_build_object(
    'people', encode(sha256(convert_to(concat_ws('|', v_marks->>'people', v_case.separation_type, v_case.final_lwd, v_case.policy_lwd,
      v_case.notice_days, v_case.shortfall_days, v_case.waived_days, v_case.recovery_consent, v_case.prior_status, v_case.accepted_at), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(concat_ws(';', v_marks->>'leave',
      (SELECT string_agg(concat_ws('|', t.id, t.code, t.annual_days), ',' ORDER BY t.id) FROM public.leave_types t WHERE t.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', a.id, a.leave_type_id, a.days), ',' ORDER BY a.id) FROM public.leave_adjustments a
        WHERE a.tenant_id = r.tenant_id AND a.employee_id = ANY (v_people) AND a.year = extract(year FROM v_case.final_lwd)::int),
      (SELECT string_agg(concat_ws('|', q.id, q.leave_type_id, q.status, q.days), ',' ORDER BY q.id) FROM public.leave_requests q
        WHERE q.tenant_id = r.tenant_id AND q.employee_id = ANY (v_people) AND extract(year FROM q.start_date) = extract(year FROM v_case.final_lwd)),
      (SELECT array_to_string(s.weekly_off_days, ',') FROM public.leave_settings s WHERE s.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', h.id, h.holiday_date, h.holiday_calendar_id, k.status, k.branch_id), ',' ORDER BY h.id)
         FROM public.holidays h JOIN public.holiday_calendars k ON k.tenant_id = h.tenant_id AND k.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date BETWEEN v_case.final_lwd AND v_case.final_lwd + 92)), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(concat_ws(';', v_marks->>'settings',
      (SELECT concat_ws('|', x.notice_days_probation, x.notice_days_confirmed, array_to_string(x.notice_recovery_types, ','))
         FROM public.exit_settings x WHERE x.tenant_id = r.tenant_id)), 'UTF8')), 'hex'));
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
    RAISE EXCEPTION 'migration 00059 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- The file readers as 00056 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id))
    ELSE false END
$$;
-- +goose StatementEnd
-- The run fingerprints as 00058 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
  v_marks jsonb;
  v_case public.exit_cases;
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
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id AND NOT app.joiner_never_joined(v.employee_id);
  ELSIF r.kind = 'settlement' THEN
    SELECT * INTO v_case FROM public.exit_cases c WHERE c.tenant_id = r.tenant_id AND c.id = r.exit_case_id;
    v_people := ARRAY[v_case.employee_id];
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period)
       AND NOT app.joiner_never_joined(e.id); -- IMP-121: paid once HR confirms the joining
  END IF;
  v_people := coalesce(v_people, '{}');
  v_marks := jsonb_build_object(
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
         AND (r.kind <> 'settlement' OR EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = o.tenant_id AND l.run_id = o.id
                                                  AND l.employee_id = ANY (v_people)))
         AND CASE WHEN r.kind IN ('off_cycle', 'settlement') THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set).
    'declarations', encode(sha256(convert_to(coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'),
    -- IMP-108: approved loans of the run's people (a decision or a settlement changes it), and
    -- their recoveries in other approved or paid runs.
    'loans', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', o.id, o.decided_at, o.settle_requested_at), ',' ORDER BY o.id)
         FROM public.employee_loans o WHERE o.tenant_id = r.tenant_id AND o.employee_id = ANY (v_people) AND o.status = 'approved'),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_loan_recoveries x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'),
    -- IMP-112: the people's verified claims up to the month's end, and their payments in other
    -- approved or paid runs.
    'claims', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', c.id, c.verified_at), ',' ORDER BY c.id)
         FROM public.reimbursement_claims c WHERE c.tenant_id = r.tenant_id AND c.employee_id = ANY (v_people)
          AND c.status = 'verified' AND c.expense_date <= v_last),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_claim_payments x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'));
  IF r.kind <> 'settlement' THEN
    RETURN v_marks;
  END IF;
  -- IMP-125: a settlement also reads the exit's terms (folded into people), the leaver's leave of
  -- the LWD's year and the working calendar for the due dates (into leave), and the exit settings
  -- (into settings). Folded so the reported categories stay the same.
  RETURN v_marks || jsonb_build_object(
    'people', encode(sha256(convert_to(concat_ws('|', v_marks->>'people', v_case.separation_type, v_case.final_lwd, v_case.policy_lwd,
      v_case.notice_days, v_case.shortfall_days, v_case.waived_days, v_case.recovery_consent, v_case.prior_status, v_case.accepted_at), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(concat_ws(';', v_marks->>'leave',
      (SELECT string_agg(concat_ws('|', t.id, t.code, t.annual_days), ',' ORDER BY t.id) FROM public.leave_types t WHERE t.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', a.id, a.leave_type_id, a.days), ',' ORDER BY a.id) FROM public.leave_adjustments a
        WHERE a.tenant_id = r.tenant_id AND a.employee_id = ANY (v_people) AND a.year = extract(year FROM v_case.final_lwd)::int),
      (SELECT string_agg(concat_ws('|', q.id, q.leave_type_id, q.status, q.days), ',' ORDER BY q.id) FROM public.leave_requests q
        WHERE q.tenant_id = r.tenant_id AND q.employee_id = ANY (v_people) AND extract(year FROM q.start_date) = extract(year FROM v_case.final_lwd)),
      (SELECT array_to_string(s.weekly_off_days, ',') FROM public.leave_settings s WHERE s.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', h.id, h.holiday_date, h.holiday_calendar_id, k.status, k.branch_id), ',' ORDER BY h.id)
         FROM public.holidays h JOIN public.holiday_calendars k ON k.tenant_id = h.tenant_id AND k.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date BETWEEN v_case.final_lwd AND v_case.final_lwd + 92)), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(concat_ws(';', v_marks->>'settings',
      (SELECT concat_ws('|', x.notice_days_probation, x.notice_days_confirmed, array_to_string(x.notice_recovery_types, ','))
         FROM public.exit_settings x WHERE x.tenant_id = r.tenant_id)), 'UTF8')), 'hex'));
END
$$;
-- +goose StatementEnd
DROP TABLE tax_proof_events;
DROP TABLE tax_proof_files;
DROP TABLE tax_proofs;
DROP FUNCTION app.tax_proof_file_guard();
DROP FUNCTION app.tax_proof_log();
DROP FUNCTION app.tax_proof_check();
DROP FUNCTION app.tax_proof_guard();
DROP FUNCTION app.tax_year_payroll_closed(integer);
DROP FUNCTION app.tax_proof_declared(uuid, integer, text);
DELETE FROM app.application_audit_actions
 WHERE action IN ('tax_proof.submitted', 'tax_proof.verified', 'tax_proof.info_requested', 'tax_proof.rejected',
                  'tax_proof.undone', 'tax_proof.viewed');
