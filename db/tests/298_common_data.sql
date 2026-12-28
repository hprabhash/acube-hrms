-- Migration 00290 (D-85, D-86; IMP-414): a company the platform admin creates starts with common
-- data it can edit, and may be marked Demo.
-- * Common data (D-85): departments, designations, grades, the editable lists' suggested values,
--   the owner's claim types of 2026-12-16, and draft holiday calendars for this year and the next
--   with the three national holidays. Leave types and salary components by name only: inactive,
--   paid leave at 0 days, for HR to set the rules and turn on. Everything is the company's own rows,
--   so it edits them as any other.
-- * Demo (D-86): tenants.demo, set only when the company is created; it never changes afterwards.
-- * A company made outside the platform path (the fixtures, a migration) gets no common data.
-- Red first: before 00290 none of this exists. Fictional data only.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000298b01', 'ops@acube.example', 'Ops', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000298b01', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Common Co', NULL, 'common-co', 'CMN', 'Asia/Kolkata', 'a@common.example', 'A Admin') AS t1 \gset
SELECT app.platform_create_tenant(repeat('9a', 32), 'Demo Co', NULL, 'demo-co', 'DMO', 'Asia/Kolkata', 'a@demo.example', 'D Admin', true) AS t2 \gset
RESET ROLE;

-- Demo.
SELECT pg_temp.assert_eq((SELECT string_agg(slug || '=' || demo, ',' ORDER BY slug) FROM tenants WHERE id IN (:'t1', :'t2')), 'common-co=false,demo-co=true',
  'demo is set when the company is created, false unless asked');
SELECT pg_temp.assert_eq((SELECT bool_or(demo)::text FROM tenants WHERE slug IN ('tenant-a', 'tenant-b')), 'false', 'existing companies are not demo');
SELECT pg_temp.assert_fails(format($q$UPDATE tenants SET demo = false WHERE id = %L$q$, :'t2'), 'ACB04', 'demo never changes afterwards');
SELECT pg_temp.assert_eq((SELECT (details->>'demo')::text FROM platform_audit_events WHERE action = 'platform.tenant_created' AND target_tenant_id = :'t2'), 'true',
  'the platform log says the company is demo');

-- Common data, the same for both.
SELECT pg_temp.assert_eq((SELECT string_agg(name, ', ' ORDER BY name) FROM departments WHERE tenant_id = :'t1' AND status = 'active'),
  'Administration, Engineering, Finance, Human Resources, Information Technology, Marketing, Operations, Sales', 'departments');
SELECT pg_temp.assert_eq((SELECT string_agg(code || ' ' || name, ', ' ORDER BY level) FROM grades WHERE tenant_id = :'t1' AND status = 'active'),
  'G1 Associate, G2 Senior associate, G3 Lead, G4 Manager, G5 Senior manager, G6 Director', 'grades, lowest first');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM designations WHERE tenant_id = :'t1' AND status = 'active'), '12', 'designations');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM designations d JOIN grades g ON g.tenant_id = d.tenant_id AND g.id = d.grade_id WHERE d.tenant_id = :'t1'), '12',
  'each designation has a grade of the same company');
SELECT pg_temp.assert_eq((SELECT string_agg(l.list_key || '=' || (SELECT count(*) FROM master_values v WHERE v.tenant_id = :'t1' AND v.list_key = l.list_key), ',' ORDER BY l.list_key)
  FROM app.master_lists l WHERE l.editable AND l.suggested IS NOT NULL),
  (SELECT string_agg(l.list_key || '=' || array_length(l.suggested, 1), ',' ORDER BY l.list_key) FROM app.master_lists l WHERE l.editable AND l.suggested IS NOT NULL),
  'every editable list holds its suggested values');
SELECT pg_temp.assert_eq((SELECT string_agg(label, ',' ORDER BY sort_order) FROM master_values WHERE tenant_id = :'t1' AND list_key = 'family_relations'),
  (SELECT array_to_string(suggested, ',') FROM app.master_lists WHERE list_key = 'family_relations'), 'in the suggested order');
SELECT pg_temp.assert_eq((SELECT string_agg(code, ',' ORDER BY sort_order) FROM claim_types WHERE tenant_id = :'t1' AND active),
  'TRAVEL,CONVEY,FOOD,INTERNET,ENTERTAIN,OTHER', 'the owner''s claim types of 2026-12-16');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM claim_types WHERE tenant_id = :'t1' AND claim_group = 'business' AND limit_period = 'none' AND manager_step
  AND NOT bill_required AND tax_treatment = 'exempt' AND source LIKE 'Owner decision 2026-12-16%'), '6', 'as the suggested set gives them, with its source');

-- Leave types and salary components: names only, off until HR sets their rules.
SELECT pg_temp.assert_eq((SELECT string_agg(code || ':' || kind, ',' ORDER BY code) FROM leave_types WHERE tenant_id = :'t1'),
  'BL:bereavement,CL:regular,CO:comp_off,EL:regular,LOP:unpaid,ML:maternity,PL:paternity,SL:regular', 'eight leave types');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM leave_types WHERE tenant_id = :'t1' AND status = 'inactive'), '8', 'all inactive');
SELECT pg_temp.assert_eq((SELECT string_agg(code || '=' || coalesce(annual_days::int::text, '-'), ',' ORDER BY code) FROM leave_types WHERE tenant_id = :'t1' AND kind = 'regular'),
  'CL=0,EL=0,SL=0', 'no days invented');
SELECT pg_temp.assert_eq((SELECT string_agg(code, ',' ORDER BY code) FROM salary_components WHERE tenant_id = :'t1'), 'BASIC,CONVEYANCE,HRA,LTA,SPECIAL', 'salary components');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM salary_components WHERE tenant_id = :'t1' AND NOT active AND kind = 'earning'), '5', 'all earnings, all inactive');

-- Holidays: draft calendars with the national holidays.
SELECT pg_temp.assert_eq((SELECT string_agg(c.year || ':' || c.status || ':' || (SELECT string_agg(to_char(h.holiday_date, 'MM-DD') || ' ' || h.holiday_type, ',' ORDER BY h.holiday_date)
    FROM holidays h WHERE h.holiday_calendar_id = c.id), ' ' ORDER BY c.year) FROM holiday_calendars c WHERE c.tenant_id = :'t1' AND c.branch_id IS NULL),
  (SELECT string_agg(y || ':draft:01-26 national,08-15 national,10-02 national', ' ' ORDER BY y)
     FROM generate_series(extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int, extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int + 1) y),
  'this year''s and next year''s draft calendars');

-- Only through the platform; another company's rows untouched; the company edits its own.
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM departments WHERE tenant_id IN ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-00000000000b')
  AND name = 'Information Technology'), '0', 'the fixtures'' companies get none');
SELECT pg_temp.assert_eq((SELECT count(DISTINCT tenant_id)::text FROM departments WHERE name = 'Information Technology'), '2', 'one set per created company');
SELECT pg_temp.assert_eq((SELECT has_function_privilege('acube_app', 'app.load_common_data(uuid)', 'EXECUTE')
  OR has_function_privilege('acube_platform', 'app.load_common_data(uuid)', 'EXECUTE'))::text, 'false', 'the loader is owner only');
