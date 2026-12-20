-- Z-20, owner decision D-10: statutory payroll values configurable, versioned with date, source and
-- tag, and confirmed and locked by a payroll adviser (payroll.statutory.confirm, sensitive).
-- * The defaults (owner-approved, generated from the coded rules) apply until a company adds its own
--   version; a company version of the same family and date replaces the default for that company.
-- * A version takes effect only after the last closed payroll month.
-- * Until the adviser confirms, a version is unconfirmed; confirming names the exact rule read.
-- * While a family has a confirmed version, only the adviser may add a version, and it is recorded
--   as confirmed by them.
-- * Written only through the functions; tenant-isolated; every step audited.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set rset '''00000000-0000-7000-8000-000000001441'''
\set radv '''00000000-0000-7000-8000-000000001442'''
\set remp '''00000000-0000-7000-8000-000000001443'''
\set rbset '''00000000-0000-7000-8000-000000001444'''
\set uset '''00000000-0000-7000-8000-000000001451'''
\set uadv '''00000000-0000-7000-8000-000000001452'''
\set uemp '''00000000-0000-7000-8000-000000001453'''
\set ubset '''00000000-0000-7000-8000-000000001454'''

INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:rset, :A, 'payroll_setter', 'Payroll setter'), (:radv, :A, 'payroll_adviser', 'Payroll adviser'),
  (:remp, :A, 'plain_staff', 'Plain staff'), (:rbset, :B, 'payroll_setter', 'Payroll setter B');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rset, 'payroll.settings.manage', 'use'), (:A, :radv, 'payroll.statutory.confirm', 'use'),
  (:A, :remp, 'holidays.view', 'use'), (:B, :rbset, 'payroll.settings.manage', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uset, :A, 'set144@tenant-a.example', 'Setter', 'active'), (:uadv, :A, 'adv144@tenant-a.example', 'Adviser', 'active'),
  (:uemp, :A, 'emp144@tenant-a.example', 'Staff', 'active'), (:ubset, :B, 'set144@tenant-b.example', 'Setter B', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :uset, :rset, true, :uset), (:A, :uadv, :radv, true, :uset), (:A, :uemp, :remp, true, :uset), (:B, :ubset, :rbset, true, :ubset);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT s.t::uuid, s.u::uuid, sha256(convert_to(repeat(s.tok, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:A, :uset, 'e1'), (:A, :uadv, 'e2'), (:A, :uemp, 'e3'), (:B, :ubset, 'e4')) s (t, u, tok);

CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- ---------------------------------------------------------------------------
-- The permission and the store
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT scope || ' ' || delegation_policy || ' ' || sensitive FROM app.permission_codes WHERE code = 'payroll.statutory.confirm'),
  'tenant admin_assignable true', 'the adviser''s permission is sensitive');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'payroll.statutory.confirm'),
  'org_admin:may_assign', 'no default role uses it; the Organization admin may assign it');
SELECT pg_temp.assert_true((SELECT count(*) FROM app.statutory_rule_defaults) > 0, 'the defaults are seeded');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'statutory_rule_versions', 'SELECT')
  AND NOT has_table_privilege('acube_app', 'statutory_rule_confirmations', 'SELECT')
  AND NOT has_table_privilege('acube_app', 'statutory_rule_versions', 'INSERT')
  AND NOT has_table_privilege('acube_app', 'statutory_rule_confirmations', 'INSERT')
  AND NOT has_table_privilege('acube_app', 'statutory_rule_versions', 'UPDATE')
  AND NOT has_table_privilege('acube_app', 'app.statutory_rule_defaults', 'SELECT'), 'read and written only through the functions');

-- ---------------------------------------------------------------------------
-- Reading: the defaults for a fresh company
-- ---------------------------------------------------------------------------
SELECT count(*) AS defaults FROM app.statutory_rule_defaults \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e3', 32)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.company_statutory_rules()), :defaults::bigint,
  'any bound user reads the rules: the defaults, none confirmed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.company_statutory_rules() WHERE origin <> 'default' OR confirmed_by IS NOT NULL), 0::bigint, 'all defaults, unconfirmed');
