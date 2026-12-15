-- Migration 00054 (IMP-128, KL-110): who sees which onboarding checklist items, and what the
-- counts tell them. The spec ("IMP-121 and IMP-122", point 4): onboarding.manage reads every
-- item; onboarding.it (it_admin) IT's items only; onboarding.view (payroll) the payroll items;
-- the joiner their own checklist. A user holding several codes sees the union, and each code
-- covers only the joiners in its branches. app.onboarding_counts, the definer aggregate behind
-- progress, readiness, the KPIs and the attention list, counted every item for every reader
-- (00052); from 00054 it counts only the items the caller may read, so an IT or payroll reader
-- learns nothing about the joiner's or HR's other items, not even when they were last ticked.
-- Red first: before 00054 the counts cover every item. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set cbe '''00000000-0000-7000-8000-0000000021b1'''
\set uHr '''00000000-0000-7000-8000-0000000021a1'''
\set uIt '''00000000-0000-7000-8000-0000000021a2'''
\set uPay '''00000000-0000-7000-8000-0000000021a3'''
\set uBoth '''00000000-0000-7000-8000-0000000021a4'''
\set uItCbe '''00000000-0000-7000-8000-0000000021a5'''
\set uJoin '''00000000-0000-7000-8000-0000000021a6'''
\set onb '''00000000-0000-7000-8000-0000000021f1'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'scope-hr@tenant-a.example', 'HR', 'active'),
  (:uIt, :A, 'scope-it@tenant-a.example', 'IT', 'active'),
  (:uPay, :A, 'scope-pay@tenant-a.example', 'Payroll', 'active'),
  (:uBoth, :A, 'scope-both@tenant-a.example', 'IT and payroll', 'active'),
  (:uItCbe, :A, 'scope-itcbe@tenant-a.example', 'Coimbatore IT', 'active'),
  (:uJoin, :A, 'scope-join@tenant-a.example', 'Rahul', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000021d1', :A, 'scope_manage', 'Onboarding manage', false, false),
  ('00000000-0000-7000-8000-0000000021d2', :A, 'scope_it', 'Onboarding IT', false, false),
  ('00000000-0000-7000-8000-0000000021d3', :A, 'scope_view', 'Onboarding view', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000021d1', 'onboarding.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000021d2', 'onboarding.it', 'use'),
  (:A, '00000000-0000-7000-8000-0000000021d3', 'onboarding.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000021e1', :A, :uHr, '00000000-0000-7000-8000-0000000021d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000021e2', :A, :uIt, '00000000-0000-7000-8000-0000000021d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000021e3', :A, :uPay, '00000000-0000-7000-8000-0000000021d3', true, :uHr),
  ('00000000-0000-7000-8000-0000000021e4', :A, :uBoth, '00000000-0000-7000-8000-0000000021d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000021e5', :A, :uBoth, '00000000-0000-7000-8000-0000000021d3', true, :uHr),
  ('00000000-0000-7000-8000-0000000021e6', :A, :uItCbe, '00000000-0000-7000-8000-0000000021d2', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000021e6', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uIt, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBoth, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uItCbe, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uJoin, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set it '''3333333333333333333333333333333333333333333333333333333333333333'''
\set pay '''4444444444444444444444444444444444444444444444444444444444444444'''
\set both '''5555555555555555555555555555555555555555555555555555555555555555'''
\set itcbe '''7777777777777777777777777777777777777777777777777777777777777777'''
\set joiner '''6666666666666666666666666666666666666666666666666666666666666666'''

-- A joiner at the head office with one item of each kind: the joiner's document, a payroll item
-- of the joiner's and one of HR's, an IT item and an HR item.
SELECT app.company_today(:A) AS today \gset
SELECT pg_temp.as_app(:hr, format($q$SELECT employee_id::text FROM app.app_create_joiner('Rahul', 'Menon', %L::date + 6, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', '00000000-0000-7000-8000-0000000000a5')$q$, :'today')) AS rahul \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO onboardings (id, tenant_id, employee_id, personal_email, stage) VALUES (%L, '00000000-0000-7000-8000-00000000000a', %L, 'rahul@mail.example', 'offer_accepted') RETURNING stage$q$, :onb, :'rahul')),
  'offer_accepted', 'HR opens the onboarding');
\set item '$q$INSERT INTO onboarding_items (tenant_id, onboarding_id, key, item_group, title, owner, needs_verification, position) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000021f1'', %L, %L, %L, %L, false, %s) RETURNING state$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, 'age', 'documents', 'Proof of age', 'joiner', 1)), 'pending', 'the joiner''s document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, 'regime', 'payroll', 'Choose your tax regime', 'joiner', 2)), 'pending', 'a payroll item of the joiner''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, 'payacct', 'payroll', 'Salary account opened', 'hr', 3)), 'pending', 'a payroll item of HR''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, 'laptop', 'day_one', 'Laptop imaged and tagged', 'it', 4)), 'pending', 'an IT item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, 'induction', 'day_one', 'Induction booked', 'hr', 5)), 'pending', 'an HR item');
UPDATE employees SET user_id = :uJoin WHERE id = :'rahul';

-- The rows: each reader sees exactly the items the spec gives them; several codes, the union;
-- outside the code's branches, nothing.
\set items '$q$SELECT coalesce(string_agg(key, '','' ORDER BY position), ''none'') FROM onboarding_items WHERE onboarding_id = ''00000000-0000-7000-8000-0000000021f1''$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :items), 'age,regime,payacct,laptop,induction', 'onboarding.manage reads every item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, :items), 'age,regime,payacct,laptop,induction', 'the joiner reads their whole checklist');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :items), 'laptop', 'onboarding.it reads IT''s items only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :items), 'regime,payacct', 'onboarding.view reads the payroll items only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:both, :items), 'regime,payacct,laptop', 'both codes: the union');
SELECT pg_temp.assert_eq(pg_temp.as_app(:itcbe, :items), 'none', 'IT for another branch reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :items), 'none', 'another company reads none');

-- The counts (00054): only over the items the caller may read.
\set counts '$q$SELECT coalesce(string_agg(item_group || '':'' || owner || '':'' || done || ''/'' || total, '','' ORDER BY item_group, owner), ''none'') FROM app.onboarding_counts(''00000000-0000-7000-8000-0000000021f1'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :counts), 'day_one:hr:0/1,day_one:it:0/1,documents:joiner:0/1,payroll:hr:0/1,payroll:joiner:0/1', 'a manager counts every item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, :counts), 'day_one:hr:0/1,day_one:it:0/1,documents:joiner:0/1,payroll:hr:0/1,payroll:joiner:0/1', 'so does the joiner');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :counts), 'day_one:it:0/1', 'IT counts IT''s items only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :counts), 'payroll:hr:0/1,payroll:joiner:0/1', 'payroll counts the payroll items only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:both, :counts), 'day_one:it:0/1,payroll:hr:0/1,payroll:joiner:0/1', 'both codes count the union');
SELECT pg_temp.assert_eq(pg_temp.as_app(:itcbe, :counts), 'none', 'IT for another branch counts none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :counts), 'none', 'another company counts none');

-- When the joiner last ticked one of their own items is not IT's to learn.
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, $q$UPDATE onboarding_items SET state = 'done' WHERE onboarding_id = '00000000-0000-7000-8000-0000000021f1' AND key = 'age' RETURNING state$q$), 'done', 'the joiner ticks their document');
\set last '$q$SELECT coalesce(string_agg(item_group || '':'' || done || '':'' || (last_done_at IS NOT NULL), '','' ORDER BY item_group, owner), ''none'') FROM app.onboarding_counts(''00000000-0000-7000-8000-0000000021f1'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :last), 'day_one:0:false,day_one:0:false,documents:1:true,payroll:0:false,payroll:0:false', 'HR sees the tick');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :last), 'day_one:0:false', 'IT does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :last), 'payroll:0:false,payroll:0:false', 'nor does payroll');
