-- Prompt 06 migration 00009, unit D6a: company creation with the default role set and the
-- first admin (design v16 section 11.10, 11.5, 11.12 C; Stage D proposal r5 D.3, D.8, E.3
-- #2; role matrix sections 4 and 5a; BR-SEC-001; BR-PRJ-001; decision IMP-017).
-- * app.default_roles and app.default_role_permissions: owner-only seed tables whose exact
--   contents this test pins (v16 11.10: "a test asserts their exact contents"). The
--   code-level mapping is derived from the approved matrix (IMP-017, KL-11).
-- * platform_create_tenant(token, ...): a verified platform session; no role input; copies
--   the default roles; creates the first admin (invited) with org_admin, granted_by NULL
--   and provenance bootstrap_first_admin; the invitation token goes only to the encrypted
--   outbox (kind first_admin_invitation). Audited in both logs.
-- * Acceptance keeps a bootstrap_first_admin grant only for the company's recorded first
--   admin with the recorded email (11.10 "accept only for this user").
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000601', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000601', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-000000000601', sha256(convert_to(repeat('9b', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL);
\set P1 '00000000-0000-7000-8000-000000000601'

-- ---------------------------------------------------------------------------
-- The default role set (exact contents)
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT string_agg(key || ':' || name || ':' || requires_two_step, ',' ORDER BY key) FROM app.default_roles),
  'employee:Employee:false,finance_viewer:Finance viewer:false,hr:HR:true,it_admin:IT admin:false,org_admin:Organization admin:true,'
  'payroll:Payroll:true,people_manager:People manager:false,project_manager:Project manager:false',
  'the eight matrix roles; two-step for org admin, HR and payroll (BR-SEC-001)');