SELECT pg_temp.assert_fails($q$SELECT app.add_statutory_rule_version('esi', '2027-04-01', '{"ceiling": "21000.00"}', 'Test', 'S', NULL, 'Test')$q$, 'ACB04',
  'staff without the payroll settings permission may not add a version');
SELECT pg_temp.assert_fails($q$SELECT app.confirm_statutory_rule('esi', (SELECT min(effective_from) FROM app.company_statutory_rules() WHERE family = 'esi'), 'x')$q$, 'ACB04',
  'nor confirm');
COMMIT;

-- ---------------------------------------------------------------------------
-- A company version, by the payroll settings holder
-- ---------------------------------------------------------------------------
SELECT min(effective_from) AS esi_from FROM app.statutory_rule_defaults WHERE family = 'esi' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.add_statutory_rule_version('esi', '2027-04-01', '{"ceiling": "22000.00"}', 'Notification X', 'P', NULL, 'New ceiling')),
  'done/-', 'a new date adds a version');
SELECT pg_temp.assert_eq(pg_temp.res(app.add_statutory_rule_version('esi', :'esi_from', '{"ceiling": "21500.00"}', 'Company reading', 'S', NULL, 'Correction')),
  'done/-', 'the same date as a default replaces it for the company');
SELECT pg_temp.assert_eq(pg_temp.res(app.add_statutory_rule_version('esi', :'esi_from', '{"ceiling": "21500.00"}', 'Company reading', 'S', NULL, 'Again')),
  'conflict/no_change', 'the same rule again changes nothing');
SELECT pg_temp.assert_eq((SELECT string_agg(effective_from || ':' || origin || ':' || (rule->>'ceiling'), ',' ORDER BY effective_from) FROM app.company_statutory_rules() WHERE family = 'esi'),
  :'esi_from' || ':company:21500.00,2027-04-01:company:22000.00', 'the company''s ESI versions');
SELECT pg_temp.assert_fails($q$SELECT app.add_statutory_rule_version('esi', '2027-05-01', '{"ceiling": "1"}', 'X', 'C', NULL, 'Conflict without its other reading')$q$, '23514',
  'a conflicting source names its other reading');
SELECT pg_temp.assert_fails($q$SELECT app.add_statutory_rule_version('esi', '2027-05-01', '{"ceiling": "1"}', 'X', 'S', NULL, '  ')$q$, '23514', 'a reason is required');
SELECT pg_temp.assert_fails($q$SELECT app.add_statutory_rule_version('madeup', '2027-05-01', '{"x": 1}', 'X', 'S', NULL, 'Unknown family')$q$, '23514', 'only known kinds of rule');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'statutory_rule.versioned' AND tenant_id = :A AND actor_user_id = :uset), 2::bigint,
  'each version is audited');

-- Company B sees only the defaults.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e4', 32)) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.company_statutory_rules() WHERE origin = 'company'), 0::bigint, 'company B sees none of A''s versions');
COMMIT;

-- ---------------------------------------------------------------------------
-- The closed period
-- ---------------------------------------------------------------------------
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001444a1', :A, '2027-06-01', '2027-06-30', 'approved', now(), :uset, now(), :uadv);
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.add_statutory_rule_version('esi', '2027-06-30', '{"ceiling": "23000.00"}', 'X', 'S', NULL, 'Late')),
  'conflict/closed_period', 'not inside a closed payroll month');
SELECT pg_temp.assert_eq(pg_temp.res(app.add_statutory_rule_version('esi', '2027-07-01', '{"ceiling": "23000.00"}', 'X', 'S', NULL, 'Next month')),
  'done/-', 'from the first open month');
COMMIT;

