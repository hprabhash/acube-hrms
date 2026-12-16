-- Migration 00068 (IMP-146, ATT-004; BR-ATT-001 provisional defaults): shifts, their assignment,
-- the state rules, the company's attendance settings, and women's night-shift consent and
-- safeguards. Shifts, settings and a branch's shift are changed by all-branch attendance.manage
-- holders; assignments and consent by holders covering the employee; nothing is deleted. A shift
-- crossing a woman's state night window needs the safeguards and her consent (ACB10). Another
-- company sees nothing. Red first: before 00068 none of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uAtt '''00000000-0000-7000-8000-000000009201'''
\set uLtd '''00000000-0000-7000-8000-000000009202'''
\set nila '''00000000-0000-7000-8000-000000009240'''
\set ravi '''00000000-0000-7000-8000-000000009241'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAtt, :A, 'att-hr@tenant-a.example', 'Attendance HR', 'active'),
  (:uLtd, :A, 'att-ltd@tenant-a.example', 'Branch attendance', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000009210', :A, 'att_mgr', 'Attendance', false, false),
  ('00000000-0000-7000-8000-000000009211', :B, 'att_mgr', 'Attendance', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000009210', 'attendance.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000009210', 'attendance.view', 'use'),
  (:B, '00000000-0000-7000-8000-000000009211', 'attendance.manage', 'use'),
  (:B, '00000000-0000-7000-8000-000000009211', 'attendance.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000009212', :A, :uAtt, '00000000-0000-7000-8000-000000009210', true, :uAtt),
  ('00000000-0000-7000-8000-000000009213', :A, :uLtd, '00000000-0000-7000-8000-000000009210', false, :uAtt),
  ('00000000-0000-7000-8000-000000009214', :B, '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000009211', true, '00000000-0000-7000-8000-0000000000b1');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000009213', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAtt, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLtd, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- Nila (female) and Ravi (male) work at branch a2.
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, gender) VALUES
  (:nila, :A, 'ATS-009240', 'Nila', 'N', 'nila.n@tenant-a.example', current_date - 400, 'active', 'female'),
  (:ravi, :A, 'ATS-009241', 'Ravi', 'R', 'ravi.r@tenant-a.example', current_date - 400, 'active', 'male');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, e, current_date - 400, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'
  FROM unnest(ARRAY[:nila, :ravi]::uuid[]) e;

CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.do_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;

-- The state rules, with sources; every company has the General shift and its settings.
SELECT pg_temp.assert_eq((SELECT string_agg(state_code || ':' || daily_cap_minutes || ':' || to_char(night_start, 'HH24:MI') || '-' || to_char(night_end, 'HH24:MI'), ',' ORDER BY state_code)
  FROM app.attendance_state_rules), '*:480:19:00-07:00,IN-KA:540:19:00-06:00,IN-MH:600:21:30-07:00,IN-TG:600:20:30-06:00,IN-TN:480:20:00-06:00',
  'the provisional state rules (BR-ATT-001)');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.attendance_state_rules WHERE source NOT LIKE 'Provisional default (BR-ATT-001)%'), '0', 'each rule names its source');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM tenants t WHERE NOT EXISTS (SELECT 1 FROM shifts s WHERE s.tenant_id = t.id AND s.name = 'General'
  AND s.start_time = '09:00' AND s.end_time = '18:00' AND s.break_minutes = 60 AND s.weekdays = '{1,2,3,4,5}' AND s.source = 'Provisional default (BR-ATT-001)')), '0',
  'every company has the General shift');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM tenants t WHERE NOT EXISTS (SELECT 1 FROM attendance_settings a WHERE a.tenant_id = t.id AND a.grace_minutes = 15)), '0',
  'every company has its settings, 15 minutes of grace');
UPDATE branches SET state = ' Karnataka ' WHERE id = '00000000-0000-7000-8000-0000000000a2';
SELECT pg_temp.assert_eq((SELECT state_code FROM branches WHERE id = '00000000-0000-7000-8000-0000000000a2'), 'IN-KA', 'a branch''s state code follows its state');

-- Shifts: all-branch attendance managers only; names unique ignoring case; never deleted.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), $q$INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays) VALUES (app.current_tenant_id(), 'Early', 'fixed', '06:00', '14:00', 30, '{1,2,3,4,5}') RETURNING name$q$),
  'error 42501', 'a branch-limited manager adds no shift');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays) VALUES (app.current_tenant_id(), 'Early', 'fixed', '06:00', '14:00', 30, '{1,2,3,4,5}') RETURNING name$q$),
  'error 42501', 'nor does a user without the permission');
SELECT pg_temp.do_as(repeat('3', 64), $q$INSERT INTO shifts (id, tenant_id, name, kind, start_time, end_time, break_minutes, weekdays) VALUES ('00000000-0000-7000-8000-000000009220', app.current_tenant_id(), 'US support', 'fixed', '18:30', '03:30', 60, '{1,2,3,4,5}') RETURNING name$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), $q$INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays) VALUES (app.current_tenant_id(), 'us SUPPORT', 'fixed', '18:00', '02:00', 60, '{1}') RETURNING name$q$),
  'error 23505', 'shift names are unique ignoring case');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), $q$INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, weekdays) VALUES (app.current_tenant_id(), 'Flexi', 'flexi', '08:00', '20:00', '{1,2,3,4,5}') RETURNING name$q$),
  'error 23514', 'a flexi shift needs its core hours and net hours');
SELECT pg_temp.do_as(repeat('3', 64), $q$INSERT INTO shifts (id, tenant_id, name, kind, start_time, end_time, weekdays, core_start, core_end, net_minutes) VALUES ('00000000-0000-7000-8000-000000009221', app.current_tenant_id(), 'Flexi core', 'flexi', '08:00', '20:00', '{1,2,3,4,5}', '11:00', '16:00', 480) RETURNING name$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), $q$DELETE FROM shifts RETURNING name$q$), 'error 42501', 'no delete');

-- The night window: a shift overlaps it, either crossing midnight.
SELECT pg_temp.assert_eq((SELECT string_agg(app.shift_crosses_window(a::time, b::time, c::time, d::time)::text, ',' ORDER BY n)
  FROM (VALUES (1, '18:30', '03:30', '19:00', '07:00'), (2, '09:00', '18:00', '19:00', '07:00'), (3, '09:00', '19:30', '20:00', '06:00'),
               (4, '09:00', '20:30', '20:00', '06:00'), (5, '05:00', '09:00', '21:30', '07:00'), (6, '07:00', '19:00', '19:00', '07:00')) v (n, a, b, c, d)),
  'true,false,false,true,true,false', 'overlap with a night window, on a 48-hour clock');

-- Women at night: refused until the safeguards and her consent are both in place.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES (app.current_tenant_id(), %L, '00000000-0000-7000-8000-000000009220', current_date) RETURNING id::text$q$, :nila)),
  'error ACB10', 'a woman''s night shift needs the safeguards and her consent');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES (app.current_tenant_id(), %L, '00000000-0000-7000-8000-000000009220', current_date) RETURNING created_by_user_id::text$q$, :ravi)),
  '00000000-0000-7000-8000-000000009201', 'the rule is for women; the assigner is stamped');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), $q$UPDATE attendance_settings SET grace_minutes = 10 RETURNING grace_minutes::text$q$), NULL,
  'a branch-limited manager changes no setting');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), $q$UPDATE attendance_settings SET safeguards_confirmed_at = now(), safeguards_confirmed_by = '00000000-0000-7000-8000-000000009202' RETURNING 1::text$q$),
  'error 42501', 'the confirmer is the bound user');
SELECT pg_temp.do_as(repeat('3', 64), $q$UPDATE attendance_settings SET safeguards = ARRAY['transport', 'gps', 'verified_drivers', 'guards', 'cctv', 'lighting', 'emergency_numbers', 'icc'],
  safeguards_confirmed_at = now(), safeguards_confirmed_by = app.current_user_id() RETURNING 1::text$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES (app.current_tenant_id(), %L, '00000000-0000-7000-8000-000000009220', current_date) RETURNING id::text$q$, :nila)),
  'error ACB10', 'safeguards alone are not enough');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO night_consents (tenant_id, employee_id, given_on) VALUES (app.current_tenant_id(), %L, current_date) RETURNING id::text$q$, :nila)),
  'error 42501', 'consent is recorded by an attendance manager covering her');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('4', 64), format($q$INSERT INTO night_consents (id, tenant_id, employee_id, given_on) VALUES ('00000000-0000-7000-8000-000000009230', app.current_tenant_id(), %L, current_date - 1) RETURNING recorded_by_user_id::text$q$, :nila)),
  '00000000-0000-7000-8000-000000009202', 'a manager covering her branch records her consent, stamped');
SELECT pg_temp.do_as(repeat('3', 64), format($q$INSERT INTO employee_shift_assignments (id, tenant_id, employee_id, shift_id, effective_from) VALUES ('00000000-0000-7000-8000-000000009231', app.current_tenant_id(), %L, '00000000-0000-7000-8000-000000009220', current_date) RETURNING id::text$q$, :nila));
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES (app.current_tenant_id(), %L, '00000000-0000-7000-8000-000000009221', current_date + 5) RETURNING id::text$q$, :nila)),
  'error 23P01', 'assignments never overlap');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), $q$UPDATE employee_shift_assignments SET shift_id = '00000000-0000-7000-8000-000000009221' WHERE id = '00000000-0000-7000-8000-000000009231' RETURNING id::text$q$),
  'error 42501', 'only the end of an assignment changes');
-- Revoking consent: no new night assignment; a revoked consent stays revoked.
SELECT pg_temp.do_as(repeat('3', 64), $q$UPDATE night_consents SET revoked_on = current_date + 10 WHERE id = '00000000-0000-7000-8000-000000009230' RETURNING revoked_by_user_id::text$q$);
SELECT pg_temp.assert_eq((SELECT revoked_by_user_id::text FROM night_consents WHERE id = '00000000-0000-7000-8000-000000009230'), '00000000-0000-7000-8000-000000009201', 'the revoker is stamped');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), $q$UPDATE night_consents SET revoked_on = NULL WHERE id = '00000000-0000-7000-8000-000000009230' RETURNING 1::text$q$),
  'error 42501', 'a revoked consent stays revoked');
SELECT pg_temp.do_as(repeat('3', 64), $q$UPDATE employee_shift_assignments SET effective_to = current_date + 10 WHERE id = '00000000-0000-7000-8000-000000009231' RETURNING id::text$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES (app.current_tenant_id(), %L, '00000000-0000-7000-8000-000000009220', current_date + 20) RETURNING id::text$q$, :nila)),
  'error ACB10', 'no consent in force, no new night shift');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), $q$DELETE FROM employee_shift_assignments RETURNING id::text$q$), 'error 42501', 'assignments are never deleted');

-- A branch's shift, and each day's resolution: the assignment, else the branch default.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), $q$SELECT name FROM app.app_set_branch_shift('00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-000000009221')$q$),
  'error ACB04', 'a branch-limited manager sets no branch shift');
SELECT pg_temp.do_as(repeat('3', 64), $q$SELECT name FROM app.app_set_branch_shift('00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-000000009221')$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$SELECT string_agg(coalesce(name, '-') || ':' || from_assignment, ',' ORDER BY work_date) FROM app.employee_shift_days(%L, current_date + 9, current_date + 10)$q$, :nila)),
  'US support:true,Flexi core:false', 'the assignment, then the branch''s shift');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT count(*)::text FROM app.employee_shift_days(%L, current_date, current_date)$q$, :nila)), '0',
  'nobody else reads her shift');
SELECT pg_temp.do_as(repeat('3', 64), $q$UPDATE shifts SET active = false WHERE id = '00000000-0000-7000-8000-000000009220' RETURNING name$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES (app.current_tenant_id(), %L, '00000000-0000-7000-8000-000000009220', current_date + 30) RETURNING id::text$q$, :ravi)),
  'error 23514', 'an inactive shift is not assigned anew');

-- Tenant isolation.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT string_agg(name, ',') FROM shifts$q$), 'General', 'tenant B sees only its own shift');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT (SELECT count(*) FROM employee_shift_assignments) + (SELECT count(*) FROM night_consents)$q$), '0',
  'nor tenant A''s assignments or consents');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$UPDATE shifts SET name = 'Taken' WHERE id = '00000000-0000-7000-8000-000000009221' RETURNING name$q$), NULL,
  'tenant B changes none of tenant A''s shifts');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT name FROM app.app_set_branch_shift('00000000-0000-7000-8000-0000000000a2', NULL)$q$), NULL,
  'nor tenant A''s branches');

-- A night shift's punches after midnight stay on its start date; check-out alternates across midnight.
-- Ravi works "US support" (18:30-03:30, cutoff 11:00) from today; the company is in India.
UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = :A;
UPDATE shifts SET active = true WHERE id = '00000000-0000-7000-8000-000000009220';
INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES (:A, :ravi, '00000000-0000-7000-8000-000000009220', current_date);
SELECT pg_temp.assert_eq((SELECT string_agg(app.attendance_day_of(:A, :ravi, (d::date + x::time) AT TIME ZONE 'Asia/Kolkata')::text, ',' ORDER BY n)
  FROM (VALUES (1, current_date + 1, '03:30'), (2, current_date + 1, '10:59'), (3, current_date + 1, '11:00'), (4, current_date, '18:30')) v (n, d, x)),
  (current_date)::text || ',' || (current_date)::text || ',' || (current_date + 1)::text || ',' || (current_date)::text,
  'before the cutoff, the day the shift began');
SELECT pg_temp.assert_eq((SELECT app.attendance_day_of(:A, :nila, (current_date + 31 + time '03:30') AT TIME ZONE 'Asia/Kolkata')), current_date + 31,
  'without a night shift the day before, the calendar day');
INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
  (:A, :ravi, 'in', (current_date + time '18:30') AT TIME ZONE 'Asia/Kolkata'),
  (:A, :ravi, 'out', (current_date + 1 + time '03:30') AT TIME ZONE 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT string_agg(direction || ':' || work_date, ',' ORDER BY punched_at) FROM attendance_punches WHERE employee_id = :ravi),
  'in:' || current_date || ',out:' || current_date, 'the check-out after midnight closes the night''s check-in');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT app.attendance_day(%L, now())::text$q$, :ravi)), NULL,
  'nobody else learns another''s attendance day');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), format($q$SELECT app.attendance_day(%L, now())::text$q$, :ravi)), NULL,
  'nor another company');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$SELECT app.attendance_day(%L, (current_date + 1 + time '03:30') AT TIME ZONE 'Asia/Kolkata')::text$q$, :ravi)),
  (current_date)::text, 'an attendance manager covering him reads it');
-- Unbound, the application learns nothing (Codex IMP-146 High), and cannot name the company.
SET ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT app.attendance_day(:ravi, now())), NULL::date, 'unbound: nothing');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT has_function_privilege('acube_app', 'app.attendance_day_of(uuid, uuid, timestamptz)', 'EXECUTE')), false, 'the company-taking form is owner only');