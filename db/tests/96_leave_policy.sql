-- Migration 00072 (IMP-154; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to F3): the leave
-- policy. leave_policy_settings is a policy area (leave_policy, period leave_year) with the owner's
-- provisional defaults; leave types accrue monthly or yearly, carry forward or lapse; refused
-- days are tracked; a year's close is append-only and dates later changes forward; work-from-home
-- requests count as present. Red first: before 00072 none of these exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set uHr '''00000000-0000-7000-8000-0000000096a1'''
\set uAdm '''00000000-0000-7000-8000-0000000096a2'''
\set uBHr '''00000000-0000-7000-8000-0000000096b1'''
\set el '''00000000-0000-7000-8000-0000000096c1'''
\set sl '''00000000-0000-7000-8000-0000000096c2'''
\set ml '''00000000-0000-7000-8000-0000000096c3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'lp-hr@tenant-a.example', 'Lata HR', 'active'),
  (:uAdm, :A, 'lp-admin@tenant-a.example', 'Leo Admin', 'active'),
  (:uBHr, :B, 'lp-hr@tenant-b.example', 'Bina HR', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000096d1', :A, 'lp_hr_test', 'Leave policy HR test', false, false),
  ('00000000-0000-7000-8000-0000000096d2', :A, 'lp_admin_test', 'Leave policy admin test', false, false),
  ('00000000-0000-7000-8000-0000000096d3', :B, 'lp_hr_test', 'Leave policy HR test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000096d1', 'leave.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000096d1', 'leave.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000096d2', 'organization.settings.manage', 'use'),
  (:B, '00000000-0000-7000-8000-0000000096d3', 'leave.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000096e1', :A, :uHr, '00000000-0000-7000-8000-0000000096d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000096e2', :A, :uAdm, '00000000-0000-7000-8000-0000000096d2', true, :uAdm),
  ('00000000-0000-7000-8000-0000000096e3', :B, :uBHr, '00000000-0000-7000-8000-0000000096d3', true, :uBHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, :uBHr, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set hr '''6666666666666666666666666666666666666666666666666666666666666666'''
\set adm '''7777777777777777777777777777777777777777777777777777777777777777'''
\set bhr '''8888888888888888888888888888888888888888888888888888888888888888'''
\set emp '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bemp '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- 1. The area: leave.manage owns it, a closed leave year dates changes, it holds statutory values.
SELECT pg_temp.assert_eq((SELECT owner_permission || ' ' || period_kind || ' ' || statutory::text || ' ' || array_to_string(lock_tables, ',') || ' ' || screen_path
  FROM app.policy_setting_areas WHERE key = 'leave_policy'), 'leave.manage leave_year true leave_policy_settings /hr/leave?tab=policy', 'the leave policy area');

-- 2. The owner's provisional defaults, for every company, as version 1 from the start.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', leave_law, carry_forward_cap_shops_act, carry_forward_cap_osh, encashment_rate, sick_leave_code, sick_paid_on_discharge,
  maternity_weeks, maternity_weeks_two_children, maternity_weeks_adoption, maternity_eligibility_days, miscarriage_weeks, tubectomy_weeks,
  pregnancy_illness_months, paternity_days, bereavement_days, medical_bonus, coalesce(wfh_monthly_cap::text, 'none'))
  FROM leave_policy_settings WHERE tenant_id = :A),
  'karnataka_shops_act 45.0 30.0 higher_of_both SL t 26 12 12 80 6 2 1 5 3 3500.00 none', 'items 4, 5, 21 and F1 to F3 as defaults');
SELECT pg_temp.assert_eq((SELECT count(*) FROM leave_policy_settings WHERE tenant_id = :B), 1::bigint, 'Tenant B has its own policy');
SELECT pg_temp.assert_eq((SELECT version || ' ' || coalesce(effective_from::text, 'start') || ' ' || (value->>'leave_law')
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'leave_policy'), '1 start karnataka_shops_act', 'the baseline version');

-- 3. HR changes the leave law (F1); others cannot; the change is a version with who.
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, $q$WITH u AS (UPDATE leave_policy_settings SET leave_law = 'osh_code' RETURNING 1) SELECT count(*)::text FROM u$q$),
  '0', 'an employee cannot change the policy');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_policy_settings SET leave_law = 'osh_code', wfh_monthly_cap = 4 RETURNING leave_law$q$),
  'osh_code', 'HR switches to the OSH Code and sets a WFH cap');
SELECT pg_temp.assert_eq((SELECT version || ' ' || changed_by::text || ' ' || (value->>'leave_law') || ' ' || (value->>'wfh_monthly_cap')
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'leave_policy' ORDER BY version DESC LIMIT 1), '2 ' || :uHr || ' osh_code 4', 'version 2 by HR');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_policy_settings SET leave_law = 'nowhere' RETURNING leave_law$q$), 'error 23514', 'an unknown leave law is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bhr, 'SELECT leave_law FROM leave_policy_settings'), 'karnataka_shops_act', 'Tenant B keeps its own law');

-- 4. The org admin's lock covers the policy (409 setting_locked in the API).
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('leave_policy', 'Agreed with the legal adviser')$q$), 'locked', 'the org admin locks the leave policy');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_policy_settings SET bereavement_days = 4 RETURNING bereavement_days::text$q$), 'error ACB11', 'locked: HR cannot change it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('leave_policy', 'Review finished')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_policy_settings SET bereavement_days = 4 RETURNING bereavement_days::text$q$), '4', 'HR changes it again');

-- 5. Leave type rules.
SELECT pg_temp.assert_fails(format($q$INSERT INTO leave_types (tenant_id, code, name, paid, accrual) VALUES (%L, 'BAD1', 'No rate', true, 'monthly')$q$, :A),
  '23514', 'monthly accrual needs its rate');
SELECT pg_temp.assert_fails(format($q$INSERT INTO leave_types (tenant_id, code, name, paid, annual_days, kind, accrual) VALUES (%L, 'BAD2', 'Maternity', true, 182, 'maternity', 'none')$q$, :A),
  '23514', 'a special leave takes its quantity from the policy, not a yearly allowance');
SELECT pg_temp.assert_fails(format($q$INSERT INTO leave_types (tenant_id, code, name, paid, kind, accrual) VALUES (%L, 'BAD3', 'Paid none', true, 'regular', 'none')$q$, :A),
  '23514', 'a paid regular type needs an allowance');
SELECT pg_temp.assert_fails(format($q$INSERT INTO leave_types (tenant_id, code, name, paid, kind, accrual) VALUES (%L, 'BAD4', 'Paid unpaid', true, 'unpaid', 'none')$q$, :A),
  '23514', 'an unpaid kind is not paid');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$INSERT INTO leave_types (tenant_id, code, name, paid, annual_days, kind, accrual, accrual_per_month, lapse_at_year_end, encash_on_exit)
  VALUES (app.current_tenant_id(), 'EL2', 'Earned leave two', true, 18, 'regular', 'monthly', 1.5, false, true) RETURNING accrual$q$), 'monthly', 'HR may add a monthly, carried-forward type');
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days, kind, accrual, accrual_per_month, lapse_at_year_end, encash_on_exit)
  VALUES (:el, :A, 'EL', 'Earned leave', true, 18, 'regular', 'monthly', 1.5, false, true);
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:sl, :A, 'SL', 'Sick and casual leave', true, 12);
SELECT pg_temp.assert_eq((SELECT accrual || ' ' || lapse_at_year_end::text FROM leave_types WHERE id = :sl), 'yearly_upfront true', 'sick and casual: 12 credited in January, lapsing');
INSERT INTO leave_types (id, tenant_id, code, name, paid, kind, accrual) VALUES (:ml, :A, 'ML', 'Maternity leave', true, 'maternity', 'none');

-- 6. Entitlement: monthly accrual by month from the joining month (Asha joined 2026-01-05).
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2026, '2026-01-05'), 1.5, 'January: 1.5 credited from the joining day');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2026, '2026-01-04'), 0::numeric, 'nothing before the joining day');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2026, '2026-03-15'), 4.5, 'mid-March: three months');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2026, '2026-12-31'), 18.0, 'the whole year: 18');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2025, '2025-12-31'), 0::numeric, 'nothing before joining');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :sl, 2026, '2026-01-05'), 12.0, 'yearly up front: 12 in January');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :ml, 2026, '2026-06-30') IS NULL, true, 'a special leave has no yearly allowance');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format('SELECT app.leave_entitlement(%L, %L, 2026, %L)::text', :asha, :el, '2026-03-15')), '4.5', 'Asha reads her own entitlement');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bemp, format('SELECT coalesce(app.leave_entitlement(%L, %L, 2026, %L)::text, ''none'')', :asha, :el, '2026-03-15')), 'none',
  'another company reads nothing');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.leave_entitlement_of(uuid, uuid, uuid, integer, date)', 'EXECUTE'), false, 'the owner-only reader is not granted');

-- A change of the rate changes the next accrual only: the month after today reads the new rate;
-- the current month keeps the old one (unless today is its first day).
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format('UPDATE leave_types SET accrual_per_month = 2 WHERE id = %L RETURNING accrual_per_month::text', :el)), '2.0', 'HR raises the rate');
SELECT pg_temp.assert_eq(
  app.leave_entitlement_of(:A, :asha, :el, extract(year FROM date_trunc('month', app.company_today(:A)) + interval '1 month')::int, (date_trunc('month', app.company_today(:A)) + interval '1 month')::date)
  - coalesce(app.leave_entitlement_of(:A, :asha, :el, extract(year FROM date_trunc('month', app.company_today(:A)) + interval '1 month')::int, (date_trunc('month', app.company_today(:A)) + interval '1 month')::date - 1), 0),
  2.0, 'next month accrues at the new rate');
SELECT pg_temp.assert_eq(
  app.leave_entitlement_of(:A, :asha, :el, extract(year FROM app.company_today(:A))::int, date_trunc('month', app.company_today(:A))::date)
  - coalesce(app.leave_entitlement_of(:A, :asha, :el, extract(year FROM app.company_today(:A))::int, date_trunc('month', app.company_today(:A))::date - 1), 0),
  CASE WHEN extract(day FROM app.company_today(:A)) = 1 THEN 2.0 ELSE 1.5 END, 'this month keeps the rate it began with');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2026, '2026-03-15'), 4.5, 'past months are never rewritten');

-- 7. Refused days of a carry-forward type are tracked (F2); a lapsing type's are not.
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES
  ('00000000-0000-7000-8000-0000000096f1', :A, :asha, :el, '2026-05-04', '2026-05-06', 3),
  ('00000000-0000-7000-8000-0000000096f2', :A, :asha, :sl, '2026-05-11', '2026-05-11', 1);
UPDATE leave_requests SET status = 'rejected' WHERE id IN ('00000000-0000-7000-8000-0000000096f1', '00000000-0000-7000-8000-0000000096f2');
SELECT pg_temp.assert_eq((SELECT string_agg(leave_type_id::text || ' ' || year || ' ' || days, ',') FROM leave_refusals WHERE tenant_id = :A),
  :el || ' 2026 3.0', 'the refused earned leave is tracked, the sick leave is not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, 'SELECT count(*)::text FROM leave_refusals'), '1', 'Asha sees her refusal');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bhr, 'SELECT count(*)::text FROM leave_refusals'), '0', 'Tenant B does not');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'leave_refusals', 'INSERT'), false, 'only the trigger writes refusals');

-- 8. A year's close: HR records it; lines carry into the next year; append-only; it dates changes.
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, $q$INSERT INTO leave_year_closings (tenant_id, year, leave_law, closed_by) VALUES (app.current_tenant_id(), 2025, 'osh_code', app.current_user_id()) RETURNING 'ok'$q$),
  'error 42501', 'an employee cannot close a year');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH c AS (INSERT INTO leave_year_closings (tenant_id, year, leave_law, closed_by) VALUES (app.current_tenant_id(), 2026, 'osh_code', app.current_user_id()) RETURNING id)
  INSERT INTO leave_year_closing_lines (tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed)
  SELECT app.current_tenant_id(), c.id, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-0000000096c1', 48, 30, 3, 0, 15 FROM c RETURNING 'ok'$q$),
  'ok', 'HR closes 2026 under the OSH Code: 30 carried, 3 refused days beyond the cap, 15 encashed');
SELECT pg_temp.assert_fails(format($q$INSERT INTO leave_year_closing_lines (tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed)
  SELECT %L, id, %L, %L, 10, 5, 0, 0, 0 FROM leave_year_closings WHERE year = 2026$q$, :A, :asha, :sl), '23514', 'a line accounts for the whole balance');
SELECT pg_temp.assert_fails(format($q$INSERT INTO leave_year_closing_lines (tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed)
  SELECT %L, id, %L, %L, -2, 0, 0, 0, 0 FROM leave_year_closings WHERE year = 2026$q$, :A, :asha, :sl), '23514', 'a balance below zero is never closed (Codex)');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2027, '2027-01-15'), CASE WHEN app.company_today(:A) <= '2027-01-01' THEN 35.0 ELSE 34.5 END,
  '2027: 33 carried in plus January''s accrual (the new rate when it was in force by then)');
SELECT pg_temp.assert_eq(app.leave_entitlement_of(:A, :asha, :el, 2027, '2026-12-31'), 33.0, 'before 2027 starts: only what was carried');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, 'SELECT app.policy_closed_through(''leave_policy'')::text'), '2026-12-31', 'a closed leave year closes the leave policy period');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_policy_settings SET paternity_days = 6 RETURNING paternity_days::text$q$), '6', 'a later change');
SELECT pg_temp.assert_eq((SELECT effective_from::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'leave_policy' ORDER BY version DESC LIMIT 1),
  greatest(app.company_today(:A), '2027-01-01')::text, 'it takes effect after the closed year');
SELECT pg_temp.assert_fails($$UPDATE leave_year_closings SET leave_law = 'karnataka_shops_act'$$, 'P0001', 'a close is never changed');
SELECT pg_temp.assert_fails($$DELETE FROM leave_year_closing_lines$$, 'P0001', 'nor its lines');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bhr, 'SELECT count(*)::text FROM leave_year_closings'), '0', 'Tenant B sees none of A''s closes');

-- 9. Work from home (item 21): the employee files a request; approved, it is a present day.
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason)
  VALUES (app.current_tenant_id(), %L, '2026-06-02', '2026-06-03', 2, 'Plumber visit') RETURNING status$q$, :asha)), 'pending', 'Asha requests two WFH days');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason)
  VALUES (app.current_tenant_id(), %L, '2026-06-04', '2026-06-04', 1, 'For her') RETURNING status$q$, :asha)), 'error 42501', 'nobody files for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$SELECT count(*)::text FROM app.attendance_wfh_days(%L, '2026-06-01', '2026-06-30')$q$, :asha)), '0', 'pending is not a WFH day');
UPDATE work_from_home_requests SET status = 'approved' WHERE employee_id = :asha;
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$SELECT start_date || ' ' || end_date FROM app.attendance_wfh_days(%L, '2026-06-01', '2026-06-30')$q$, :asha)),
  '2026-06-02 2026-06-03', 'approved: the days read as WFH');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bhr, format($q$SELECT count(*)::text FROM app.attendance_wfh_days(%L, '2026-06-01', '2026-06-30')$q$, :asha)), '0', 'not to another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, $q$UPDATE work_from_home_requests SET status = 'pending' RETURNING status$q$), 'error 23514', 'a decided request never returns to pending');
