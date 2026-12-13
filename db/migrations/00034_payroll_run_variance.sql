-- Migration 00034 (IMP-091, PAY-005): comparing a payroll run with the month before.
-- Provisional defaults under the owner's 2026-12-13 decision to go with recommended defaults
-- (BUSINESS_RULE_DECISIONS.md, "Variance against last month").
--
-- 1. payroll_run_lines gains monthly_earnings (the salary's full-month earnings, before
--    proration) and variable_earnings (the month's one-time earnings, unprorated, part of
--    gross). Computing a run writes both, so the change in gross between two months splits
--    exactly into joiners, leavers, salary revisions, one-time pay and paid days, from the
--    lines alone: run viewers need not read salaries (payroll.salary.view) to see it.
--    Existing lines are filled from the salary they were computed on and their own items.
-- 2. Audit action payroll_run.variance_viewed: small groups (one joiner) reveal one person's
--    pay, so reading the comparison is audited like the lines it is built from.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('payroll_run.variance_viewed');

ALTER TABLE payroll_run_lines
  ADD COLUMN monthly_earnings  numeric(12, 2) NOT NULL DEFAULT 0 CHECK (monthly_earnings >= 0),
  ADD COLUMN variable_earnings numeric(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE payroll_run_lines
  ADD CONSTRAINT payroll_run_lines_variable_earnings_check CHECK (variable_earnings >= 0 AND variable_earnings <= gross);

-- Fill existing lines. Salary items come first on a line, in the salary's order (IMP-079), so
-- the items after the salary's lines are the one-time pay. The guard that locks approved runs
-- is set aside for this one statement only.
ALTER TABLE payroll_run_lines DISABLE TRIGGER payroll_run_lines_guard;
UPDATE payroll_run_lines l
   SET monthly_earnings = s.monthly,
       variable_earnings = coalesce((SELECT sum(i.amount) FROM payroll_run_line_items i
                                      WHERE i.tenant_id = l.tenant_id AND i.line_id = l.id
                                        AND i.kind = 'earning' AND i.position > s.n), 0)
  FROM (SELECT x.id, coalesce(sum(sl.monthly_amount), 0) AS monthly, count(sl.id) AS n
          FROM payroll_run_lines x
          LEFT JOIN employee_salary_lines sl ON sl.tenant_id = x.tenant_id AND sl.salary_id = x.salary_id
         GROUP BY x.id) s
 WHERE s.id = l.id AND l.error IS DISTINCT FROM 'no_salary';
ALTER TABLE payroll_run_lines ENABLE TRIGGER payroll_run_lines_guard;

GRANT INSERT (monthly_earnings, variable_earnings) ON payroll_run_lines TO acube_app;
COMMENT ON COLUMN payroll_run_lines.monthly_earnings IS 'The salary''s full-month earnings before proration (IMP-091).';
COMMENT ON COLUMN payroll_run_lines.variable_earnings IS 'The month''s one-time earnings, unprorated, included in gross (IMP-091).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00034 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE payroll_run_lines DROP COLUMN variable_earnings, DROP COLUMN monthly_earnings;
DELETE FROM app.application_audit_actions WHERE action = 'payroll_run.variance_viewed';
