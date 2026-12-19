-- Migration 00109 (Z-06; owner decision D-06; KL-6, KL-74): the reason for disabling or
-- enabling sign-in.
-- * Disabling names a reason from a fixed list (left_company, long_leave, suspected_compromise,
--   policy_breach, duplicate_account, other); re-enabling too (returned, issue_resolved,
--   disabled_by_mistake, other). The code goes in the audit details as reason_code.
-- * An optional note of up to 500 characters is kept on the status record, never in the audit
--   log, and is read only by a holder of users.manage covering the person.
-- * A re-enable that waits for a second administrator keeps its reason and note until approval.
-- * A containment disable is recorded as suspected_compromise.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000c01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000c01', sha256(convert_to(repeat('8a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('8a', 32), 'Pi', NULL, 'pi', 'PII', 'Asia/Kolkata', 'p1@pi.example', 'P one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS p1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c2', 32), 'UTF8')) WHERE user_id = :'p1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c2', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
-- p2, p3: further admins (p2 is protected); e1, e2, e3: employees (e3 is never disabled).
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  ('00000000-0000-7000-8000-000000000c12', :'tx', 'p2@pi.example', 'P two', 'active', NULL),
  ('00000000-0000-7000-8000-000000000c13', :'tx', 'p3@pi.example', 'P three', 'active', NULL),
  ('00000000-0000-7000-8000-000000000c31', :'tx', 'e1@pi.example', 'E one', 'active', NULL),
  ('00000000-0000-7000-8000-000000000c32', :'tx', 'e2@pi.example', 'E two', 'active', NULL),
  ('00000000-0000-7000-8000-000000000c33', :'tx', 'e3@pi.example', 'E three', 'active', NULL);
\set p2 '00000000-0000-7000-8000-000000000c12'
\set p3 '00000000-0000-7000-8000-000000000c13'
\set e1 '00000000-0000-7000-8000-000000000c31'
\set e2 '00000000-0000-7000-8000-000000000c32'
\set e3 '00000000-0000-7000-8000-000000000c33'
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'p1' FROM (VALUES (:'p2', 'org_admin'), (:'p3', 'org_admin'), (:'e1', 'employee'), (:'e2', 'employee'), (:'e3', 'employee')) v (u, k)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = v.k;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'p1', 'b1'), (:'p2', 'b2'), (:'p3', 'b3'), (:'e2', 'b5'), (:'e3', 'b6')) v (u, t);
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-') || '/' || CASE WHEN o.result_id IS NULL THEN '-' ELSE 'id' END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- ---------------------------------------------------------------------------
-- The functions and the record
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_true(to_regprocedure('app.admin_set_user_status(uuid,text)') IS NULL, 'no status change without a reason: the two-argument form is gone');
SELECT pg_temp.assert_true(has_function_privilege('acube_app', 'app.admin_set_user_status(uuid,text,text,text)', 'EXECUTE')
                       AND has_function_privilege('acube_app', 'app.list_user_status_changes(uuid)', 'EXECUTE'), 'the app may call both');
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.role_table_grants WHERE table_name = 'user_status_changes'
                          AND grantee IN ('acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer', 'PUBLIC')), 0::bigint,
  'no runtime role reads the record directly; notes go through the function');

-- ---------------------------------------------------------------------------
-- Disabling: the reason and the note
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, NULL, NULL)', :'e1', 'disabled'), '22023', 'disabling needs a reason');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, %L, NULL)', :'e1', 'disabled', 'returned'), '22023',
  'a re-enabling reason does not disable');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, %L, NULL)', :'e1', 'disabled', 'Left'), '22023', 'only the listed codes');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, %L, %L)', :'e1', 'disabled', 'other', repeat('x', 501)), '22023',
  'a note of at most 500 characters');
SELECT pg_temp.res(app.admin_set_user_status(:'e1', 'disabled', 'long_leave', '  On sabbatical until March  ')) AS d1 \gset
SELECT pg_temp.res(app.admin_set_user_status(:'e2', 'disabled', 'other', '   ')) AS d2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'d1'::text || ' ' || :'d2', 'done/-/id done/-/id', 'both disabled');
SELECT pg_temp.assert_eq((SELECT status || '|' || reason || '|' || note || '|' || (changed_by = :'p1') || '|' || (account_action_request_id IS NULL)
                          FROM user_status_changes WHERE user_id = :'e1'), 'disabled|long_leave|On sabbatical until March|true|true',
  'the record keeps the reason and the trimmed note');
