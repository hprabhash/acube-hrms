-- Migration 00291 (D-86; IMP-415): loading demo data into a demo company.
-- * Only a verified platform session starts a load, only for an active company marked Demo, once:
--   a company that is not demo, suspended, already loading or already loaded is refused by outcome.
-- * The load has its own credential (its hash is stored); each start replaces it, so an older
--   load's calls are refused. A load with no sign of life for two minutes counts as interrupted.
-- * It creates the company's demo users, active, with the password hash given and one standard role
--   each, and never touches another account or another company.
-- * It ends with no demo user holding an authenticator, a recovery code or a live session.
-- Red first: before 00291 none of this exists. Fictional data only.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set hash2 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gy'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000299b01', 'ops@acube.example', 'Ops', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000299b01', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-000000299b01', sha256(convert_to(repeat('9b', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL);
\set tok 'repeat(''9a'', 32)'
\set unverified 'repeat(''9b'', 32)'
SET ROLE acube_platform;
SELECT app.platform_create_tenant(:tok, 'Plain Co', NULL, 'plain-co', 'PLN', 'Asia/Kolkata', 'a@plain.example', 'P Admin') AS plain \gset
SELECT app.platform_create_tenant(:tok, 'Demo Co', NULL, 'demo-co', 'DMO', 'Asia/Kolkata', 'a@demo.example', 'D Admin', true) AS demo \gset

-- Who may start, and where.
SELECT pg_temp.assert_fails(format('SELECT * FROM app.platform_start_demo_data(%s, %L, 5)', :'unverified', :'demo'), 'ACB04', 'a session past two-step only');
SELECT pg_temp.assert_fails(format('SELECT * FROM app.platform_start_demo_data(%s, gen_random_uuid(), 5)', :'tok'), 'ACB04', 'an unknown company');
SELECT pg_temp.assert_eq((SELECT outcome || coalesce(run_token, '-') FROM app.platform_start_demo_data(:tok, :'plain', 5)), 'not_demo-', 'only a demo company');
SELECT pg_temp.assert_eq((SELECT status FROM app.platform_demo_data(:tok, :'demo')), 'none', 'nothing loaded yet');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_demo_data(:unverified, :'demo')), 0::bigint, 'the state is for a verified session');
SELECT outcome AS o1, run_token AS r1, slug AS s1 FROM app.platform_start_demo_data(:tok, :'demo', 5) \gset
SELECT pg_temp.assert_eq(:'o1'::text || ' ' || :'s1' || ' ' || (:'r1' ~ '^[0-9a-f]{64}$')::text, 'started demo-co true', 'a demo company starts, with its own credential');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_demo_data(:tok, :'demo', 5)), 'running', 'one load at a time');

-- The demo users.
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_user(%L, %L, %L, %L, %L)', :'r1', 'hr@demo-co.example', 'Hema R', 'hr', :hash1), '22023', 'the organization admin first, who grants the rest');
SELECT app.demo_data_user(:'r1', 'admin@demo-co.example', 'Arun M', 'org_admin', :hash1) AS u0 \gset
SELECT app.demo_data_user(:'r1', 'hr@demo-co.example', 'Hema R', 'hr', :hash1) AS u1 \gset
SELECT pg_temp.assert_eq(app.demo_data_user(:'r1', 'hr@demo-co.example', 'Hema R', 'hr', :hash1)::text, :'u1'::text, 'asked again, the same user');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_user(%L, %L, %L, %L, %L)', :'r1', 'x@demo-co.example', 'X', 'no_such_role', :hash1), '22023', 'a standard role only');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_user(%L, %L, %L, %L, %L)', :'r1', 'a@demo.example', 'D Admin', 'org_admin', :hash1), 'ACB04', 'never an account it did not make');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_user(%L, %L, %L, %L, %L)', :'r1', 'asha@tenant-a.example', 'Asha', 'hr', :hash1), 'ACB04', 'nor another company''s');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_user(%L, %L, %L, %L, %L)', repeat('0', 64), 'y@demo-co.example', 'Y', 'hr', :hash1), 'ACB04', 'nor without the load''s credential');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT u.status || ' ' || r.key || ' ' || ur.all_branches || ' ' || (ur.granted_by = :'u0') FROM users u JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
  JOIN roles r ON r.id = ur.role_id WHERE u.id = :'u1'), 'active hr true true', 'active, with its standard role for all branches');
SELECT pg_temp.assert_eq((SELECT password_hash FROM password_credentials WHERE user_id = :'u1'), :hash1, 'the password hash given');
SELECT pg_temp.assert_eq((SELECT status FROM users WHERE tenant_id = :'demo' AND email = 'a@demo.example'), 'invited', 'the first administrator is untouched');

-- Linking a user to the employee record HR made for it.
INSERT INTO employees (tenant_id, employee_code, first_name, last_name, work_email, joining_date) VALUES (:'demo', 'DMO-000001', 'Hema', 'R', 'hr@demo-co.example', current_date - 400) RETURNING id AS e1 \gset
SET ROLE acube_platform;
SELECT app.demo_data_link(:'r1', :'u1', :'e1');
SELECT app.demo_data_link(:'r1', :'u1', :'e1');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_link(%L, %L, %L)', :'r1', :'u1', '00000000-0000-7000-8000-0000000000a5'), 'ACB04', 'only an employee of the company');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT user_id FROM employees WHERE id = :'e1'), :'u1'::uuid, 'linked');

