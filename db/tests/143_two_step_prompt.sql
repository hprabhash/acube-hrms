-- Migration 00121 (Z-13; KL-68, design 16-03-c1 states 2 and 3): the session says whether the
-- signed-in user's roles require two-step verification (app.user_is_privileged), so a privileged
-- invitee is taken straight into enrolment and a privileged user without it is prompted on every
-- page. The rule itself is unchanged: such a user holds no permission until the session is
-- verified (11.5).
\i db/tests/_assertions.sql

\set A '00000000-0000-7000-8000-00000000000a'
\set uplain '00000000-0000-7000-8000-0000001430a1'
\set upriv '00000000-0000-7000-8000-0000001430a2'
\set rplain '00000000-0000-7000-8000-0000001430b1'
\set rpriv '00000000-0000-7000-8000-0000001430b2'

INSERT INTO roles (id, tenant_id, key, name, requires_two_step) VALUES
  (:'rplain', :'A', 'plain_role', 'Plain', false), (:'rpriv', :'A', 'priv_role', 'Privileged', true);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:'A', :'rplain', 'holidays.view', 'use'), (:'A', :'rpriv', 'holidays.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'uplain', :'A', 'plain143@tenant-a.example', 'Plain 143', 'active'),
  (:'upriv', :'A', 'priv143@tenant-a.example', 'Priv 143', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:'A', :'uplain', :'rplain', true, '00000000-0000-7000-8000-0000000000a1'), (:'A', :'upriv', :'rpriv', true, '00000000-0000-7000-8000-0000000000a1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:'A', :'uplain', sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:'A', :'upriv', sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

SELECT pg_temp.assert_eq((SELECT string_agg(r.rolname, ',' ORDER BY r.rolname) FROM pg_roles r
   WHERE has_function_privilege(r.oid, 'app.bound_user_requires_two_step()', 'EXECUTE')
     AND r.rolname IN ('acube_app', 'acube_auth', 'acube_platform', 'acube_worker')), 'acube_app', 'only the application role may call it');

BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq(app.bound_user_requires_two_step(), false, 'no binding, no requirement');
SELECT 1 AS bound FROM app.bind_session(repeat('d', 64)) \gset
SELECT pg_temp.assert_eq(app.bound_user_requires_two_step(), false, 'a role without two-step');
COMMIT;

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.assert_eq(app.bound_user_requires_two_step(), true, 'a role that requires two-step');
SELECT pg_temp.assert_eq(app.current_user_has_permission('holidays.view'), false, 'and, unverified, no permission (11.5, unchanged)');
COMMIT;
