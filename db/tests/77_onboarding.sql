-- Migration 00052 (IMP-121, HR-006): onboarding. A joiner is an employee record in status
-- onboarding, created by an onboarding manager for a branch they cover (app_create_joiner);
-- the onboarding moves forward one stage at a time (offer accepted, documents, IT setup,
-- joined) or is withdrawn with a reason; joining needs the joining date to have come and sets
-- the employee to probation (BR-ONB-001), withdrawing sets them to exited. Checklist items are
-- copies per joiner: the joiner (or HR) ticks the joiner's items, IT only IT's, HR verifies those
-- that need it. Managers and IT and payroll read within their branch scope, IT and payroll only
-- their items; the joiner reads their own. The offered CTC is read only by onboarding managers
-- and salary readers. Red first: before 00052 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set eng '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set cbe '''00000000-0000-7000-8000-0000000019b1'''
\set uHr '''00000000-0000-7000-8000-0000000019a1'''
\set uLim '''00000000-0000-7000-8000-0000000019a2'''
\set uIt '''00000000-0000-7000-8000-0000000019a3'''
\set uPay '''00000000-0000-7000-8000-0000000019a4'''
\set uSal '''00000000-0000-7000-8000-0000000019a5'''
\set uJoin '''00000000-0000-7000-8000-0000000019a6'''

-- The permissions (rule 1) and the audit names (rule 9).
SELECT pg_temp.assert_eq((SELECT string_agg(code || ' ' || scope || ' ' || delegation_policy || ' ' || sensitive, ',' ORDER BY code) FROM app.permission_codes WHERE code LIKE 'onboarding.%'),
  'onboarding.it tenant admin_assignable false,onboarding.manage tenant admin_assignable true,onboarding.view tenant admin_assignable false',
  'onboarding codes: manage is sensitive (it creates employee records and reads offered pay)');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code) FROM app.default_role_permissions WHERE permission_code LIKE 'onboarding.%'),
  'hr:onboarding.manage:use,it_admin:onboarding.it:use,org_admin:onboarding.it:may_assign,org_admin:onboarding.manage:may_assign,org_admin:onboarding.view:may_assign,payroll:onboarding.view:use',
  'hr manages, IT does IT items, payroll reads payroll items; org_admin may assign each');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'onboarding.%'),
  'onboarding.advanced,onboarding.created,onboarding.item_done,onboarding.item_undone,onboarding.item_verified,onboarding.offer_viewed,onboarding.reminded,onboarding.settings_updated,onboarding.updated,onboarding.withdrawn',
  'every write is audited');
SELECT pg_temp.assert_fails($$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ('00000000-0000-7000-8000-00000000000a', 'ATS-000190', 'X', 'Y', '2026-01-01', 'hired')$$,
  '23514', 'the status list is still closed');

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'onb-hr@tenant-a.example', 'HR', 'active'),
  (:uLim, :A, 'onb-lim@tenant-a.example', 'Branch HR', 'active'),
  (:uIt, :A, 'onb-it@tenant-a.example', 'IT', 'active'),
  (:uPay, :A, 'onb-pay@tenant-a.example', 'Payroll', 'active'),
  (:uSal, :A, 'onb-sal@tenant-a.example', 'Salary reader', 'active'),
  (:uJoin, :A, 'onb-join@tenant-a.example', 'Rahul', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :asha, '2026-01-05', :hq, :eng, :desig);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000019d1', :A, 'onb_manage', 'Onboarding manage', false, false),
  ('00000000-0000-7000-8000-0000000019d2', :A, 'onb_it', 'Onboarding IT', false, false),
  ('00000000-0000-7000-8000-0000000019d3', :A, 'onb_view', 'Onboarding view', false, false),
  ('00000000-0000-7000-8000-0000000019d4', :A, 'onb_sal', 'Salary view', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000019d1', 'onboarding.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000019d2', 'onboarding.it', 'use'),
  (:A, '00000000-0000-7000-8000-0000000019d3', 'onboarding.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000019d4', 'payroll.salary.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000019e1', :A, :uHr, '00000000-0000-7000-8000-0000000019d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000019e2', :A, :uLim, '00000000-0000-7000-8000-0000000019d1', false, :uHr),
  ('00000000-0000-7000-8000-0000000019e3', :A, :uIt, '00000000-0000-7000-8000-0000000019d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000019e4', :A, :uPay, '00000000-0000-7000-8000-0000000019d3', true, :uHr),
  ('00000000-0000-7000-8000-0000000019e5', :A, :uSal, '00000000-0000-7000-8000-0000000019d4', true, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000019e2', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLim, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uIt, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSal, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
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
\set asha_tok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set lim '''2222222222222222222222222222222222222222222222222222222222222222'''
\set it '''3333333333333333333333333333333333333333333333333333333333333333'''
\set pay '''4444444444444444444444444444444444444444444444444444444444444444'''
\set sal '''5555555555555555555555555555555555555555555555555555555555555555'''
\set joiner '''6666666666666666666666666666666666666666666666666666666666666666'''

-- Rule 2: a joiner is an employee record in status onboarding, created for a covered branch.
SELECT app.company_today(:A) AS today \gset
\set mk '$q$SELECT employee_id::text FROM app.app_create_joiner(%L, %L, %L::date + %s, %L, ''00000000-0000-7000-8000-0000000000a3'', ''00000000-0000-7000-8000-0000000000a4'', ''00000000-0000-7000-8000-0000000000a5'')$q$'
SELECT pg_temp.as_app(:hr, format(:mk, 'Rahul', 'Menon', :'today', 6, :hq)) AS rahul \gset
SELECT pg_temp.assert_true(:'rahul' ~ '^[0-9a-f-]{36}$', 'HR adds a joiner: ' || :'rahul');
SELECT pg_temp.assert_eq((SELECT employee_code || ' ' || status || ' ' || (joining_date - app.company_today(tenant_id)) || ' ' || (user_id IS NULL) FROM employees WHERE id = :'rahul'),
  'ATS-000002 onboarding 6 true', 'an employee before their joining day, with the next ID and no account');
SELECT pg_temp.assert_eq((SELECT count(*) || ' ' || min(effective_from - app.company_today(tenant_id)) || ' ' || bool_and(branch_id = :hq AND reporting_manager_id = :asha) FROM employee_positions WHERE employee_id = :'rahul'),
  '1 6 true', 'the first position starts on the joining day');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE action = 'employee.created' AND entity_id = :'rahul'), '1', 'the employee''s creation is audited');
SELECT pg_temp.as_app(:lim, format(:mk, 'Sneha', 'Pillai', :'today', 10, :hq)) AS sneha \gset
SELECT pg_temp.assert_true(:'sneha' ~ '^[0-9a-f-]{36}$', 'a branch-limited manager adds a joiner to their branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:mk, 'Karan', 'Shah', :'today', 13, :cbe)), 'error ACB04', 'not to another branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:mk, 'Karan', 'Shah', :'today', 13, :cbe)), 'error ACB04', 'IT does not add joiners');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:mk, 'Karan', 'Shah', :'today', 13, :cbe)), 'error ACB04', 'nor does an employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT employee_id::text FROM app.app_create_joiner('Karan', 'Shah', 'infinity', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$q$),
  'error 22023', 'a calendar joining date');
SELECT pg_temp.as_app(:hr, format(:mk, 'Karan', 'Shah', :'today', 13, :cbe)) AS karan \gset

-- The onboarding record.
\set onb '$q$INSERT INTO onboardings (id, tenant_id, employee_id, personal_email, stage) VALUES (%L, ''00000000-0000-7000-8000-00000000000a'', %L, %L, %L) RETURNING stage || '' '' || version || '' '' || (created_by = app.current_user_id())$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:onb, '00000000-0000-7000-8000-0000000019f1', :'rahul', 'rahul@mail.example', 'offer_accepted')),
  'offer_accepted 1 true', 'HR opens the onboarding; who is stamped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:onb, '00000000-0000-7000-8000-0000000019f9', :'karan', 'karan@mail.example', 'documents')),
  'error 23514', 'it starts at offer accepted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:onb, '00000000-0000-7000-8000-0000000019f9', :asha, 'asha@mail.example', 'offer_accepted')),
  'error 23514', 'only for an employee before their joining day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:onb, '00000000-0000-7000-8000-0000000019f9', :'karan', 'karan@mail.example', 'offer_accepted')),
  'error 42501', 'not for a joiner outside the caller''s branches');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:onb, '00000000-0000-7000-8000-0000000019f9', :'karan', 'karan@mail.example', 'offer_accepted')),
  'error 42501', 'IT does not open one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:onb, '00000000-0000-7000-8000-0000000019f2', :'sneha', 'sneha@mail.example', 'offer_accepted')),
  'offer_accepted 1 true', 'the branch manager opens Sneha''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:onb, '00000000-0000-7000-8000-0000000019f3', :'karan', 'karan@mail.example', 'offer_accepted')),
  'offer_accepted 1 true', 'HR opens Karan''s in Coimbatore');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:onb, '00000000-0000-7000-8000-0000000019f9', :'rahul', 'again@mail.example', 'offer_accepted')),
  'error 23505', 'one onboarding per employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$INSERT INTO onboardings (tenant_id, employee_id, personal_email, created_by) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'x@mail.example', '00000000-0000-7000-8000-0000000000a1') RETURNING 'x'$q$),
  'error 42501', 'the author is not typed in');

-- Rule 3: the checklist items, copied per joiner.
\set item '$q$INSERT INTO onboarding_items (tenant_id, onboarding_id, key, item_group, title, owner, needs_verification, position) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %L, %L, %L, %s, %s) RETURNING state$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f1', 'age', 'documents', 'Proof of age', 'joiner', 'true', 1)), 'pending', 'a joiner''s document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f1', 'regime', 'payroll', 'Choose your tax regime', 'joiner', 'false', 2)), 'pending', 'a payroll item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f1', 'laptop', 'day_one', 'Laptop imaged and tagged', 'it', 'false', 3)), 'pending', 'an IT item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f1', 'induction', 'day_one', 'Induction booked', 'hr', 'false', 4)), 'pending', 'an HR item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f1', 'age', 'documents', 'Again', 'joiner', 'false', 5)), 'error 23505', 'one item per key');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f1', 'Bad Key', 'documents', 'Bad', 'joiner', 'false', 6)), 'error 23514', 'a key is lower case');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f1', 'bogus', 'documents', 'Bad', 'buddy', 'false', 6)), 'error 23514', 'an owner is the joiner, HR or IT');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:item, '00000000-0000-7000-8000-0000000019f1', 'extra', 'day_one', 'Extra', 'it', 'false', 6)), 'error 42501', 'IT adds no items');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$INSERT INTO onboarding_items (tenant_id, onboarding_id, key, item_group, title, owner, position, state) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000019f1', 'done', 'documents', 'Done', 'joiner', 7, 'done') RETURNING state$q$),
  'error 42501', 'an item starts pending: its state is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:item, '00000000-0000-7000-8000-0000000019f3', 'age', 'documents', 'Proof of age', 'joiner', 'true', 1)), 'pending', 'Karan''s item');

-- The offer: only onboarding managers and salary readers read it.
\set offer '$q$INSERT INTO onboarding_offers (tenant_id, onboarding_id, ctc_offered) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %s) RETURNING ctc_offered::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:offer, '00000000-0000-7000-8000-0000000019f1', 600000)), '600000.00', 'HR records the CTC offered');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:offer, '00000000-0000-7000-8000-0000000019f3', 0)), 'error 23514', 'a positive CTC');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:offer, '00000000-0000-7000-8000-0000000019f3', 500000)), 'error 42501', 'IT records no offer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:offer, '00000000-0000-7000-8000-0000000019f3', 500000)), 'error 42501', 'nor a manager of another branch');
\set ctc '$q$SELECT coalesce(string_agg(ctc_offered::text, '',''), ''none'') FROM onboarding_offers$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :ctc), '600000.00', 'HR reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, :ctc), '600000.00', 'a salary reader reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :ctc), 'none', 'IT does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :ctc), 'none', 'the onboarding viewer does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, :ctc), '600000.00', 'so does a manager of the joiner''s branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :ctc), 'none', 'another company does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE onboarding_offers SET ctc_offered = 1 RETURNING 'x'$q$), 'error 42501', 'the offer is not changed');
SELECT pg_temp.assert_fails($q$DELETE FROM onboarding_offers$q$, 'P0001', 'nor deleted');

-- Reading (rule 4). Rahul gets his sign-in.
UPDATE employees SET user_id = :uJoin WHERE id = :'rahul';
\set who '$q$SELECT coalesce(string_agg(e.first_name, '','' ORDER BY e.first_name), ''none'') FROM onboardings o JOIN employees e ON e.id = o.employee_id$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :who), 'Karan,Rahul,Sneha', 'HR reads every joiner');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, :who), 'Rahul,Sneha', 'a branch manager reads their branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :who), 'Karan,Rahul,Sneha', 'IT reads the joiners');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :who), 'Karan,Rahul,Sneha', 'so does payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, :who), 'Rahul', 'the joiner reads their own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, :who), 'none', 'an employee reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :who), 'none', 'another company reads none');
\set items '$q$SELECT coalesce(string_agg(key, '','' ORDER BY position), ''none'') FROM onboarding_items WHERE onboarding_id = ''00000000-0000-7000-8000-0000000019f1''$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :items), 'age,regime,laptop,induction', 'HR reads every item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, :items), 'age,regime,laptop,induction', 'so does the joiner');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :items), 'laptop', 'IT reads IT''s items');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :items), 'regime', 'payroll reads the payroll items');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, :items), 'none', 'an employee reads none');
-- The counts are for anyone who reads the onboarding, over every item.
\set counts '$q$SELECT coalesce(string_agg(item_group || '':'' || owner || '':'' || done || ''/'' || total, '','' ORDER BY item_group, owner), ''none'') FROM app.onboarding_counts(''00000000-0000-7000-8000-0000000019f1'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :counts), 'day_one:hr:0/1,day_one:it:0/1,documents:joiner:0/1,payroll:joiner:0/1', 'IT sees the whole count');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, :counts), 'none', 'an employee does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :counts), 'none', 'another company does not');

-- Ticking and verifying (rule 3).
\set tick '$q$UPDATE onboarding_items SET state = %L WHERE onboarding_id = ''00000000-0000-7000-8000-0000000019f1'' AND key = %L RETURNING state || '' '' || coalesce(done_by::text, ''-'') || '' '' || coalesce(verified_by::text, ''-'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:tick, 'done', 'age')), 'done 00000000-0000-7000-8000-0000000019a6 -', 'the joiner ticks their document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:tick, 'done', 'laptop')), 'error 42501', 'not IT''s item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:tick, 'done', 'induction')), 'error 42501', 'nor HR''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:tick, 'verified', 'age')), 'error 42501', 'nor verifies');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:tick, 'done', 'laptop')), 'error 42501', 'HR does not tick IT''s items');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:tick, 'done', 'laptop')), 'done 00000000-0000-7000-8000-0000000019a3 -', 'IT ticks the laptop');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:tick, 'done', 'regime')), 'ok', 'IT does not touch others (no row)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:tick, 'done', 'regime')), 'ok', 'payroll only reads (no row)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:tick, 'done', 'regime')), 'done 00000000-0000-7000-8000-0000000019a1 -', 'HR ticks for the joiner');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:tick, 'pending', 'regime')), 'pending - -', 'and unticks');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:tick, 'verified', 'regime')), 'error 23514', 'a pending item is not verified');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:tick, 'done', 'induction')), 'done 00000000-0000-7000-8000-0000000019a1 -', 'HR ticks its own item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:tick, 'verified', 'induction')), 'error 23514', 'an item that needs no check is not verified');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:tick, 'verified', 'age')), 'verified 00000000-0000-7000-8000-0000000019a6 00000000-0000-7000-8000-0000000019a2', 'HR of the branch verifies it');
SELECT pg_temp.assert_eq((SELECT state FROM onboarding_items WHERE onboarding_id = '00000000-0000-7000-8000-0000000019f1' AND key = 'age'), 'verified', 'verified');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:tick, 'pending', 'age')), 'error 23514', 'a verified item stays verified');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE onboarding_items SET title = 'Changed' RETURNING 'x'$q$), 'error 42501', 'the copy''s content does not change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE onboarding_items SET done_at = now() - interval '1 day' RETURNING 'x'$q$), 'error 42501', 'nor its times');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$DELETE FROM onboarding_items RETURNING 'x'$q$), 'error 42501', 'items are not deleted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :counts), 'day_one:hr:1/1,day_one:it:1/1,documents:joiner:1/1,payroll:joiner:0/1', 'done or verified counts');

-- Stages (rule 2). (set clause, onboarding)
\set upd '$q$UPDATE onboardings SET %s WHERE id = %L RETURNING stage || '' '' || version$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'it_setup'$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'one stage at a time');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'documents'$s$, '00000000-0000-7000-8000-0000000019f1')), 'documents 2', 'forward to documents; the version counts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'offer_accepted'$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'never back');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$stage = 'it_setup'$s$, '00000000-0000-7000-8000-0000000019f1')), 'ok', 'IT moves nothing (no row)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:upd, $s$stage = 'it_setup'$s$, '00000000-0000-7000-8000-0000000019f1')), 'ok', 'nor does the joiner');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'it_setup'$s$, '00000000-0000-7000-8000-0000000019f1')), 'it_setup 3', 'IT setup');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'joined'$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'not joined before the joining day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$buddy_employee_id = employee_id$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'no one is their own buddy');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, format($s$buddy_employee_id = %L$s$, :'karan'), '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'a buddy has joined');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, format($s$buddy_employee_id = %L, blocker_note = 'Release letter pending'$s$, :asha), '00000000-0000-7000-8000-0000000019f1')), 'it_setup 4', 'a buddy and a blocker');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$reminder_count = reminder_count + 1$s$, '00000000-0000-7000-8000-0000000019f1')), 'it_setup 5', 'a reminder');
SELECT pg_temp.assert_eq((SELECT reminder_count || ' ' || (last_reminded_at > now() - interval '1 minute') FROM onboardings WHERE id = '00000000-0000-7000-8000-0000000019f1'), '1 true', 'stamped now');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$reminder_count = reminder_count + 2$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'one reminder at a time');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$version = 9$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 42501', 'the version is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$joined_at = now()$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 42501', 'nor the joining time');
-- The joining date moves while not joined (the employee and their first position together).
\set move '$q$SELECT ''moved'' FROM app.app_set_joining_date(%L, %L::date + %s)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:move, '00000000-0000-7000-8000-0000000019f1', :'today', 0)), 'error ACB04', 'IT does not move it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:move, '00000000-0000-7000-8000-0000000019f3', :'today', 0)), 'error ACB04', 'nor a manager of another branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:move, '00000000-0000-7000-8000-0000000019f1', :'today', 0)), 'moved', 'HR moves Rahul''s joining to today');
SELECT pg_temp.assert_eq((SELECT (e.joining_date = app.company_today(e.tenant_id)) || ' ' || (p.effective_from = e.joining_date) FROM employees e JOIN employee_positions p ON p.employee_id = e.id WHERE e.id = :'rahul'),
  'true true', 'the record and its position');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE action = 'employee.updated' AND entity_id = :'rahul'), '1', 'audited as an employee change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'joined'$s$, '00000000-0000-7000-8000-0000000019f1')), 'joined 6', 'joined on the day');
SELECT pg_temp.assert_eq((SELECT e.status || ' ' || (o.joined_at IS NOT NULL) FROM employees e JOIN onboardings o ON o.employee_id = e.id WHERE e.id = :'rahul'), 'probation true', 'the employee is on probation (BR-ONB-001)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$blocker_note = NULL$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'a joined onboarding does not change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'withdrawn', withdrawn_reason = 'Late'$s$, '00000000-0000-7000-8000-0000000019f1')), 'error 23514', 'nor is withdrawn');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:move, '00000000-0000-7000-8000-0000000019f1', :'today', 1)), 'error 23514', 'its joining date does not move');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:tick, 'done', 'regime')), 'done 00000000-0000-7000-8000-0000000019a6 -', 'the joiner may still tick after joining');
-- Withdrawing, from any stage before joined, with a reason: the employee leaves.
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:upd, $s$stage = 'withdrawn'$s$, '00000000-0000-7000-8000-0000000019f2')), 'error 23514', 'a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:upd, $s$stage = 'withdrawn', withdrawn_reason = 'Accepted another offer'$s$, '00000000-0000-7000-8000-0000000019f2')), 'withdrawn 2', 'Sneha did not join');
SELECT pg_temp.assert_eq((SELECT e.status || ' ' || (e.exit_date = e.joining_date) || ' ' || (o.withdrawn_at IS NOT NULL) FROM employees e JOIN onboardings o ON o.employee_id = e.id WHERE e.id = :'sneha'),
  'exited true true', 'the employee record is closed on the joining date');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:upd, $s$stage = 'offer_accepted'$s$, '00000000-0000-7000-8000-0000000019f2')), 'error 23514', 'a withdrawn onboarding stays withdrawn');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:upd, $s$stage = 'documents'$s$, '00000000-0000-7000-8000-0000000019f3')), 'ok', 'a branch manager does not move another branch''s (no row)');
SELECT pg_temp.assert_fails($q$DELETE FROM onboardings$q$, 'P0001', 'onboardings are never deleted');
-- The joining status is a company setting (BR-ONB-001: probation by default).
SELECT pg_temp.as_app(:hr, format(:mk, 'Deepa', 'Nair', :'today', 0, :hq)) AS deepa \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:onb, '00000000-0000-7000-8000-0000000019f4', :'deepa', 'deepa@mail.example', 'offer_accepted')), 'offer_accepted 1 true', 'Deepa joins today');

-- Settings and the template (rules 3 and 5): all-branch managers write; everyone reads.
\set set '$q$INSERT INTO onboarding_settings (tenant_id, at_risk_days, at_risk_percent, behind_days, behind_percent, attention_days, it_due_days, calendar_weeks, joined_status, agenda) VALUES (''00000000-0000-7000-8000-00000000000a'', 7, 80, 14, 50, 7, 5, 6, %L, ''[]'') RETURNING version || '' '' || (updated_by = app.current_user_id())$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:set, 'active')), 'error 42501', 'a branch-limited manager does not set them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'hired')), 'error 23514', 'probation or active');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'active')), '1 true', 'HR sets them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE onboarding_settings SET at_risk_days = 20 RETURNING 'x'$q$), 'error 23514', 'at risk comes before behind');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE onboarding_settings SET agenda = '{}' RETURNING 'x'$q$), 'error 23514', 'the agenda is a list');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE onboarding_settings SET at_risk_days = 5 RETURNING version::text$q$), '2', 'the version counts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, $q$SELECT joined_status FROM onboarding_settings$q$), 'active', 'anyone in the company reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$SELECT count(*)::text FROM onboarding_settings$q$), '0', 'not another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'documents'$s$, '00000000-0000-7000-8000-0000000019f4')), 'documents 2', 'Deepa moves on');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'it_setup'$s$, '00000000-0000-7000-8000-0000000019f4')), 'it_setup 3', 'to IT setup');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$stage = 'joined'$s$, '00000000-0000-7000-8000-0000000019f4')), 'joined 4', 'and joins');
SELECT pg_temp.assert_eq((SELECT status FROM employees WHERE id = :'deepa'), 'active', 'with the company''s joining status');
\set tpl '$q$INSERT INTO onboarding_checklist_templates (tenant_id, key, item_group, title, owner, needs_verification, position) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, ''documents'', ''Proof of age'', ''joiner'', true, %s) RETURNING key$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:tpl, 'age', 1)), 'age', 'HR keeps the template');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:tpl, 'edu', 2)), 'error 42501', 'a branch-limited manager does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, $q$DELETE FROM onboarding_checklist_templates RETURNING 'x'$q$), 'ok', 'nor removes its items (no row)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$DELETE FROM onboarding_checklist_templates RETURNING key$q$), 'age', 'HR replaces the template');
SELECT pg_temp.assert_eq(pg_temp.as_app(:joiner, format(:tpl, 'edu', 2)), 'error 42501', 'the joiner does not');