-- Progress and the answers already given, so a load that stopped goes on where it was.
SET ROLE acube_platform;
SELECT app.demo_data_progress(:'r1', 2);
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_progress(%L, 6)', :'r1'), '22023', 'within the steps');
SELECT app.demo_data_remember(:'r1', 'company/1', '{"id": "x"}');
SELECT pg_temp.assert_eq((SELECT status || ' ' || steps_done || '/' || steps_total FROM app.platform_demo_data(:tok, :'demo')), 'running 2/5', 'the platform sees the steps');
SELECT pg_temp.assert_eq((SELECT string_agg(call_key || answer::text, ',') FROM app.demo_data_answers(:'r1')), 'company/1{"id": "x"}', 'the answers');
RESET ROLE;
SELECT pg_temp.assert_eq(has_table_privilege('acube_platform', 'app.demo_data_runs', 'SELECT') OR has_table_privilege('acube_app', 'app.demo_data_answers', 'SELECT'), false, 'no role reads the tables');

-- Interrupted: no sign of life for two minutes. A new start replaces the credential and clears two-step.
UPDATE app.demo_data_runs SET heartbeat_at = now() - interval '3 minutes' WHERE tenant_id = :'demo';
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:'u1', :'demo', '\x01', now());
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT status FROM app.platform_demo_data(:tok, :'demo')), 'interrupted', 'no sign of life');
SELECT outcome AS o2, run_token AS r2 FROM app.platform_start_demo_data(:tok, :'demo', 5) \gset
SELECT pg_temp.assert_eq(:'o2'::text, 'started', 'started again');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_progress(%L, 3)', :'r1'), 'ACB04', 'the earlier credential is dead');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.demo_data_answers(:'r2')), 1::bigint, 'the answers are kept');
SELECT app.demo_data_user(:'r2', 'hr@demo-co.example', 'Hema R', 'hr', :hash2);
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_totp_factors WHERE user_id = :'u1'), 0::bigint, 'a new start clears the authenticator');
SELECT pg_temp.assert_eq((SELECT password_hash FROM password_credentials WHERE user_id = :'u1'), :hash2, 'and takes the password typed now');

-- Failed, then finished. The company suspended meanwhile: the load still ends and leaves no way in.
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:'u1', :'demo', '\x01', now());
SET session_replication_role = replica;
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :'demo';
SET session_replication_role = origin;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_progress(%L, 3)', :'r2'), 'ACB04', 'a suspended company is not loaded');
SELECT app.demo_data_finish(:'r2', 'People: createEmployee answered 422');
SELECT pg_temp.assert_eq((SELECT status || ' ' || problem FROM app.platform_demo_data(:tok, :'demo')), 'failed People: createEmployee answered 422', 'a failure says where');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_progress(%L, 3)', :'r2'), 'ACB04', 'a finished load''s credential is dead');
SELECT pg_temp.assert_fails(format('SELECT app.demo_data_finish(%L, NULL)', :'r2'), 'ACB04', 'nor ends it twice');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_totp_factors WHERE user_id = :'u1'), 0::bigint, 'the authenticator went with it');
SET session_replication_role = replica;
UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = :'demo';
SET session_replication_role = origin;
SET ROLE acube_platform;
SELECT run_token AS r3 FROM app.platform_start_demo_data(:tok, :'demo', 5) \gset
RESET ROLE;
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:'u1', :'demo', '\x01', now());
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES (:'demo', :'u1', sha256('x'), now() + interval '1 hour', now() + interval '2 hours');
SET ROLE acube_platform;
SELECT app.demo_data_finish(:'r3', NULL);
SELECT pg_temp.assert_eq((SELECT status || ' ' || steps_done || ' ' || (finished_at IS NOT NULL) || ' ' || (problem IS NULL) FROM app.platform_demo_data(:tok, :'demo')), 'loaded 5 true true', 'loaded');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_demo_data(:tok, :'demo', 5)), 'loaded', 'once only');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_totp_factors WHERE tenant_id = :'demo') + (SELECT count(*) FROM sessions WHERE tenant_id = :'demo' AND revoked_at IS NULL)
  + (SELECT count(*) FROM app.demo_data_answers WHERE tenant_id = :'demo'), 0::bigint, 'no authenticator, live session or kept answer is left');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT action, ',' ORDER BY action) FROM platform_audit_events WHERE target_tenant_id = :'demo' AND action LIKE 'platform.demo%'),
  'platform.demo_data_failed,platform.demo_data_loaded,platform.demo_data_started', 'in the platform log');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :'demo' AND action = 'user.role_granted' AND entity_id = :'u1' AND actor_type = 'platform'), 1::bigint, 'and the grant in the company''s');

-- A suspended company.
SET ROLE acube_platform;
SELECT app.platform_create_tenant(:tok, 'Demo Two', NULL, 'demo-two', 'DMT', 'Asia/Kolkata', 'a@demotwo.example', 'D Admin', true) AS demo2 \gset
SELECT app.platform_suspend_tenant(:tok, :'demo2', 'Test');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_demo_data(:tok, :'demo2', 5)), 'suspended', 'not while suspended');
RESET ROLE;