CREATE TEMP TABLE expected_use (role_key text, code text);
INSERT INTO expected_use VALUES
  ('employee', 'employees.directory.view'), ('employee', 'holidays.view'), ('employee', 'organization.structure.view'),
  ('people_manager', 'approvals.decide'), ('people_manager', 'holidays.view'), ('people_manager', 'projects.assignments.view'),
  ('project_manager', 'approvals.decide'), ('project_manager', 'holidays.view'), ('project_manager', 'projects.assignments.manage'),
  ('project_manager', 'projects.assignments.view'), ('project_manager', 'projects.master.manage'), ('project_manager', 'projects.master.view'),
  ('hr', 'approvals.decide'), ('hr', 'employees.bank.view'), ('hr', 'employees.documents.manage'), ('hr', 'employees.documents.view'),
  ('hr', 'employees.invitations.create'), ('hr', 'employees.records.manage'), ('hr', 'employees.records.view'), ('hr', 'holidays.calendar.manage'),
  ('hr', 'holidays.view'), ('hr', 'organization.settings.view'), ('hr', 'organization.structure.manage'), ('hr', 'organization.structure.view'),
  ('hr', 'projects.assignments.view'), ('hr', 'projects.master.view'), ('hr', 'users.manage'),
  ('hr', 'leave.view'), ('hr', 'leave.manage'), ('payroll', 'leave.view'), -- 00024 (S10, IMP-066)
  ('hr', 'attendance.view'), ('hr', 'attendance.manage'), ('payroll', 'attendance.view'), -- 00025 (S9, IMP-067)
  ('hr', 'timesheets.view'), -- 00026 (S12, IMP-068)
  ('hr', 'assets.view'), ('it_admin', 'assets.view'), ('it_admin', 'assets.manage'), -- 00027 (S13, IMP-069)
  ('payroll', 'payroll.settings.manage'), ('payroll', 'payroll.salary.manage'), ('hr', 'payroll.salary.manage'),
  ('finance_viewer', 'payroll.salary.view'), -- 00029 (IMP-078)
  ('payroll', 'payroll.runs.view'), ('payroll', 'payroll.runs.manage'), ('payroll', 'payroll.runs.approve'),
  ('finance_viewer', 'payroll.runs.view'), -- 00030 (IMP-079)
  ('hr', 'reports.view'), -- 00028 (S14, IMP-070)
  ('hr', 'reports.export'), -- 00113 (Z-09b1, D-08)
  ('payroll', 'payroll.bank_advice.export'), ('payroll', 'payroll.filings.export'), -- 00114 (Z-09b2, D-08)
  ('payroll', 'payroll.reports.export'), -- 00116 (Z-09b3b, D-08)
  ('hr', 'attendance.export'), -- 00176 (Z-32d, D-08)
  ('hr', 'timesheets.settings.manage'), ('org_admin', 'timesheets.settings.manage'), -- 00186 (Z-34b, D-23 (4))
  ('hr', 'timesheets.export'), ('project_manager', 'timesheets.export'), -- 00187 (Z-34c, D-23 (5), D-08)
  ('hr', 'announcements.manage'), -- 00051 (IMP-115)
  ('hr', 'onboarding.manage'), ('it_admin', 'onboarding.it'), ('payroll', 'onboarding.view'), -- 00052 (IMP-121)
  ('it_admin', 'helpdesk.it.handle'), ('it_admin', 'helpdesk.facilities.handle'), ('hr', 'helpdesk.hr.handle'),
  ('payroll', 'helpdesk.payroll.handle'), -- 00053 (IMP-117)
  ('org_admin', 'helpdesk.reports.handle'), -- 00263 (UX-E-414, D-81)
  ('hr', 'recruitment.manage'), -- 00272 (UX-B-026, D-80): job openings
  ('hr', 'exits.manage'), ('it_admin', 'exits.clear.it'), ('payroll', 'exits.clear.finance'), -- 00055 (IMP-124)
  ('hr', 'policies.manage'), -- 00084 (IMP-176)
  ('hr', 'appraisals.manage'), -- 00088 (IMP-182)
  ('hr', 'employees.erasure.manage'), -- 00089 (IMP-185)
  ('payroll', 'approvals.decide'), ('payroll', 'holidays.view'), ('payroll', 'organization.settings.view'), ('payroll', 'organization.structure.view'),
  ('finance_viewer', 'holidays.view'), ('finance_viewer', 'projects.billing.view'),
  ('it_admin', 'approvals.decide'), ('it_admin', 'holidays.view'), ('it_admin', 'organization.structure.view'), ('it_admin', 'projects.assignments.manage'),
  ('it_admin', 'projects.assignments.view'), ('it_admin', 'projects.master.manage'), ('it_admin', 'projects.master.view'),
  ('org_admin', 'access.roles.assign'), ('org_admin', 'access.roles.view'), ('org_admin', 'audit.export'), ('org_admin', 'audit.view'),
  ('org_admin', 'employees.invitations.create'), ('org_admin', 'holidays.view'), ('org_admin', 'organization.settings.manage'),
  ('org_admin', 'organization.settings.view'), ('org_admin', 'organization.structure.view'), ('org_admin', 'projects.billing.manage'),
  ('org_admin', 'projects.billing.view'), ('org_admin', 'users.manage'), ('org_admin', 'users.view'),
  ('org_admin', 'users.recovery.manage'); -- 00108 (D-03, Z-05): Recover user accounts, Organization admin only
SELECT pg_temp.assert_eq((SELECT count(*) FROM ((SELECT role_key, permission_code FROM app.default_role_permissions WHERE grant_kind = 'use' EXCEPT SELECT * FROM expected_use)
                                               UNION ALL (SELECT * FROM expected_use EXCEPT SELECT role_key, permission_code FROM app.default_role_permissions WHERE grant_kind = 'use')) d),
  0::bigint, 'default use rights equal the pinned set');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || '=' || n, ',' ORDER BY role_key) FROM (SELECT role_key, count(*) n FROM app.default_role_permissions WHERE grant_kind = 'may_assign' GROUP BY role_key) s),
  'org_admin=' || (SELECT count(*) FROM app.permission_codes WHERE scope = 'tenant'), 'may_assign: org_admin holds every tenant code; no other role holds any (matrix 5a)');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT d.role_key, ',' ORDER BY d.role_key) FROM app.default_role_permissions d
    JOIN app.permission_codes pc ON pc.code = d.permission_code WHERE d.grant_kind = 'use' AND pc.sensitive),
  'finance_viewer,hr,org_admin,payroll', 'only hr, org_admin, finance_viewer and payroll carry sensitive use rights (matrix: those grants need approval; payroll since IMP-078)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.default_role_permissions d JOIN app.permission_codes pc ON pc.code = d.permission_code WHERE pc.scope <> 'tenant'),
  0::bigint, 'no platform code in a default role');
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'app' AND table_name IN ('default_roles', 'default_role_permissions')
  AND grantee IN ('acube_app', 'acube_auth', 'acube_platform', 'PUBLIC')), 0::bigint, 'no runtime privilege on the seed tables');

