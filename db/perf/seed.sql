-- Synthetic volume for query-plan review (Prompt 04). Never run against a real database.
-- 20 tenants; tenant 1 has 5,000 employees, the rest 1,000 each (24,000 total);
-- 30,000 sessions, 82,875 notifications, 500,000 audit events, 24,000 approval steps.
\set ON_ERROR_STOP on
SET synchronous_commit = off;

INSERT INTO tenants (id, name, slug, employee_id_prefix, timezone)
SELECT ('00000000-0000-7000-9000-' || lpad(t::text, 12, '0'))::uuid, 'Perf tenant ' || t, 'perf-' || t,
       'P' || lpad(t::text, 2, '0'), 'Asia/Kolkata'
FROM generate_series(1, 20) t;
INSERT INTO organization_settings (tenant_id) SELECT id FROM tenants WHERE slug LIKE 'perf-%';
INSERT INTO employee_id_sequences (tenant_id) SELECT id FROM tenants WHERE slug LIKE 'perf-%';

INSERT INTO branches (tenant_id, code, name)
SELECT t.id, 'BR' || b, 'Branch ' || b FROM tenants t, generate_series(1, 5) b WHERE t.slug LIKE 'perf-%';
INSERT INTO departments (tenant_id, name)
SELECT t.id, 'Department ' || d FROM tenants t, generate_series(1, 10) d WHERE t.slug LIKE 'perf-%';
INSERT INTO designations (tenant_id, name)
SELECT t.id, 'Designation ' || d FROM tenants t, generate_series(1, 15) d WHERE t.slug LIKE 'perf-%';

CREATE TEMP TABLE perf_people AS
SELECT t.id AS tenant_id, t.employee_id_prefix AS prefix, n,
       uuidv7() AS user_id, uuidv7() AS employee_id
FROM tenants t
CROSS JOIN LATERAL generate_series(1, CASE WHEN t.slug = 'perf-1' THEN 5000 ELSE 1000 END) n
WHERE t.slug LIKE 'perf-%';

INSERT INTO users (id, tenant_id, email, display_name, status)
SELECT user_id, tenant_id, lower(prefix) || '.user' || n || '@perf.example', 'User ' || n, 'active' FROM perf_people;
INSERT INTO password_credentials (tenant_id, user_id, password_hash)
SELECT tenant_id, user_id, '$argon2id$synthetic' FROM perf_people;
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
SELECT employee_id, tenant_id, user_id, prefix || '-' || lpad(n::text, 6, '0'), 'First' || (n % 97), 'Last' || (n % 389),
       date '2020-01-01' + (n % 2000), CASE WHEN n % 50 = 0 THEN 'probation' ELSE 'active' END
FROM perf_people;
UPDATE employee_id_sequences s SET next_value = x.cnt + 1
FROM (SELECT tenant_id, count(*) AS cnt FROM perf_people GROUP BY tenant_id) x WHERE x.tenant_id = s.tenant_id;

INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
SELECT p.tenant_id, p.employee_id, date '2024-01-01',
       (SELECT id FROM branches b WHERE b.tenant_id = p.tenant_id ORDER BY code OFFSET (p.n % 5) LIMIT 1),
       (SELECT id FROM departments d WHERE d.tenant_id = p.tenant_id ORDER BY name OFFSET (p.n % 10) LIMIT 1),
       (SELECT id FROM designations g WHERE g.tenant_id = p.tenant_id ORDER BY name OFFSET (p.n % 15) LIMIT 1),
       CASE WHEN p.n > 20 THEN (SELECT m.employee_id FROM perf_people m WHERE m.tenant_id = p.tenant_id AND m.n = 1 + (p.n % 20)) END
FROM perf_people p;

INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
SELECT tenant_id, user_id, sha256(user_id::text::bytea), now() + interval '8 hours', now() + interval '12 hours'
FROM perf_people;
INSERT INTO sessions (tenant_id, user_id, token_hash, created_at, idle_expires_at, absolute_expires_at, revoked_at)
SELECT tenant_id, user_id, sha256((user_id::text || 'old')::bytea), now() - interval '2 days', now() - interval '1 day', now() - interval '1 day', now() - interval '1 day'
FROM perf_people WHERE n % 4 = 0;

INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, title, created_at, read_at)
SELECT p.tenant_id, p.user_id, 'leave.request_submitted', 'Notification ' || i,
       now() - (i || ' hours')::interval, CASE WHEN i > 1 THEN now() END
FROM perf_people p, generate_series(1, 4) i WHERE p.n <= 1250
UNION ALL
SELECT p.tenant_id, p.user_id, 'leave.request_submitted', 'Notification', now(), NULL FROM perf_people p WHERE p.n > 1250 AND p.n <= 5000 AND p.n % 2 = 0;

INSERT INTO audit_events (tenant_id, occurred_at, actor_type, actor_user_id, action, entity_type, entity_id)
SELECT p.tenant_id, now() - ((g * 7) || ' minutes')::interval, 'user', p.user_id, 'employee.updated', 'employee', p.employee_id
FROM perf_people p, generate_series(1, 21) g
LIMIT 500000;

INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id)
SELECT uuidv7(), tenant_id, 'leave.request', uuidv7(), user_id FROM perf_people;
INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
SELECT r.tenant_id, r.id, 1, (SELECT m.user_id FROM perf_people m WHERE m.tenant_id = r.tenant_id AND m.n = 1 + (abs(hashtext(r.id::text)) % 20))
FROM approval_requests r WHERE r.request_type = 'leave.request';

ANALYZE;
SELECT 'employees' AS t, count(*) FROM employees UNION ALL SELECT 'sessions', count(*) FROM sessions
UNION ALL SELECT 'notifications', count(*) FROM notifications UNION ALL SELECT 'audit_events', count(*) FROM audit_events
UNION ALL SELECT 'approval_steps', count(*) FROM approval_steps;
