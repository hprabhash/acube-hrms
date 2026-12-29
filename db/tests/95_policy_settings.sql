-- Migration 00071 (IMP-152; owner directives of 2026-12-16): the policy settings framework.
-- app.policy_setting_areas: the catalogue of setting areas over the existing stores.
-- policy_setting_versions: each store row's values as versions, with source, who and when, and
-- the date a change takes effect (after the last closed payroll month for payroll-month areas).
-- policy_setting_locks: an org admin's lock with a reason; the lock guard refuses a bound
-- user's write to every table the area covers (SQLSTATE ACB11). Red first: before 00071 none of
-- these exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uAdm '''00000000-0000-7000-8000-0000000095a1'''
\set uAtt '''00000000-0000-7000-8000-0000000095a2'''
\set uBr '''00000000-0000-7000-8000-0000000095a3'''
\set uPay '''00000000-0000-7000-8000-0000000095a4'''
\set uBA '''00000000-0000-7000-8000-0000000095b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAdm, :A, 'pol-admin@tenant-a.example', 'Pia Admin', 'active'),
  (:uAtt, :A, 'pol-att@tenant-a.example', 'Pranav Attendance', 'active'),
  (:uBr, :A, 'pol-branch@tenant-a.example', 'Prisha Branch', 'active'),
  (:uPay, :A, 'pol-pay@tenant-a.example', 'Parth Payroll', 'active'),
  (:uBA, :B, 'pol-admin@tenant-b.example', 'Bea Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000095d1', :A, 'pol_admin_test', 'Policy admin test', false, false),
  ('00000000-0000-7000-8000-0000000095d2', :A, 'pol_att_test', 'Policy attendance test', false, false),
  ('00000000-0000-7000-8000-0000000095d3', :B, 'pol_admin_test', 'Policy admin test', false, false),
  ('00000000-0000-7000-8000-0000000095d4', :A, 'pol_pay_test', 'Policy payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000095d1', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000095d1', 'attendance.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000095d2', 'attendance.manage', 'use'),
  (:B, '00000000-0000-7000-8000-0000000095d3', 'organization.settings.manage', 'use'),
  (:B, '00000000-0000-7000-8000-0000000095d3', 'attendance.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000095d4', 'payroll.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000095e1', :A, :uAdm, '00000000-0000-7000-8000-0000000095d1', true, :uAdm),
  ('00000000-0000-7000-8000-0000000095e2', :A, :uAtt, '00000000-0000-7000-8000-0000000095d2', true, :uAdm),
  ('00000000-0000-7000-8000-0000000095e3', :A, :uBr, '00000000-0000-7000-8000-0000000095d1', false, :uAdm),
  ('00000000-0000-7000-8000-0000000095e4', :B, :uBA, '00000000-0000-7000-8000-0000000095d3', true, :uBA),
  ('00000000-0000-7000-8000-0000000095e5', :A, :uPay, '00000000-0000-7000-8000-0000000095d4', true, :uAdm);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-0000000095e3', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAdm, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAtt, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, :uBA, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set adm '''1111111111111111111111111111111111111111111111111111111111111111'''
\set att '''2222222222222222222222222222222222222222222222222222222222222222'''
\set branch '''3333333333333333333333333333333333333333333333333333333333333333'''
\set badm '''4444444444444444444444444444444444444444444444444444444444444444'''
\set pay '''5555555555555555555555555555555555555555555555555555555555555555'''

-- 1. The catalogue: one area per existing store, read-only to acube_app.
SELECT pg_temp.assert_eq((SELECT string_agg(key, ',' ORDER BY sort_order) FROM app.policy_setting_areas),
  -- 00072 (IMP-154) adds leave_policy, the tenth. 00089 (IMP-185) adds retention.
  -- 00212 (Z-41c2) adds employee_records (missed in its own checks; found by cp22).
  -- 00235 (Z-92f, D-48) adds legal (the Privacy and Acceptable use texts).
  -- 00244 (D-52, IMP-393) adds ip_allowlist (the IP allow-list for sign-in); 00284 (UX-D-027, D-79) payslip_template.
  'organization,notifications,attendance,leave,payroll,exits,onboarding,helpdesk,projects,leave_policy,approvals,timesheets,loans,claims,assets,aadhaar,email,legal_details,policies,statutory_outputs,appraisals,retention,employee_records,legal,ip_allowlist,payslip_template', 'nine areas over the existing stores, the leave policy, approvals (00074), timesheets (00075), loans (00077), claims (00079), assets (00080), the Aadhaar notice (00081), email sending (00082), appraisals (00088) and data retention (00089)');
-- 00183 (Z-33a, D-22): the attendance lock also covers branch_geofences (caught by checkpoint cp13).
SELECT pg_temp.assert_eq((SELECT owner_permission || ' ' || period_kind || ' ' || statutory::text || ' ' || array_to_string(lock_tables, ',')
  FROM app.policy_setting_areas WHERE key = 'attendance'), 'attendance.manage payroll_month false attendance_settings,shifts,branch_geofences', 'attendance: owner, period, the tables a lock covers');
SELECT pg_temp.assert_eq((SELECT statutory FROM app.policy_setting_areas WHERE key = 'payroll'), true, 'payroll holds statutory values');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'app.policy_setting_areas', 'SELECT')
  AND NOT has_table_privilege('acube_app', 'app.policy_setting_areas', 'INSERT')
  AND NOT has_table_privilege('acube_app', 'app.policy_setting_areas', 'UPDATE'), true, 'acube_app reads the catalogue only');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'policy_setting_versions', 'SELECT')
  AND NOT has_table_privilege('acube_app', 'policy_setting_versions', 'INSERT')
  AND NOT has_table_privilege('acube_app', 'policy_setting_versions', 'UPDATE')
  AND NOT has_table_privilege('acube_app', 'policy_setting_versions', 'DELETE'), true, 'acube_app cannot write versions');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'policy_setting_locks', 'SELECT')
  AND NOT has_table_privilege('acube_app', 'policy_setting_locks', 'INSERT')
  AND NOT has_table_privilege('acube_app', 'policy_setting_locks', 'UPDATE')
  AND NOT has_table_privilege('acube_app', 'policy_setting_locks', 'DELETE'), true, 'acube_app cannot write locks');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.lock_policy_setting(text, text)', 'EXECUTE')
  AND has_function_privilege('acube_app', 'app.unlock_policy_setting(text, text)', 'EXECUTE')
  AND NOT has_function_privilege('acube_auth', 'app.lock_policy_setting(text, text)', 'EXECUTE'), true, 'acube_app locks and unlocks; acube_auth cannot');

-- 2. Baselines: the stores' existing rows are version 1, from the start, with the default source.
SELECT pg_temp.assert_eq((SELECT version || ' ' || coalesce(effective_from::text, 'start') || ' ' || (changed_by IS NULL)::text || ' ' || (value->>'grace_minutes')
  || ' ' || (source = (SELECT default_source FROM app.policy_setting_areas WHERE key = 'attendance'))::text
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance'), '1 start true 15 true',
  'attendance: version 1 from the start, no changer, the default source');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'organization'), 1::bigint, 'organization: version 1');
SELECT pg_temp.assert_eq((SELECT value ? 'tenant_id' OR value ? 'updated_at' FROM policy_setting_versions WHERE tenant_id = :A AND area = 'organization'), false,
  'a version holds the values only, not the tenant or the timestamp');

-- 3. A change records one version, dated today with no closed payroll month; no change, no version.
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'UPDATE attendance_settings SET grace_minutes = 20 RETURNING grace_minutes::text'), '20', 'the attendance manager changes the grace');
SELECT pg_temp.assert_eq((SELECT version || ' ' || effective_from::text || ' ' || changed_by::text || ' ' || (value->>'grace_minutes') || ' ' || source
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance' ORDER BY version DESC LIMIT 1),
  '2 ' || app.company_today(:A)::text || ' ' || :uAtt || ' 20 Company setting', 'version 2: today, the changer, the value, the source');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'UPDATE attendance_settings SET grace_minutes = 20 RETURNING grace_minutes::text'), '20', 'the same value again');
SELECT pg_temp.assert_eq((SELECT max(version) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance'), 2, 'no new version without a change');
-- Codex (IMP-152): the tables an area covers are versioned with it, so the history shows a change
-- to a shift, a leave type or a salary component; the baseline already holds them.
SELECT pg_temp.assert_eq((SELECT jsonb_typeof(value->'shifts') || ' ' || jsonb_array_length(value->'shifts')::text
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance' AND version = 1), 'array 1', 'the baseline holds the company''s shifts');
SELECT pg_temp.assert_eq((SELECT value->'shifts'->0 ? 'tenant_id' FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance' AND version = 1), false,
  'a shift in a version holds its values only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, $q$UPDATE shifts SET name = 'General (day)' RETURNING name$q$), 'General (day)', 'the attendance manager renames the shift');
SELECT pg_temp.assert_eq((SELECT version || ' ' || changed_by::text || ' ' || (value->'shifts'->0->>'name') || ' ' || (value->>'grace_minutes')
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance' ORDER BY version DESC LIMIT 1),
  '3 ' || :uAtt || ' General (day) 20', 'version 3: the shift change, with the settings as they are');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$INSERT INTO salary_components (tenant_id, code, name, kind, wage_class) VALUES (app.current_tenant_id(), 'VERX', 'Versioned', 'earning', 'wages') RETURNING 'ok'$q$),
  'ok', 'the payroll manager adds a component');
SELECT pg_temp.assert_eq((SELECT changed_by::text || ' ' || (value->'salary_components' @> '[{"code": "VERX"}]')::text
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'payroll' ORDER BY version DESC LIMIT 1), :uPay || ' true', 'the payroll history shows the new component');

-- 4. Closed payroll month: a change takes effect the day after the last approved regular run.
INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  (:A, (date_trunc('month', app.company_today(:A)) + interval '1 month')::date, (date_trunc('month', app.company_today(:A)) + interval '2 months' - interval '1 day')::date,
   'approved', now(), :uPay, now(), :uAdm);
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'SELECT app.policy_closed_through(''attendance'')::text'),
  (date_trunc('month', app.company_today(:A)) + interval '2 months' - interval '1 day')::date::text, 'closed through the approved month''s last day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'SELECT coalesce(app.policy_closed_through(''helpdesk'')::text, ''none'')'), 'none', 'an area without periods is never closed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'UPDATE attendance_settings SET grace_minutes = 25 RETURNING grace_minutes::text'), '25', 'a change after the approval');
SELECT pg_temp.assert_eq((SELECT effective_from::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance' ORDER BY version DESC LIMIT 1),
  (date_trunc('month', app.company_today(:A)) + interval '2 months')::date::text, 'it takes effect after the closed month, never rewriting it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, format('SELECT app.policy_setting_version_on(''attendance'', %L)->>''grace_minutes''', app.company_today(:A))), '20',
  'today the version of today is in force');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, format('SELECT app.policy_setting_version_on(''attendance'', %L)->>''grace_minutes''', app.company_today(:A) - 400)), '15',
  'a day long ago reads the baseline');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, format('SELECT app.policy_setting_version_on(''attendance'', %L)->>''grace_minutes''',
  (date_trunc('month', app.company_today(:A)) + interval '2 months')::date)), '25', 'from the day after the closed month, the new value');
