-- Migration 00037 (IMP-094, PAY-004, PAY-005): mid-month salary revisions. Provisional
-- default under the owner's 2026-12-13 decision to go with recommended defaults
-- (BUSINESS_RULE_DECISIONS.md, "Mid-month salary revisions").
--
-- payroll_run_line_salaries records, for each monthly line, the revisions it paid in order,
-- each one's part of the month and its share of the paid days. Arrears for a month compare
-- the revisions now in force in it with these, so they never depend on when a revision was
-- recorded relative to a computation. A trigger fills the run from the line and refuses a
-- part for an off-cycle line, outside the run's month, or from a revision that is not the
-- employee's or that has not taken effect by the end of its part; at commit a line's parts must be
-- whole (in order, back to back, adding up to its paid days, ending on its salary). Same locking guard,
-- grants and policies as the line items. Existing lines get one part: their own salary for
-- all their paid days.

-- +goose Up
CREATE TABLE payroll_run_line_salaries (
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  run_id    uuid NOT NULL,
  line_id   uuid NOT NULL,
  position  smallint NOT NULL CHECK (position BETWEEN 1 AND 31),
  salary_id uuid NOT NULL,
  from_date date NOT NULL,
  to_date   date NOT NULL,
  paid_days numeric(4, 1) NOT NULL CHECK (paid_days >= 0),
  PRIMARY KEY (tenant_id, line_id, position),
  UNIQUE (tenant_id, line_id, salary_id),
  CHECK (to_date >= from_date),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries (tenant_id, id)
);
COMMENT ON TABLE payroll_run_line_salaries IS 'The salary revisions a monthly run line paid, each for its part of the month (IMP-094).';
SELECT app.apply_tenant_policy('payroll_run_line_salaries');

-- +goose StatementBegin
CREATE FUNCTION app.payroll_line_salary_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_employee uuid;
  v_kind text;
  v_period date;
BEGIN
  -- Permission before state, as in app.payroll_run_guard: the guard fires after this.
  IF current_user = 'acube_app' AND NOT app.bound_user_all_scope('payroll.runs.manage') THEN
    RAISE EXCEPTION 'payroll.runs.manage is required' USING ERRCODE = '42501';
  END IF;
  SELECT l.run_id, l.employee_id, r.kind, r.period INTO NEW.run_id, v_employee, v_kind, v_period
    FROM public.payroll_run_lines l JOIN public.payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.line_id;
  IF v_kind IS DISTINCT FROM 'regular' THEN
    RAISE EXCEPTION 'salary parts belong to a monthly run''s line' USING ERRCODE = '23514';
  END IF;
  IF NEW.from_date < v_period OR NEW.to_date >= (v_period + interval '1 month')::date THEN
    RAISE EXCEPTION 'a salary part is within the run''s month' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employee_salaries s
                  WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.salary_id AND s.employee_id = v_employee
                    AND s.effective_from <= NEW.to_date) THEN
    RAISE EXCEPTION 'a salary part is paid from the employee''s own revision in force by its end' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_line_salary_row() FROM PUBLIC;
-- BEFORE triggers fire in name order: the run is filled ("fill") before the guard reads it.
CREATE TRIGGER payroll_run_line_salaries_fill BEFORE INSERT ON payroll_run_line_salaries FOR EACH ROW EXECUTE FUNCTION app.payroll_line_salary_row();
CREATE TRIGGER payroll_run_line_salaries_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_line_salaries FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();

-- At commit, a line's parts are whole: positions 1 to n, each part starting the day after
-- the one before ends, their paid days adding up to the line's, and the last paid from the
-- line's own salary (Codex review of IMP-094). It runs after deletes too: parts go only with
-- their line. The application writes all of a line's parts in one statement, after its line.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_line_salaries_whole() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END;
  v_line uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.line_id ELSE NEW.line_id END;
  v_paid numeric;
  v_salary uuid;
  v_bad boolean;
