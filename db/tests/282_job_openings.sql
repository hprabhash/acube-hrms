-- Migration 00272 (owner decisions D-79, D-80 (5)): job openings under recruitment.manage, kept to
-- the branches the holder covers, closed and never deleted; the head office flag, at most one a
-- company; the branch cards' open positions. Red first: before 00272 none of it exists. Who
-- manages which opening is tested through the API. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', scope, delegation_policy, sensitive) FROM app.permission_codes WHERE code = 'recruitment.manage'),
  'tenant admin_assignable f', 'recruitment.manage: tenant-wide, assigned by an org admin, not sensitive');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'recruitment.manage'),
  'hr:use,org_admin:may_assign', 'HR uses it; an org admin may assign it');
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'job_openings'), true, 'row security');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.job_openings'::regclass AND polname LIKE 'job_openings_%'),
  'job_openings_insert,job_openings_select,job_openings_update', 'kept to the branches the holder covers');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.job_openings', 'DELETE'), false, 'closed, never deleted');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.job_openings', 'created_by', 'UPDATE'), false, 'who added it stays');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action IN ('job_opening.created', 'job_opening.updated')), 2, 'each change is audited');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE proname = 'app_set_head_office'), true, 'the head office moves only through the function');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.branches', 'is_head_office', 'UPDATE'), false, 'never written directly');
SELECT pg_temp.assert_eq((SELECT string_agg(a.attname, ',') FROM pg_proc p, unnest(p.proargnames) WITH ORDINALITY a(attname, n)
  WHERE p.proname = 'branch_card_summary' AND a.attname = 'open_positions'), 'open_positions', 'the branch card counts open positions');

-- One head office a company; an opening's rules.
\set A '''00000000-0000-7000-8000-00000000000a'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set west '''00000000-0000-7000-8000-0000000282b1'''
\set u '''00000000-0000-7000-8000-0000000282c1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:u, :A, 'r282@tenant-a.example', 'HR 282', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:west, :A, 'W282', 'West 282');
CREATE TEMP TABLE z AS SELECT :A::uuid AS tenant_id, :ho::uuid AS branch, :dep::uuid AS dept, :u::uuid AS u;
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM branches WHERE tenant_id = :A), 2, 'two branches to test with');
UPDATE branches SET is_head_office = true WHERE id = (SELECT branch FROM z);
SELECT pg_temp.assert_fails($$UPDATE branches SET is_head_office = true WHERE tenant_id = (SELECT tenant_id FROM z) AND id <> (SELECT branch FROM z)$$, '23505', 'a second head office');
SELECT pg_temp.assert_fails($$INSERT INTO job_openings (tenant_id, title, department_id, branch_id, positions, created_by) SELECT tenant_id, 'Engineer', dept, branch, 0, u FROM z$$, '23514', 'at least one position');
SELECT pg_temp.assert_fails($$INSERT INTO job_openings (tenant_id, title, department_id, branch_id, positions, created_by) SELECT tenant_id, ' Engineer', dept, branch, 1, u FROM z$$, '23514', 'a trimmed title');
SELECT pg_temp.assert_fails($$INSERT INTO job_openings (tenant_id, title, department_id, branch_id, positions, status, created_by) SELECT tenant_id, 'Engineer', dept, branch, 1, 'closed', u FROM z$$, '23514', 'closed has a time');
INSERT INTO job_openings (tenant_id, title, department_id, branch_id, positions, created_by) SELECT tenant_id, 'Engineer', dept, branch, 3, u FROM z;
SELECT pg_temp.assert_eq((SELECT status FROM job_openings WHERE branch_id = (SELECT branch FROM z)), 'open', 'opened when added');
