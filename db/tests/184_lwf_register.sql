-- Migration 00165 (Z-28f; KL-157): the LWF register's export is an application audit action, so the
-- application may record it. Red first: before 00165 the action is unknown. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'payroll_run.lwf_register_exported')::int, 1,
  'the LWF register''s export is an audit action');