SELECT pg_temp.assert_eq((SELECT reason || '|' || (note IS NULL) FROM user_status_changes WHERE user_id = :'e2'), 'other|true', 'a blank note is none');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'user.disabled' AND entity_id = :'e1'), '{"reason_code": "long_leave"}',
  'the audit details carry the code only (D-06)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :'tx' AND details::text LIKE '%sabbatical%'), 0::bigint,
  'the note is never in the audit log');

-- ---------------------------------------------------------------------------
-- Re-enabling an unprotected person: now
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, NULL, NULL)', :'e1', 'active'), '22023', 're-enabling needs a reason');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, %L, NULL)', :'e1', 'active', 'long_leave'), '22023',
  'a disabling reason does not re-enable');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, NULL)', :'e2', 'reactivate'), '22023',
  'the workflow''s reactivate needs a reason too');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'e2', 'reactivate', '{"reason":"returned","x":1}'), '22023',
  'and nothing else');
SELECT pg_temp.res(app.admin_set_user_status(:'e1', 'active', 'returned', NULL)) AS a1 \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e2', 'reactivate', '{"reason":"disabled_by_mistake","note":"Wrong person"}')) AS a2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'a1'::text || ' ' || :'a2', 'done/-/id done/-/id', 'both re-enabled now');
SELECT pg_temp.assert_eq((SELECT status || '|' || reason || '|' || (note IS NULL) FROM user_status_changes WHERE user_id = :'e1' AND status = 'active'),
  'active|returned|true', 're-enabling is recorded');
SELECT pg_temp.assert_eq((SELECT reason || '|' || note FROM user_status_changes WHERE user_id = :'e2' AND status = 'active'),
  'disabled_by_mistake|Wrong person', 'through the workflow too');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'user.enabled' AND entity_id = :'e1'),
  '{"reason_code": "returned"}', 'user.enabled carries the code');

-- ---------------------------------------------------------------------------
-- Re-enabling a protected person: kept until the second administrator approves
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b1', 32)) \gset
SELECT pg_temp.res(app.admin_set_user_status(:'p2', 'disabled', 'policy_breach', 'Shared the admin password')) AS dp \gset
SELECT (app.admin_set_user_status(:'p2', 'active', 'issue_resolved', 'Password changed and reviewed')).* \gset ap_
COMMIT;
SELECT pg_temp.assert_eq(:'dp'::text || ' ' || :'ap_outcome', 'done/-/id pending', 'disabling is immediate; re-enabling an admin waits');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_status_changes WHERE user_id = :'p2' AND status = 'active'), 0::bigint, 'nothing is recorded yet');
SELECT target_rights_digest AS ap_dg FROM account_action_requests WHERE id = :'ap_result_id' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'ap_result_id', :'ap_dg')) AS ap_ok \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ap_ok'::text, 'done/-/id', 'approved by the second administrator');
SELECT pg_temp.assert_eq((SELECT reason || '|' || note || '|' || (changed_by = :'p1') || '|' || (account_action_request_id = :'ap_result_id')
                          FROM user_status_changes WHERE user_id = :'p2' AND status = 'active'),
  'issue_resolved|Password changed and reviewed|true|true', 'the requester''s reason and note are recorded at approval');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'user.enabled' AND entity_id = :'p2'),
  '{"reason_code": "issue_resolved"}', 'and audited with the code only');

-- ---------------------------------------------------------------------------
-- Reading the record
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b3', 32)) \gset
SELECT string_agg(status || ':' || reason || ':' || coalesce(note, '-') || ':' || changed_by_name, ',' ORDER BY changed_at DESC, id DESC) AS hist
  FROM app.list_user_status_changes(:'e1') \gset
SELECT pg_temp.assert_fails(format('SELECT * FROM app.list_user_status_changes(%L)', gen_random_uuid()), 'ACB04', 'an unknown person');
COMMIT;
SELECT pg_temp.assert_eq(:'hist'::text, 'active:returned:-:P one,disabled:long_leave:On sabbatical until March:P one', 'an administrator reads it, newest first');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('b6', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT * FROM app.list_user_status_changes(%L)', :'e1'), 'ACB04', 'an employee may not read it');
SELECT pg_temp.assert_fails(format('SELECT * FROM app.list_user_status_changes(%L)', :'e3'), 'ACB04', 'not even their own');
COMMIT;
