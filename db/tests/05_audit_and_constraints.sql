-- Audit records are append-only; settings defaults match BR-SEC-001; key invariants hold.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.

BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.bind_session(repeat('a', 64))), 'bind tenant A');
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.bank_accounts_viewed', 'employee', '00000000-0000-7000-8000-0000000000a5');
SELECT pg_temp.assert_fails($$UPDATE audit_events SET action = 'x'$$, '42501', 'app role updates audit');
SELECT pg_temp.assert_fails($$DELETE FROM audit_events$$, '42501', 'app role deletes audit');
COMMIT;
-- Even the owner path cannot rewrite history: a trigger blocks it.
SELECT pg_temp.assert_fails($$UPDATE audit_events SET action = 'x'$$, 'P0001', 'superuser updates audit');
SELECT pg_temp.assert_fails($$DELETE FROM audit_events$$, 'P0001', 'superuser deletes audit');

-- BR-SEC-001 defaults (configurable per organization).
SELECT pg_temp.assert_eq(
  (SELECT row(lockout_threshold, lockout_window_minutes, lockout_duration_minutes,
              idle_timeout_privileged_minutes, idle_timeout_minutes, absolute_session_hours,
              keep_signed_in_days, trusted_device_days, otp_max_attempts, otp_lock_minutes,
              password_min_length)::text
     FROM organization_settings WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'),
  '(5,15,15,30,480,12,30,30,3,15,12)', 'security defaults');
SELECT pg_temp.assert_fails(
  $$UPDATE organization_settings SET lockout_threshold = 0 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$$,
  '23514', 'lockout threshold of zero');

-- Employment history periods do not overlap.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-01-05', '2026-07-01',
          '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
SELECT pg_temp.assert_fails(
  $$INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-06-01',
            '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')$$,
  '23P01', 'overlapping position periods');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-07-01',
          '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');

-- Projects: end not before start; allocation within (0, 100]; no overlapping assignment.
INSERT INTO clients (id, tenant_id, code, name) VALUES
  ('00000000-0000-7000-8000-0000000000a7', '00000000-0000-7000-8000-00000000000a', 'CL1', 'Client one');
SELECT pg_temp.assert_fails(
  $$INSERT INTO projects (tenant_id, client_id, code, name, start_date, end_date, billable)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a7', 'P1', 'P', '2026-05-01', '2026-04-01', true)$$,
  '23514', 'project ends before it starts');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable)
  VALUES ('00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a7', 'P1', 'P', '2026-05-01', true);
SELECT pg_temp.assert_fails(
  $$INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-0000000000a5', '2026-05-01', 120, true)$$,
  '23514', 'allocation over 100 percent');
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-0000000000a5', '2026-05-01', '2026-09-01', 50, true);
SELECT pg_temp.assert_fails(
  $$INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-0000000000a5', '2026-08-01', 25, true)$$,
  '23P01', 'overlapping assignment to the same project');

-- One primary bank account per employee; IFSC format.
SELECT pg_temp.assert_fails(
  $$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'Asha A', '\x00', '1234', 'BAD', true)$$,
  '23514', 'invalid IFSC');
INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'Asha A', '\x00', '1234', 'HDFC0001234', true);
SELECT pg_temp.assert_fails(
  $$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'Asha A', '\x01', '5678', 'HDFC0001234', true)$$,
  '23505', 'second primary bank account');

-- Approval steps are unique per request.
INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id)
  VALUES ('00000000-0000-7000-8000-0000000000a9', '00000000-0000-7000-8000-00000000000a', 'test.request', gen_random_uuid(), '00000000-0000-7000-8000-0000000000a1');
INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a9', 1, '00000000-0000-7000-8000-0000000000a1');
SELECT pg_temp.assert_fails(
  $$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a9', 1, '00000000-0000-7000-8000-0000000000a1')$$,
  '23505', 'duplicate approval step');
RESET ROLE;
