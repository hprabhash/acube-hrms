-- IMP-224 (KL-75; design 04-04 "Sign everyone out"): one action ends the company's live sessions.
-- Only a holder of users.manage for all branches; each other person under the rules of signing one
-- person out (dominance, restriction), skipped and counted otherwise; live sessions only; the
-- caller's own sessions last; another company untouched; audited per person and as a whole.
-- Red first: before 00101 app.admin_revoke_all_sessions does not exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set mgr '''00000000-0000-7000-8000-000000123a01'''
\set plain '''00000000-0000-7000-8000-000000123a02'''
\set big '''00000000-0000-7000-8000-000000123a03'''
\set stale '''00000000-0000-7000-8000-000000123a04'''
\set bmgr '''00000000-0000-7000-8000-000000123a05'''
\set other '''00000000-0000-7000-8000-000000123b01'''
\set rMgr '''00000000-0000-7000-8000-000000123c01'''
\set rBig '''00000000-0000-7000-8000-000000123c02'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:mgr, :A, 'mgr-123@tenant-a.example', 'Mala Manager', 'active'),
  (:plain, :A, 'plain-123@tenant-a.example', 'Prem Plain', 'active'),
  (:big, :A, 'big-123@tenant-a.example', 'Bhavani Big', 'active'),
  (:stale, :A, 'stale-123@tenant-a.example', 'Selvi Stale', 'active'),
  (:bmgr, :A, 'bmgr-123@tenant-a.example', 'Bala Branch', 'active'),
  (:other, :B, 'other-123@tenant-b.example', 'Omar Other', 'active');
-- Mala manages users everywhere and may assign holidays.view; Bhavani holds users.manage, which
-- Mala may not assign, so Mala does not dominate her. Bala manages users for one branch only.
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:rMgr, :A, 'user_manager_cxxiii', 'User manager', false, false),
  (:rBig, :A, 'big_role_cxxiii', 'Big role', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rMgr, 'users.manage', 'use'), (:A, :rMgr, 'holidays.view', 'may_assign'),
  (:A, :rBig, 'users.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000123d01', :A, :mgr, :rMgr, true, :mgr),
  ('00000000-0000-7000-8000-000000123d02', :A, :big, :rBig, true, :mgr),
  ('00000000-0000-7000-8000-000000123d03', :A, :bmgr, :rMgr, false, :mgr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000123d03', :hq);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000123c03', :A, 'viewer_cxxiii', 'Viewer', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000123c03', 'holidays.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :plain, '00000000-0000-7000-8000-000000123c03', true, :mgr);

-- Sessions: two live for Mala (the current one and another), two live for Prem, one live for
-- Bhavani and for Bala, one expired for Selvi, one live in the other company.
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :mgr, sha256(convert_to(repeat('12', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :mgr, sha256(convert_to(repeat('13', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :plain, sha256(convert_to(repeat('21', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :plain, sha256(convert_to(repeat('22', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :big, sha256(convert_to(repeat('31', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :bmgr, sha256(convert_to(repeat('51', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :stale, sha256(convert_to(repeat('41', 32), 'UTF8')), now() - interval '1 minute', now() + interval '2 hours'),
  (:B, :other, sha256(convert_to(repeat('61', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Runs the function as acube_app bound to a session; the counts, or 'error ' and the SQLSTATE.
CREATE FUNCTION pg_temp.sign_all_out(tok text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    SELECT signed_out || ' ' || skipped INTO v FROM app.admin_revoke_all_sessions();
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.live(u uuid) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM sessions WHERE user_id = u AND revoked_at IS NULL
$$;

SELECT pg_temp.assert_eq(pg_temp.sign_all_out(repeat('51', 32)), 'error 42501', 'users.manage for one branch is not enough');
SELECT pg_temp.assert_eq(pg_temp.live(:plain)::text, '2', 'a refused call changes nothing');
SELECT pg_temp.assert_eq(pg_temp.sign_all_out(repeat('21', 32)), 'error 42501', 'a person without users.manage is refused');

-- The fixtures' Asha has a live session and no roles, so Mala dominates her. Bala holds users.manage,
-- which Mala may not assign, so she is skipped like Bhavani.
SELECT pg_temp.assert_eq(pg_temp.sign_all_out(repeat('12', 32)), '2 2', 'two people signed out (Prem, Asha), two skipped (Bhavani, Bala)');
SELECT pg_temp.assert_eq(pg_temp.live(:plain)::text, '0', 'every session of a dominated person ends');
SELECT pg_temp.assert_eq(pg_temp.live(:bmgr)::text, '1', 'a person holding access the caller may not assign keeps their session');
SELECT pg_temp.assert_eq(pg_temp.live(:big)::text, '1', 'a person the caller does not dominate keeps their session');
SELECT pg_temp.assert_eq(pg_temp.live('00000000-0000-7000-8000-0000000000a1')::text, '0', 'the fixtures'' Asha, dominated, is signed out');
SELECT pg_temp.assert_eq(pg_temp.live(:mgr)::text, '0', 'the caller''s own sessions end too, the current one included');
SELECT pg_temp.assert_eq(pg_temp.live(:stale)::text, '1', 'an expired session is not counted or touched');
SELECT pg_temp.assert_eq(pg_temp.live(:other)::text, '1', 'another company is untouched');

SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :A AND action = 'user.sessions_revoked' AND actor_user_id = :mgr)::text,
  '2', 'each person signed out is audited');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE tenant_id = :A AND action = 'user.all_sessions_revoked' AND entity_id = :mgr),
  '{"skipped": 2, "signed_out": 2}', 'the whole action is audited with its counts');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM audit_events WHERE tenant_id = :B AND action LIKE 'user.%sessions_revoked'),
  'nothing is written in the other company');

-- The current session is revoked: binding it again fails.
SELECT pg_temp.assert_eq(pg_temp.sign_all_out(repeat('12', 32)), 'error ACB04', 'the caller is signed out afterwards');