-- ---------------------------------------------------------------------------
-- The adviser confirms and locks
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e1', 32)) \gset
SELECT pg_temp.assert_fails($q$SELECT app.confirm_statutory_rule('esi', '2027-04-01', app.statutory_rule_sha('{"ceiling": "22000.00"}'))$q$, 'ACB04',
  'the payroll settings holder cannot confirm');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.confirm_statutory_rule('esi', '2027-04-01', app.statutory_rule_sha('{"ceiling": "21999.00"}'))),
  'conflict/changed', 'confirming names the rule read: a different one is refused');
SELECT pg_temp.assert_eq(pg_temp.res(app.confirm_statutory_rule('esi', '2027-04-01', app.statutory_rule_sha('{"ceiling": "22000.00"}'))),
  'done/-', 'the adviser confirms');
SELECT pg_temp.assert_eq(pg_temp.res(app.confirm_statutory_rule('esi', '2027-04-01', app.statutory_rule_sha('{"ceiling": "22000.00"}'))),
  'conflict/already_confirmed', 'once');
SELECT pg_temp.assert_fails($q$SELECT app.confirm_statutory_rule('esi', '2030-01-01', 'x')$q$, 'ACB04', 'an unknown date');
SELECT pg_temp.assert_eq((SELECT (confirmed_by = :uadv)::text FROM app.company_statutory_rules() WHERE family = 'esi' AND effective_from = '2027-04-01'),
  'true', 'the confirmation shows who');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e1', 32)) \gset
SELECT pg_temp.assert_fails($q$SELECT app.add_statutory_rule_version('esi', '2027-09-01', '{"ceiling": "24000.00"}', 'X', 'S', NULL, 'After the lock')$q$, 'ACB04',
  'once confirmed, the payroll settings holder may no longer change the family');
SELECT pg_temp.assert_eq(pg_temp.res(app.add_statutory_rule_version('bonus', '2027-09-01', '{"x": 2}', 'X', 'S', NULL, 'Another family')),
  'done/-', 'other families are not locked');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.add_statutory_rule_version('esi', '2027-09-01', '{"ceiling": "24000.00"}', 'Notification Y', 'P', NULL, 'Adviser change')),
  'done/-', 'the adviser may change a locked family');
SELECT pg_temp.assert_eq((SELECT (confirmed_by = :uadv)::text FROM app.company_statutory_rules() WHERE family = 'esi' AND effective_from = '2027-09-01'),
  'true', 'and the new version is confirmed by them');
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY id) FROM audit_events WHERE tenant_id = :A AND actor_user_id = :uadv AND action LIKE 'statutory_rule.%'),
  'statutory_rule.confirmed,statutory_rule.versioned', 'the adviser''s steps are audited');

-- ---------------------------------------------------------------------------
-- The statutory file formats (KL-153; D-10): the adviser confirms each format the product writes
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM information_schema.role_table_grants
  WHERE table_name = 'statutory_format_confirmations' AND grantee = 'acube_app'), '0', 'no grants on the format confirmations');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e1', 32)) \gset
SELECT pg_temp.assert_fails($q$SELECT app.confirm_statutory_format('epfo_ecr_2_0')$q$, 'ACB04', 'the payroll settings holder cannot confirm a format');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.statutory_format_confirmations()), '0', 'none confirmed yet');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e2', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.confirm_statutory_format('epfo_ecr_2_0')), 'done/-', 'the adviser confirms the ECR format');
SELECT pg_temp.assert_eq(pg_temp.res(app.confirm_statutory_format('epfo_ecr_2_0')), 'conflict/already_confirmed', 'once');
SELECT pg_temp.assert_fails($q$SELECT app.confirm_statutory_format('Not a key!')$q$, '23514', 'a format key has the product''s shape');
SELECT pg_temp.assert_eq((SELECT format_key || '/' || (confirmed_by = :uadv)::text FROM app.statutory_format_confirmations()),
  'epfo_ecr_2_0/true', 'the confirmation shows the format and who');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE tenant_id = :A AND actor_user_id = :uadv AND action = 'statutory_format.confirmed'),
  '1', 'confirming a format is audited');