SELECT pg_temp.assert_eq(pg_temp.as_app(:badm, format('SELECT coalesce(app.policy_setting_version_on(''attendance'', %L)->>''grace_minutes'', ''none'')', app.company_today(:A))), '15',
  'Tenant B reads its own baseline, not A''s change');
-- An off-cycle run closes nothing.
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :B AND area = 'attendance'), 1::bigint, 'Tenant B has its own single version');

-- 5. Locks: org admins only, with a reason; audited.
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, $q$SELECT app.lock_policy_setting('attendance', 'Fixed for the audit')$q$), 'error 42501', 'the owning role cannot lock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, $q$SELECT app.lock_policy_setting('attendance', 'Fixed for the audit')$q$), 'error 42501', 'a branch-limited settings manager cannot lock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('nothing', 'Fixed for the audit')$q$), 'error 22023', 'an unknown area is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('attendance', '  ')$q$), 'error 22023', 'a blank reason is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format($q$SELECT app.lock_policy_setting('attendance', %L)$q$, repeat('x', 501))), 'error 22023', 'a reason over 500 characters is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('attendance', 'Fixed for the audit')$q$), 'locked', 'the org admin locks attendance');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('attendance', 'Again')$q$), 'already_locked', 'a second lock is not taken');
SELECT pg_temp.assert_eq((SELECT reason || ' ' || locked_by::text || ' ' || (unlocked_at IS NULL)::text FROM policy_setting_locks WHERE tenant_id = :A AND area = 'attendance'),
  'Fixed for the audit ' || :uAdm || ' true', 'the lock holds the reason and who');
