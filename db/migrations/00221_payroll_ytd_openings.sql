-- +goose Up
-- Z-43e (owner decision D-37; IMP-356): year-to-date pay and tax figures for the tax year, brought in
-- from another system when a company starts mid-year. One row per employee and tax year: what was
-- paid outside ACUBE from the tax year's start through a month. The regular, off-cycle and
-- settlement computations add it to what approved runs paid, for runs of later months, so TDS at
-- the margin, the HRA exemption's months, 80C's PF and professional tax see the whole year. Imported
-- once (the primary key); the import is audited as payroll.ytd_imported. The tax certificate draft
-- (Form 130) counts the figures as the paid-through month's pay; their TDS was deposited by the
-- earlier system, so no deposit of ACUBE's is shown for them.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
CREATE TABLE payroll_ytd_openings (
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  employee_id      uuid NOT NULL,
  tax_year         integer NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
  paid_through     date NOT NULL,
  months_paid      smallint NOT NULL CHECK (months_paid BETWEEN 0 AND 12),
  gross            numeric(14,2) NOT NULL CHECK (gross >= 0),
  taxable          numeric(14,2) NOT NULL CHECK (taxable >= 0),
  tds              numeric(14,2) NOT NULL CHECK (tds >= 0),
  employee_pf      numeric(14,2) NOT NULL CHECK (employee_pf >= 0),
  professional_tax numeric(14,2) NOT NULL CHECK (professional_tax >= 0),
  hra              numeric(14,2) NOT NULL CHECK (hra >= 0),
  basic            numeric(14,2) NOT NULL CHECK (basic >= 0),
  half_year_gross  numeric(14,2) NOT NULL CHECK (half_year_gross >= 0),
  created_by       uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employee_id, tax_year),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  -- The month is the first of a month within the tax year (April to March).
  CHECK (extract(day FROM paid_through) = 1
         AND paid_through >= make_date(tax_year, 4, 1) AND paid_through < make_date(tax_year + 1, 4, 1)),
  -- Regular months paid fit in the months covered.
  CHECK (months_paid <= ((extract(year FROM paid_through)::int - tax_year) * 12 + extract(month FROM paid_through)::int - 4 + 1))
);
COMMENT ON TABLE payroll_ytd_openings IS 'Z-43e (D-37, IMP-356): pay and tax of the tax year paid outside ACUBE through paid_through, added to the year to date of later runs. Amounts in rupees; half_year_gross is the gross in the professional-tax half-year that holds paid_through.';

SELECT app.apply_tenant_policy('payroll_ytd_openings');
REVOKE ALL ON payroll_ytd_openings FROM PUBLIC;
GRANT SELECT ON payroll_ytd_openings TO acube_app;
GRANT INSERT (tenant_id, employee_id, tax_year, paid_through, months_paid, gross, taxable, tds, employee_pf, professional_tax, hra, basic, half_year_gross, created_by)
  ON payroll_ytd_openings TO acube_app;
-- Read as payroll runs are; written by payroll runs managers, never for themselves.
CREATE POLICY payroll_ytd_openings_select ON payroll_ytd_openings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_ytd_openings_insert ON payroll_ytd_openings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id)
              AND created_by = app.current_user_id());
INSERT INTO app.application_audit_actions (action) VALUES ('payroll.ytd_imported');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00221 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'payroll.ytd_imported';
DROP TABLE payroll_ytd_openings;
