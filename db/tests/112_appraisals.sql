-- Migration 00088 (IMP-182; owner decision 2026-12-16 item 23; PERF-001): a simple yearly appraisal.
-- All-branch appraisals.manage opens a cycle; each employee in post gets an appraisal with their
-- manager as the appraiser; the stages go in order (self-review by the employee, rating by the
-- appraiser, sign-off by HR); the employee reads the rating only once signed off; HR never reads or
-- signs off their own; a closed cycle never changes; the settings and cycles are versioned and
-- lockable with the appraisals area; nothing in payroll reads an appraisal; another company sees
-- nothing. Red first: before 00088 none of this exists. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000019c1'''
\set uBr '''00000000-0000-7000-8000-0000000019c2'''
\set uAdm '''00000000-0000-7000-8000-0000000019c3'''
\set uRavi '''00000000-0000-7000-8000-0000000019c4'''
\set uMgr '''00000000-0000-7000-8000-0000000019c5'''
\set ravi '''00000000-0000-7000-8000-0000000019f1'''
\set mohan '''00000000-0000-7000-8000-0000000019f2'''
\set hema '''00000000-0000-7000-8000-0000000019f3'''
\set joiner '''00000000-0000-7000-8000-0000000019f4'''
\set gone '''00000000-0000-7000-8000-0000000019f5'''
\set pune '''00000000-0000-7000-8000-0000000019a2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'apr-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uBr, :A, 'apr-branch@tenant-a.example', 'Bindu Branch', 'active'),
  (:uAdm, :A, 'apr-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uRavi, :A, 'apr-ravi@tenant-a.example', 'Ravi K', 'active'),
  (:uMgr, :A, 'apr-mohan@tenant-a.example', 'Mohan M', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
  (:ravi, :A, :uRavi, 'ATS-000191', 'Ravi', 'K', '2025-01-06', 'active', NULL),
  (:mohan, :A, :uMgr, 'ATS-000192', 'Mohan', 'M', '2024-01-08', 'active', NULL),
  (:hema, :A, :uHr, 'ATS-000193', 'Hema', 'H', '2024-03-04', 'probation', NULL),
  (:joiner, :A, NULL, 'ATS-000194', 'Nila', 'New', current_date + 20, 'onboarding', NULL),
  (:gone, :A, NULL, 'ATS-000195', 'Gita', 'Gone', '2023-01-02', 'exited', '2024-06-30');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PN', 'Pune office');
-- Asha and Hema report to Mohan at the head office; Ravi and Mohan have no manager.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :asha, '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :mohan),
  (:A, :hema, '2024-03-04', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :mohan),
  (:A, :ravi, '2025-01-06', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL),
  (:A, :mohan, '2024-01-08', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000019d1', :A, 'apr_hr_test', 'Appraisals HR test', false, false),
  ('00000000-0000-7000-8000-0000000019d3', :A, 'apr_admin_test', 'Appraisals admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000019d1', 'appraisals.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000019d3', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000019e1', :A, :uHr, '00000000-0000-7000-8000-0000000019d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000019e3', :A, :uAdm, '00000000-0000-7000-8000-0000000019d3', true, :uHr);
-- Bindu holds appraisals.manage for the Pune office only, where nobody here works.
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by)
VALUES ('00000000-0000-7000-8000-0000000019e2', :A, :uBr, '00000000-0000-7000-8000-0000000019d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000019e2', :pune);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set br '''2222222222222222222222222222222222222222222222222222222222222222'''
\set adm '''3333333333333333333333333333333333333333333333333333333333333333'''
\set raviT '''4444444444444444444444444444444444444444444444444444444444444444'''
\set mgrT '''5555555555555555555555555555555555555555555555555555555555555555'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- Opens a cycle (%1 year) with its self-review due in a week and the ratings in three: its status.
\set open '$q$INSERT INTO appraisal_cycles (tenant_id, year, period_start, period_end, self_review_due, manager_review_due) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$s, make_date(%1$s, 1, 1), make_date(%1$s, 12, 31), current_date + 7, current_date + 21) RETURNING status$q$'
-- Rates (%1 appraisal, %2 rating): the stage after it.
\set rate '$q$WITH r AS (INSERT INTO appraisal_ratings (tenant_id, appraisal_id, rating, comments) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$L, %2$s, ''Fictional comments: steady delivery.'') RETURNING appraisal_id) SELECT (SELECT count(*) FROM r)::text$q$'

-- 1. The permission, the area, the audit actions and the notification types.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', scope, delegation_policy, sensitive::text) FROM app.permission_codes WHERE code = 'appraisals.manage'),
  'tenant admin_assignable true', 'appraisals.manage: assignable by an org admin, sensitive (it reads ratings and reviews)');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'appraisals.manage'),
  'hr:use,org_admin:may_assign', 'HR uses it; an org admin assigns it');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, screen_path, array_to_string(lock_tables, ',')) FROM app.policy_setting_areas WHERE key = 'appraisals'),
  'appraisals.manage none false /hr/appraisals/settings appraisal_settings,appraisal_cycles', 'the appraisals area: HR''s, not period-based, covering the cycles');
SELECT pg_temp.assert_eq((SELECT (default_source LIKE '%item 23%')::text FROM app.policy_setting_areas WHERE key = 'appraisals'), 'true', 'its source is the owner''s item 23');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', array_to_string(rating_labels, '|'), self_review_enabled::text, self_review_days, manager_review_days) FROM appraisal_settings WHERE tenant_id = :A),
  'Not met|Partly met|Met|Exceeded|Far exceeded true 14 14', 'the defaults: a 1 to 5 scale, a self-review, 14 and 14 days');
SELECT pg_temp.assert_eq((SELECT count(*) FROM appraisal_settings WHERE tenant_id = :B), 1::bigint, 'Tenant B has its own settings');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'appraisals' AND version = 1 AND effective_from IS NULL
                            AND value ? 'rating_labels' AND value ? 'appraisal_cycles'), 1::bigint, 'a baseline version from the start');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'appraisal.%'),
  -- Z-39a (00199) added appraisal.person_added and appraisal.person_removed (D-31 (7)); Z-39b (00200) appraisal.reminded.
  'appraisal.appraiser_changed,appraisal.cycle_closed,appraisal.cycle_opened,appraisal.cycle_updated,appraisal.person_added,appraisal.person_removed,appraisal.rated,appraisal.reminded,appraisal.self_review_submitted,appraisal.settings_updated,appraisal.signed_off,appraisal.viewed',
  'the API audits each change and HR''s reading of an appraisal');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', notification_type, category, link_path, email::text, mandatory::text), ',' ORDER BY notification_type)
                            FROM app.notification_types WHERE notification_type LIKE 'appraisal.%'),
  -- Z-39b (00200) added the reminders and HR's sign-off notice (KL-166).
  'appraisal.cycle_opened system /appraisals true false,appraisal.rating_due approvals /appraisals/team true false,appraisal.rating_reminder approvals /appraisals/team true false,appraisal.ready_for_sign_off approvals /hr/appraisals true false,appraisal.self_review_due system /appraisals true false,appraisal.signed_off system /appraisals true false',
  'notices with email that follows the company''s switch, never mandatory');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type LIKE 'appraisal.%' AND title ~* 'rating [0-9]|review:'), 0::bigint,
  'titles carry no rating and no review');

-- 2. The settings: all-branch appraisals.manage changes them; each label is 1 to 40 characters and different.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$WITH u AS (UPDATE appraisal_settings SET self_review_days = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'an employee changes no setting');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, $q$WITH u AS (UPDATE appraisal_settings SET self_review_days = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor a one-branch holder');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET rating_labels = ARRAY['Low', 'low', 'High'] RETURNING 1$q$), 'error 23514', 'labels are different whatever the case');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET rating_labels = ARRAY['Low', 'High'] RETURNING 1$q$), 'error 23514', 'a scale has at least 3 points');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET rating_labels = ARRAY['1','2','3','4','5','6','7','8','9','10','11'] RETURNING 1$q$), 'error 23514', 'and at most 10');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET rating_labels = ARRAY['Low', ' ', 'High'] RETURNING 1$q$), 'error 23514', 'a label is not blank');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET self_review_days = 10 RETURNING self_review_days::text$q$), '10', 'HR changes the self-review window');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'appraisals' AND (value->>'self_review_days')::int = 10), 1::bigint, 'the change is a new version');

-- 3. Opening a cycle: all-branch appraisals.manage only; one appraisal per employee in post, with their manager.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:open, 2026)), 'error 42501', 'an employee opens no cycle');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format(:open, 2026)), 'error 42501', 'nor a one-branch holder');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:open, 2026)), 'open', 'HR opens the 2026 cycle');
SELECT quote_literal(id::text) AS cyc FROM appraisal_cycles WHERE tenant_id = :A AND year = 2026 \gset
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', array_to_string(rating_labels, '|'), self_review_enabled::text, (opened_by = :uHr)::text, version) FROM appraisal_cycles WHERE id = :cyc),
  'Not met|Partly met|Met|Exceeded|Far exceeded true true 1', 'the cycle copies the scale and the self-review switch; who opened it is stamped');
SELECT pg_temp.assert_eq((SELECT string_agg(e.employee_code || ':' || a.stage || ':' || coalesce(m.employee_code, '-'), ',' ORDER BY e.employee_code)
                            FROM appraisals a JOIN employees e ON e.id = a.employee_id LEFT JOIN employees m ON m.id = a.appraiser_employee_id WHERE a.cycle_id = :cyc),
  'ATS-000001:self_review:ATS-000192,ATS-000191:self_review:-,ATS-000192:self_review:-,ATS-000193:self_review:ATS-000192',
  'Asha, Ravi, Mohan and Hema (in post, probation too); the joiner and the leaver are not appraised; each manager appraises');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:open, 2027)), 'error 23505', 'one open cycle at a time');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'appraisals'
                            AND jsonb_array_length(value->'appraisal_cycles') = 1), 1::bigint, 'the cycle is versioned with the area');
SELECT quote_literal(id::text) AS "aAsha" FROM appraisals WHERE cycle_id = :cyc AND employee_id = :asha \gset
SELECT quote_literal(id::text) AS "aRavi" FROM appraisals WHERE cycle_id = :cyc AND employee_id = :ravi \gset
SELECT quote_literal(id::text) AS "aHema" FROM appraisals WHERE cycle_id = :cyc AND employee_id = :hema \gset

-- 4. Confidential: the employee, the appraiser and HR covering the employee; never another company.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM appraisals$q$), '1', 'Asha sees her own appraisal');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, $q$SELECT count(*)::text FROM appraisals$q$), '3', 'Mohan sees his own and those he appraises (Asha, Hema)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$SELECT count(*)::text FROM appraisals$q$), '1', 'Ravi sees only his own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, $q$SELECT count(*)::text FROM appraisals$q$), '0', 'a holder for another branch sees none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT count(*)::text FROM appraisals$q$), '4', 'all-branch HR sees every one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT ((SELECT count(*) FROM appraisals) + (SELECT count(*) FROM appraisal_cycles))::text$q$), '0', 'another company sees no cycle and no appraisal');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM appraisal_cycles$q$), '1', 'the company reads its cycles');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$INSERT INTO appraisals (tenant_id, cycle_id, employee_id, stage) VALUES ('00000000-0000-7000-8000-00000000000a', gen_random_uuid(), '00000000-0000-7000-8000-0000000000a5', 'signed_off') RETURNING 1$q$),
  'error 42501', 'nobody adds an appraisal: the cycle does');

-- 5. The stages in order.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format(:rate, :aAsha, 4)), 'error 23514', 'Mohan does not rate before Asha''s self-review');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, format($q$WITH u AS (UPDATE appraisals SET self_review = 'Mine' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :aAsha)), '0', 'Ravi cannot write Asha''s review');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET self_review = 'By HR' WHERE id = %L RETURNING 1$q$, :aAsha)), 'error 42501', 'nor can HR');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING 1$q$, :aAsha)), 'error 23514', 'HR signs off nothing unrated');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$UPDATE appraisals SET self_review = 'Fictional: shipped the leave module.' WHERE id = %L RETURNING concat_ws(' ', stage, (self_submitted_at IS NOT NULL)::text)$q$, :aAsha)),
  'manager_review true', 'Asha writes her self-review; it goes to Mohan');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$UPDATE appraisals SET self_review = 'Again' WHERE id = %L RETURNING 1$q$, :aAsha)), 'error 23514', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING 1$q$, :aAsha)), 'error 23514', 'and she moves no stage');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, format(:rate, :aAsha, 4)), 'error 42501', 'only the appraiser rates');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format(:rate, :aAsha, 6)), 'error 23514', 'a rating is a point of the cycle''s scale');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format(:rate, :aAsha, 4)), '1', 'Mohan rates Asha');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', a.stage, r.rating, (r.rated_by = :uMgr)::text) FROM appraisals a JOIN appraisal_ratings r ON r.appraisal_id = a.id WHERE a.id = :aAsha),
  'hr_review 4 true', 'the rating sends it to HR; who rated is stamped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format($q$UPDATE appraisal_ratings SET rating = 3 WHERE appraisal_id = %L RETURNING rating::text$q$, :aAsha)), '3', 'Mohan changes it before the sign-off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET appraiser_employee_id = %L WHERE id = %L RETURNING 1$q$, :ravi, :aAsha)), 'error 23514', 'the appraiser does not change after the rating');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM appraisal_ratings$q$), '0', 'Asha does not see her rating before the sign-off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$SELECT count(*)::text FROM appraisal_ratings$q$), '0', 'nor does Ravi');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, $q$SELECT count(*)::text FROM appraisal_ratings$q$), '0', 'nor HR for another branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT string_agg(rating::text, ',') FROM appraisal_ratings$q$), '3', 'HR covering her does');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.bound_user_reads_appraisal_rating(%L)::text$q$, :aAsha)), 'false', 'the rule says so too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format($q$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING 1$q$, :aAsha)), 'null', 'HR for another branch signs off nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING concat_ws(' ', stage, (signed_off_by IS NOT NULL)::text)$q$, :aAsha)),
  'signed_off true', 'HR signs it off; who signed is stamped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', rating, comments) FROM appraisal_ratings$q$), '3 Fictional comments: steady delivery.', 'now Asha reads her rating and the comments');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format($q$UPDATE appraisal_ratings SET rating = 5 WHERE appraisal_id = %L RETURNING 1$q$, :aAsha)), 'error 23514', 'a signed-off rating never changes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET stage = 'hr_review' WHERE id = %L RETURNING 1$q$, :aAsha)), 'error 23514', 'nor goes back a stage');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format($q$DELETE FROM appraisal_ratings WHERE appraisal_id = %L RETURNING 1$q$, :aAsha)), 'error 42501', 'ratings are never deleted');

-- 6. Without a self-review: HR gives Ravi an appraiser; once the due date has passed, Mohan rates him without one.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET appraiser_employee_id = %L WHERE id = %L RETURNING 1$q$, :ravi, :aRavi)), 'error 23514', 'nobody appraises themselves');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET appraiser_employee_id = %L WHERE id = %L RETURNING 1$q$, :gone, :aRavi)), 'error 23514', 'the appraiser is in post');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format($q$UPDATE appraisals SET appraiser_employee_id = %L WHERE id = %L RETURNING 1$q$, :mohan, :aRavi)), 'null', 'a manager does not pick whom he appraises');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET appraiser_employee_id = %L WHERE id = %L RETURNING stage$q$, :mohan, :aRavi)), 'self_review', 'HR makes Mohan Ravi''s appraiser');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format(:rate, :aRavi, 2)), 'error 23514', 'not while Ravi''s self-review is still due');
UPDATE appraisal_cycles SET self_review_due = app.company_today(:A) - 1 WHERE id = :cyc;
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format(:rate, :aRavi, 2)), '1', 'after the due date Mohan rates without it');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', stage, coalesce(self_review, 'none')) FROM appraisals WHERE id = :aRavi), 'hr_review none', 'Ravi''s goes to HR without a self-review');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, format($q$UPDATE appraisals SET self_review = 'Late' WHERE id = %L RETURNING 1$q$, :aRavi)), 'error 23514', 'a self-review after the rating is refused');

-- 7. HR never reads or decides their own: Hema is HR and Mohan appraises her.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET self_review = 'Fictional: hired twelve people.' WHERE id = %L RETURNING stage$q$, :aHema)), 'manager_review', 'Hema writes her own self-review as an employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET appraiser_employee_id = %L WHERE id = %L RETURNING 1$q$, :ravi, :aHema)), 'error 42501', 'she does not change her own appraiser');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format(:rate, :aHema, 5)), '1', 'Mohan rates Hema');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT count(*)::text FROM appraisal_ratings WHERE appraisal_id = %L$q$, :aHema)), '0', 'Hema does not read her own rating before the sign-off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING 1$q$, :aHema)), 'error 42501', 'nor signs off her own appraisal');

-- 8. A closed cycle keeps its values; a new cycle takes the settings in force; the lock.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET rating_labels = ARRAY['Below', 'Meets', 'Above'] RETURNING cardinality(rating_labels)::text$q$), '3', 'HR moves the settings to a 3-point scale');
SELECT pg_temp.assert_eq((SELECT cardinality(rating_labels)::text FROM appraisal_cycles WHERE id = :cyc), '5', 'the open cycle keeps its 5-point scale');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$WITH u AS (UPDATE appraisal_cycles SET status = 'closed' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :cyc)), '0', 'an employee closes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisal_cycles SET manager_review_due = current_date + 30 WHERE id = %L RETURNING version::text$q$, :cyc)), '3', 'HR moves an open cycle''s due date');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisal_cycles SET status = 'closed' WHERE id = %L RETURNING concat_ws(' ', status, (closed_by IS NOT NULL)::text)$q$, :cyc)), 'closed true', 'HR closes the cycle');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisal_cycles SET manager_review_due = current_date + 40 WHERE id = %L RETURNING 1$q$, :cyc)), 'error 23514', 'a closed cycle keeps its dates');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisal_cycles SET status = 'open' WHERE id = %L RETURNING 1$q$, :cyc)), 'error 23514', 'and is never reopened');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgrT, format($q$UPDATE appraisal_ratings SET rating = 4 WHERE appraisal_id = %L RETURNING 1$q$, :aHema)), 'error 23514', 'its ratings never change');
-- Z-39c (00201, KL-168) changed this rule: HR may still sign off a rated appraisal after closing
-- (db test 219); every other change to a closed cycle's appraisals is still refused.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET stage = 'signed_off' WHERE id = %L RETURNING 1$q$, :aRavi)), '1', 'HR signs off a rated appraisal after closing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE appraisals SET removed_reason = 'Late' WHERE id = %L RETURNING 1$q$, :aRavi)), 'error 23514', 'nor its appraisals otherwise');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$DELETE FROM appraisal_cycles WHERE id = %L RETURNING 1$q$, :cyc)), 'error 42501', 'cycles are never deleted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('appraisals', 'Calibration under review')$q$), 'locked', 'an org admin locks the appraisals');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:open, 2027)), 'error ACB11', 'a locked area opens no cycle');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET self_review_enabled = false RETURNING 1$q$), 'error ACB11', 'nor changes a setting');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('appraisals', 'Review done')$q$), 'unlocked', 'unlocked again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_settings SET self_review_enabled = false RETURNING self_review_enabled::text$q$), 'false', 'then HR turns the self-review off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:open, 2027)), 'open', 'and opens 2027');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', cardinality(rating_labels), self_review_enabled::text, coalesce(self_review_due::text, 'none')) FROM appraisal_cycles WHERE tenant_id = :A AND year = 2027),
  '3 false none', 'the new cycle takes the settings in force: 3 points, no self-review');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT stage, ',') FROM appraisals a JOIN appraisal_cycles c ON c.id = a.cycle_id WHERE c.year = 2027), 'manager_review', 'its appraisals start with the manager');
SELECT pg_temp.assert_eq((SELECT cardinality(rating_labels)::text FROM appraisal_cycles WHERE id = :cyc), '5', 'the closed 2026 cycle keeps its scale');
-- The lock covers an open cycle too: no new dates and no closing (the Claude reviewer's M2, 2026-12-17).
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('appraisals', 'Calibration under review')$q$), 'locked', 'locked again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_cycles SET manager_review_due = current_date + 30 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND year = 2027 RETURNING 1$q$),
  'error ACB11', 'a locked area moves no due date');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE appraisal_cycles SET status = 'closed' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND year = 2027 RETURNING 1$q$),
  'error ACB11', 'and closes no cycle');
SELECT pg_temp.assert_eq((SELECT status FROM appraisal_cycles WHERE tenant_id = :A AND year = 2027), 'open', '2027 stays open');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('appraisals', 'Review done')$q$), 'unlocked', 'unlocked once more');

-- 9. No pay effect: nothing outside the appraisal functions reads an appraisal. 00268 (D-78 (7)):
-- app.record_export names the ratings export's kind and permission in one arm of its CASE, which
-- reads no appraisal; that arm alone is left out of the match. So is the provisional privacy notice
-- (00289), a text app.add_legal_texts gives a new company, which names appraisals among the data held.
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                           WHERE n.nspname = 'app' AND p.proname !~ 'appraisal'
                             AND pg_catalog.regexp_replace(CASE WHEN p.proname = 'add_legal_texts' THEN pg_catalog.regexp_replace(p.prosrc, $re$VALUES \(NEW\.id, '.*'\);$re$, '') ELSE p.prosrc END, $re$WHEN 'appraisal_ratings' THEN app\.current_user_has_permission\('appraisals\.export'\)$re$, '', 'g') ~* 'appraisal'), NULL::text,
  'no other database function (payroll, settlement, reports) reads appraisals');
SELECT pg_temp.assert_eq((SELECT string_agg(c.conrelid::regclass::text, ',') FROM pg_constraint c
                           WHERE c.contype = 'f' AND c.confrelid IN ('appraisals'::regclass, 'appraisal_ratings'::regclass, 'appraisal_cycles'::regclass)
                             AND c.conrelid::regclass::text !~ '^appraisal'), NULL::text, 'no other table refers to an appraisal');