SELECT pg_temp.assert_eq((SELECT actor_user_id::text || ' ' || details::text FROM audit_events WHERE action = 'policy_setting.locked'),
  :uAdm || ' {"area": "attendance", "reason": "Fixed for the audit"}', 'audited with the area and reason');

-- 6. The guard: a bound user's write to every covered table is refused while locked.
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'UPDATE attendance_settings SET grace_minutes = 10 RETURNING grace_minutes::text'), 'error ACB11', 'the store is read-only while locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'UPDATE shifts SET name = name || '' x'' RETURNING name'), 'error ACB11', 'the shifts are read-only too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, 'UPDATE attendance_settings SET grace_minutes = 10 RETURNING grace_minutes::text'), 'error ACB11', 'the org admin also unlocks first');
SELECT pg_temp.assert_eq(pg_temp.as_app(:badm, 'UPDATE attendance_settings SET grace_minutes = 10 RETURNING grace_minutes::text'), '10', 'another company is not locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE organization_settings SET lockout_threshold = 4 RETURNING 'ok'$q$), 'ok', 'another area is not locked');
UPDATE attendance_settings SET grace_minutes = 30 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq((SELECT grace_minutes FROM attendance_settings WHERE tenant_id = :A), 30, 'owner-level work (a migration) is not refused');
UPDATE attendance_settings SET grace_minutes = 25 WHERE tenant_id = :A;

-- Locks on the other areas' tables.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('payroll', 'Year end')$q$), 'locked', 'payroll locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$INSERT INTO payroll_settings (tenant_id) VALUES (app.current_tenant_id()) ON CONFLICT (tenant_id) DO UPDATE SET pay_day = 28 RETURNING 'ok'$q$),
  'error ACB11', 'the payroll store refuses inserts and upserts while locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$INSERT INTO salary_components (tenant_id, code, name, kind, wage_class) VALUES (app.current_tenant_id(), 'LOCKX', 'Locked', 'earning', 'wages') RETURNING 'ok'$q$),
  'error ACB11', 'salary components are covered by the payroll lock');

