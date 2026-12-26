-- Migration 00260 (owner decision D-77, UX-D-028): a payroll settings manager reads the company's
-- legal details (the registrations Payroll settings shows, which payslips and filings print), read
-- only: the update policy is unchanged, so only an all-branch organisation settings manager changes
-- them; another permission still reads nothing. Red first: before 00260 the row is hidden. Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set pm '''00000000-0000-7000-8000-000000000411'''
\set clerk '''00000000-0000-7000-8000-000000000412'''
\set rpm '''00000000-0000-7000-8000-000000000401'''
\set rclerk '''00000000-0000-7000-8000-000000000402'''

INSERT INTO organization_legal_details (tenant_id, legal_name) VALUES (:A, 'Fictional Example Technologies Private Limited')
  ON CONFLICT (tenant_id) DO UPDATE SET legal_name = EXCLUDED.legal_name;
INSERT INTO roles (id, tenant_id, key, name) VALUES (:rpm, :A, 'payroll_settings_ld', 'Payroll settings'), (:rclerk, :A, 'payroll_runs_ld', 'Payroll runs');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rpm, 'payroll.settings.manage', 'use'), (:A, :rclerk, 'payroll.runs.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:pm, :A, 'pm-ld@tenant-a.example', 'Pavan P', 'active'), (:clerk, :A, 'clerk-ld@tenant-a.example', 'Cheran C', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :pm, :rpm, true, :pm), (:A, :clerk, :rclerk, true, :clerk);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, last_seen_at, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000431', :A, :pm, sha256(convert_to(repeat('8', 64), 'UTF8')), now(), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000432', :A, :clerk, sha256(convert_to(repeat('9', 64), 'UTF8')), now(), now() + interval '1 hour', now() + interval '2 hours');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS b FROM app.bind_session(repeat('8', 64)) \gset
SELECT pg_temp.assert_eq((SELECT legal_name FROM organization_legal_details), 'Fictional Example Technologies Private Limited', 'a payroll settings manager reads them');
UPDATE organization_legal_details SET legal_name = 'Changed';
SELECT pg_temp.assert_eq((SELECT legal_name FROM organization_legal_details), 'Fictional Example Technologies Private Limited', 'and changes nothing');
COMMIT;

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS b FROM app.bind_session(repeat('9', 64)) \gset
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM organization_legal_details), 0, 'another payroll permission reads nothing');
COMMIT;