-- ---------------------------------------------------------------------------
-- Refusals
-- ---------------------------------------------------------------------------
SELECT slug AS aslug, employee_id_prefix AS aprefix FROM tenants WHERE id = :A \gset
SET ROLE acube_platform;
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9b', 32), 'Gamma', NULL, 'gamma', 'GAM', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$,
  'ACB04', 'an unverified platform session');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('00', 32), 'Gamma', NULL, 'gamma', 'GAM', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$,
  'ACB04', 'an unknown platform session');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), '  ', NULL, 'gamma', 'GAM', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$, '22023', 'a blank name');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, 'Gamma!', 'GAM', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$, '22023', 'a bad slug');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, 'gamma', 'g1', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$, '22023', 'a bad prefix');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, 'gamma', 'GAM', 'Mars/Olympus', 'g@gamma.example', 'Gee')$$, '22023', 'an unknown time zone');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, 'gamma', 'GAM', 'Asia/Kolkata', 'not-an-email', 'Gee')$$, '22023', 'a bad email');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', '', 'gamma', 'GAM', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$, '22023', 'a blank legal name');
SELECT pg_temp.assert_fails(format($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, %L, 'GAM', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$,
  :'aslug'), '23505', 'a slug in use');
SELECT pg_temp.assert_fails(format($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, 'gamma', %L, 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$,
  :'aprefix'), '23505', 'a prefix in use');
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, 'gamma', 'GAM', 'Asia/Kolkata', 'ASHA@tenant-a.example', 'Gee')$$,
  'ACB04', 'an email in use in any company: the generic error');
RESET ROLE;
DELETE FROM app.mailer_keys;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails($$SELECT app.platform_create_tenant(repeat('9a', 32), 'Gamma', NULL, 'gamma', 'GAM', 'Asia/Kolkata', 'g@gamma.example', 'Gee')$$,
  'ACB02', 'no active mailer key');
RESET ROLE;
\i db/tests/_mailer_key.sql
SELECT pg_temp.assert_eq((SELECT count(*) FROM tenants WHERE slug = 'gamma'), 0::bigint, 'nothing created by a refusal');

-- ---------------------------------------------------------------------------
-- Creation
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), ' Gamma Works ', 'Gamma Works Private Limited', 'gamma', 'GAM', 'Asia/Kolkata',
                                  ' Gita@Gamma.example ', ' Gita G ') AS tg \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT name || '|' || legal_name || '|' || slug || '|' || employee_id_prefix || '|' || status || '|' || timezone FROM tenants WHERE id = :'tg'),
  'Gamma Works|Gamma Works Private Limited|gamma|GAM|active|Asia/Kolkata', 'the company');
SELECT pg_temp.assert_eq((SELECT count(*) FROM organization_settings WHERE tenant_id = :'tg') || ' ' || (SELECT next_value FROM employee_id_sequences WHERE tenant_id = :'tg'),
  '1 1', 'default settings and the employee ID sequence');
SELECT pg_temp.assert_eq((SELECT string_agg(r.key || ':' || r.is_system || ':' || r.requires_two_step, ',' ORDER BY r.key) FROM roles r WHERE r.tenant_id = :'tg'),
  (SELECT string_agg(d.key || ':true:' || d.requires_two_step, ',' ORDER BY d.key) FROM app.default_roles d), 'the default roles, as system roles');
SELECT pg_temp.assert_eq((SELECT count(*) FROM ((SELECT r.key, rp.permission_code, rp.grant_kind FROM role_permissions rp JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id WHERE rp.tenant_id = :'tg'
                                                EXCEPT SELECT role_key, permission_code, grant_kind FROM app.default_role_permissions)
                                               UNION ALL (SELECT role_key, permission_code, grant_kind FROM app.default_role_permissions
                                                EXCEPT SELECT r.key, rp.permission_code, rp.grant_kind FROM role_permissions rp JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id WHERE rp.tenant_id = :'tg')) d),
  0::bigint, 'exactly the default permissions');
SELECT pg_temp.assert_eq((SELECT u.email || '|' || u.display_name || '|' || u.status || '|' || (t.first_admin_user_id = u.id) || '|' || t.first_admin_email
  FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.tenant_id = :'tg'), 'Gita@Gamma.example|Gita G|invited|true|Gita@Gamma.example', 'the first admin is invited and recorded');