-- 7. Unlock: org admins only, with a reason; audited; writes work again.
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, $q$SELECT app.unlock_policy_setting('attendance', 'Done')$q$), 'error 42501', 'the owning role cannot unlock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('helpdesk', 'Done')$q$), 'not_locked', 'nothing to unlock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('attendance', 'x')$q$), 'error 22023', 'a reason under 3 characters is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('attendance', 'Audit finished')$q$), 'unlocked', 'the org admin unlocks');
SELECT pg_temp.assert_eq((SELECT unlocked_by::text || ' ' || unlock_reason FROM policy_setting_locks WHERE tenant_id = :A AND area = 'attendance'),
  :uAdm || ' Audit finished', 'the lock keeps who unlocked and why');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'policy_setting.unlocked'),
  '{"area": "attendance", "reason": "Audit finished"}', 'the unlock is audited');
SELECT pg_temp.assert_eq(pg_temp.as_app(:att, 'UPDATE attendance_settings SET grace_minutes = 12 RETURNING grace_minutes::text'), '12', 'writes work again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('attendance', 'Second time')$q$), 'locked', 'an area can be locked again');

-- 8. Tenant isolation of versions and locks.
SELECT pg_temp.assert_eq(pg_temp.as_app(:badm, 'SELECT count(*)::text FROM policy_setting_locks'), '0', 'Tenant B sees none of A''s locks');
SELECT pg_temp.assert_eq(pg_temp.as_app(:badm, 'SELECT count(*)::text FROM policy_setting_versions WHERE tenant_id = ''00000000-0000-7000-8000-00000000000a'''), '0', 'nor A''s versions');
SELECT pg_temp.assert_fails($$SELECT app.lock_policy_setting('attendance', 'No session')$$, '42501', 'no bound session');
SELECT pg_temp.assert_fails($$UPDATE policy_setting_versions SET source = 'x'$$, 'P0001', 'versions are never changed, even by the owner');
