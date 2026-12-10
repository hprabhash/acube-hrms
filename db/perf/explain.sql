-- Query plans on the synthetic volume from db/perf/seed.sql (Prompt 04).
-- Tenant queries run as acube_app bound to a session through app.bind_session (Prompt 06),
-- so row-level security and the binding lookup are included in the plans.
\set ON_ERROR_STOP on
\pset pager off
SELECT id AS t1 FROM tenants WHERE slug = 'perf-1' \gset
SELECT user_id AS mgr FROM employees e WHERE e.tenant_id = :'t1' AND e.employee_code = 'P01-000001' \gset
SELECT id AS emp FROM employees e WHERE e.tenant_id = :'t1' AND e.employee_code = 'P01-002500' \gset
SELECT user_id AS u FROM employees e WHERE e.tenant_id = :'t1' AND e.employee_code = 'P01-002500' \gset

\echo '### Q1 bind_session lookup body (pre-tenant, owner privileges)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT s.id FROM sessions s
JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id AND u.status = 'active'
JOIN tenants t ON t.id = s.tenant_id AND t.status = 'active'
WHERE s.token_hash = sha256(convert_to(repeat('e', 64), 'UTF8')) AND s.revoked_at IS NULL AND s.idle_expires_at > now() AND s.absolute_expires_at > now();

\echo '### Q2 find_sign_in_account by email and by employee ID'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON) SELECT * FROM app.find_sign_in_account('P01.USER2500@perf.example');
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT u.id FROM employees e JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
JOIN tenants t ON t.id = u.tenant_id AND t.status = 'active' WHERE e.employee_code = 'P01-002500';
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT u.id FROM users u JOIN tenants t ON t.id = u.tenant_id AND t.status = 'active' WHERE lower(u.email) = lower('P01.USER2500@perf.example');

-- A synthetic session for user :u, bound as the first statement of the transaction.
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
VALUES (:'t1', :'u', sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours')
ON CONFLICT (token_hash) DO NOTHING;
BEGIN;
SET LOCAL ROLE acube_app;
SELECT tenant_id AS bound_tenant FROM app.bind_session(repeat('e', 64)) \gset

\echo '### Q3 ListEmployees, first page of 50'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT e.id, e.employee_code, e.first_name, e.last_name, e.status, p.branch_id, p.department_id
FROM employees e
LEFT JOIN employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_to IS NULL
WHERE e.tenant_id = :'t1'
ORDER BY lower(e.last_name), lower(e.first_name), e.id LIMIT 50;

\echo '### Q4 ListEmployees, keyset page'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT e.id, e.employee_code FROM employees e
WHERE e.tenant_id = :'t1' AND (lower(e.last_name), lower(e.first_name), e.id) > ('last200', 'first50', '00000000-0000-0000-0000-000000000000'::uuid)
ORDER BY lower(e.last_name), lower(e.first_name), e.id LIMIT 50;

\echo '### Q5 ListApprovalInbox for a manager'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT s.id, r.id, r.request_type, r.submitted_at FROM approval_steps s
JOIN approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
WHERE s.tenant_id = :'t1' AND s.approver_user_id = :'mgr' AND s.status = 'pending' AND r.status = 'pending'
ORDER BY r.submitted_at LIMIT 50;

\echo '### Q6 ListInbox and CountUnread'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT id, title, created_at, read_at FROM notifications
WHERE tenant_id = :'t1' AND recipient_user_id = :'u' ORDER BY created_at DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT count(*) FROM notifications WHERE tenant_id = :'t1' AND recipient_user_id = :'u' AND read_at IS NULL;

\echo '### Q7 ListAuditEvents for one employee, and latest page for the tenant'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT * FROM audit_events WHERE tenant_id = :'t1' AND entity_type = 'employee' AND entity_id = :'emp' ORDER BY occurred_at DESC LIMIT 50;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT * FROM audit_events WHERE tenant_id = :'t1' ORDER BY occurred_at DESC LIMIT 50;

\echo '### Q8 ListDirectReports'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT e.id, e.employee_code FROM employee_positions p JOIN employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id
WHERE p.tenant_id = :'t1' AND p.reporting_manager_id = :'emp' AND p.effective_to IS NULL;
ROLLBACK;