BEGIN
  SELECT l.paid_days, l.salary_id INTO v_paid, v_salary FROM public.payroll_run_lines l
   WHERE l.tenant_id = v_tenant AND l.id = v_line;
  IF NOT FOUND THEN
    RETURN NULL; -- the line was deleted since, and its parts with it
  END IF;
  SELECT bool_or(p.position <> p.n OR (p.n > 1 AND p.from_date <> p.prev_to + 1))
         OR sum(p.paid_days) <> v_paid
         OR (array_agg(p.salary_id ORDER BY p.position DESC))[1] IS DISTINCT FROM v_salary
    INTO v_bad
    FROM (SELECT s.position, s.salary_id, s.from_date, s.paid_days,
                 row_number() OVER (ORDER BY s.position) AS n,
                 lag(s.to_date) OVER (ORDER BY s.position) AS prev_to
            FROM public.payroll_run_line_salaries s WHERE s.tenant_id = v_tenant AND s.line_id = v_line) p;
  -- No parts left (a part deleted without its line): the salary comparison is true.
  IF v_bad IS NOT FALSE THEN
    RAISE EXCEPTION 'the salary parts of line % are not whole: in order, back to back, adding up to its paid days, ending on its salary', v_line
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_line_salaries_whole() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER payroll_run_line_salaries_whole AFTER INSERT OR DELETE ON payroll_run_line_salaries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.payroll_line_salaries_whole();

REVOKE INSERT, UPDATE, DELETE ON payroll_run_line_salaries FROM acube_app;
GRANT SELECT ON payroll_run_line_salaries TO acube_app;
GRANT INSERT (tenant_id, line_id, position, salary_id, from_date, to_date, paid_days) ON payroll_run_line_salaries TO acube_app;
GRANT DELETE ON payroll_run_line_salaries TO acube_app;
-- Like the line items: viewers, managers and approvers read, and an employee their own once
-- the run is disbursed; managers write, by computing.
CREATE POLICY payroll_run_line_salaries_select ON payroll_run_line_salaries AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve')
         OR EXISTS (SELECT 1 FROM public.payroll_run_lines l JOIN public.payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
               WHERE l.tenant_id = payroll_run_line_salaries.tenant_id AND l.id = payroll_run_line_salaries.line_id
                 AND p.status = 'disbursed' AND app.bound_user_is_employee(l.employee_id)));
CREATE POLICY payroll_run_line_salaries_insert ON payroll_run_line_salaries AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_line_salaries_delete ON payroll_run_line_salaries AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));

-- Existing monthly lines with a salary: one part, the employed days of the month as the
-- employee's dates stand now, kept within the month (approved runs are locked, so the
-- triggers are off for this copy of what was paid).
ALTER TABLE payroll_run_line_salaries DISABLE TRIGGER payroll_run_line_salaries_guard, DISABLE TRIGGER payroll_run_line_salaries_fill,
  DISABLE TRIGGER payroll_run_line_salaries_whole;
INSERT INTO payroll_run_line_salaries (tenant_id, run_id, line_id, position, salary_id, from_date, to_date, paid_days)
SELECT x.tenant_id, x.run_id, x.id, 1, x.salary_id, x.f, GREATEST(x.f, x.t), x.paid_days
  FROM (SELECT l.tenant_id, l.run_id, l.id, l.salary_id, l.paid_days,
               LEAST(GREATEST(r.period, e.joining_date), (r.period + interval '1 month - 1 day')::date) AS f,
               LEAST((r.period + interval '1 month - 1 day')::date, coalesce(e.exit_date, 'infinity'::date)) AS t
          FROM payroll_run_lines l
          JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
          JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
         WHERE r.kind = 'regular' AND l.salary_id IS NOT NULL) x;
ALTER TABLE payroll_run_line_salaries ENABLE TRIGGER payroll_run_line_salaries_guard, ENABLE TRIGGER payroll_run_line_salaries_fill,
  ENABLE TRIGGER payroll_run_line_salaries_whole;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00037 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE payroll_run_line_salaries;
DROP FUNCTION app.payroll_line_salaries_whole();
DROP FUNCTION app.payroll_line_salary_row();