SELECT id AS fa FROM users WHERE tenant_id = :'tg' \gset
SELECT pg_temp.assert_eq((SELECT r.key || '|' || ur.all_branches || '|' || (ur.granted_by IS NULL) || '|' || ur.provenance FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = :'fa'),
  'org_admin|true|true|bootstrap_first_admin', 'org_admin with granted_by NULL and bootstrap provenance');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.tenant_creations), 0::bigint, 'the creation marker is removed');
-- D-07 (4), 00111: the first-admin notice (no token) is queued with the invitation.
SELECT pg_temp.assert_eq((SELECT count(*) || ' ' || string_agg(o.kind, ',' ORDER BY o.kind) || ' ' || min(ext.pgp_key_id(o.payload_ciphertext)) || ' ' || max(ext.pgp_key_id(o.payload_ciphertext))
                            FROM app.auth_email_outbox o WHERE o.tenant_id = :'tg' AND o.user_id = :'fa'),
  '2 first_admin_invitation,first_admin_notice 791825CA6FE1AC75 791825CA6FE1AC75', 'the token goes only to the encrypted outbox, with the notice');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE tenant_id = :'tg' AND user_id = :'fa' AND accepted_at IS NULL AND revoked_at IS NULL AND invited_by_user_id IS NULL), 1::bigint, 'one open invitation');
SELECT pg_temp.assert_eq((SELECT action || '|' || platform_user_id || '|' || target_tenant_id FROM platform_audit_events WHERE action = 'platform.tenant_created'),
  'platform.tenant_created|' || :'P1' || '|' || :'tg', 'platform log');
SELECT pg_temp.assert_eq((SELECT string_agg(action || ':' || actor_type || ':' || (actor_user_id IS NULL) || ':' || (details->>'platform_admin_id'), ',' ORDER BY action)
    FROM audit_events WHERE tenant_id = :'tg'),
  'user.invited:platform:true:' || :'P1' || ',user.role_granted:platform:true:' || :'P1', 'tenant log, actor platform (r5 D.3 key P)');
SELECT pg_temp.assert_eq((SELECT (details->>'invitation_id')::uuid = i.id AND (details->>'account_created')::boolean FROM audit_events e, invitations i
   WHERE e.tenant_id = :'tg' AND e.action = 'user.invited' AND i.user_id = :'fa'), true, 'user.invited details');

-- ---------------------------------------------------------------------------
-- First-admin acceptance (11.10)
-- ---------------------------------------------------------------------------
-- A second invited user holding a grant that claims bootstrap_first_admin provenance, and
-- a copy of the first admin whose email no longer matches the record, are refused it.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000611', :'tg', 'other@gamma.example', 'Other', 'invited');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance)
  SELECT :'tg', '00000000-0000-7000-8000-000000000611', r.id, true, :'fa', 'bootstrap_first_admin' FROM roles r WHERE r.tenant_id = :'tg' AND r.key = 'org_admin';
INSERT INTO invitations (tenant_id, user_id, token_hash, expires_at) VALUES
  (:'tg', '00000000-0000-7000-8000-000000000611', sha256(convert_to(repeat('c7', 32), 'UTF8')), now() + interval '1 day');
-- Accept the real first admin's invitation by its token hash: the test cannot know the
-- token (it is only in the outbox), so it installs a known token on that invitation.
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c8', 32), 'UTF8')) WHERE tenant_id = :'tg' AND user_id = :'fa';
SET ROLE acube_auth;
SELECT (app.auth_accept_invitation(repeat('c8', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$')
   AND (app.auth_accept_invitation(repeat('c7', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$') AS acc \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'acc'::text, 't', 'both accepted');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || u.status || ':' || coalesce((SELECT string_agg(r.key, '+') FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '-'), ',' ORDER BY u.display_name)
    FROM users u WHERE u.tenant_id = :'tg'), 'Gita G:active:org_admin,Other:active:-', 'the bootstrap grant activates only for the recorded first admin');
SELECT pg_temp.assert_eq((SELECT app.is_admin_equivalent(:'fa')), true, 'the first admin is admin-equivalent');
SELECT pg_temp.assert_eq((SELECT details->>'reason' FROM audit_events WHERE tenant_id = :'tg' AND action = 'user.role_revoked'), 'acceptance_check_failed', 'the refused bootstrap grant is audited');
