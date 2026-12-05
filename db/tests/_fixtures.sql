-- Two synthetic tenants used by the behaviour tests. Inserted by the superuser,
-- which bypasses row-level security, inside the test transaction.

INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone) VALUES
  ('00000000-0000-7000-8000-00000000000a', 'Tenant A Pvt Ltd', 'tenant-a', 'ATS', 'active', 'Asia/Kolkata'),
  ('00000000-0000-7000-8000-00000000000b', 'Tenant B Pvt Ltd', 'tenant-b', 'TBX', 'active', 'Asia/Kolkata');

INSERT INTO organization_settings (tenant_id) VALUES
  ('00000000-0000-7000-8000-00000000000a'), ('00000000-0000-7000-8000-00000000000b');
INSERT INTO employee_id_sequences (tenant_id) VALUES
  ('00000000-0000-7000-8000-00000000000a'), ('00000000-0000-7000-8000-00000000000b');

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-00000000000a', 'Asha@tenant-a.example', 'Asha A', 'active'),
  ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-00000000000b', 'bala@tenant-b.example', 'Bala B', 'active');

INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES
  ('00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-00000000000a', '$argon2id$synthetic-a'),
  ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-00000000000b', '$argon2id$synthetic-b');

INSERT INTO branches (id, tenant_id, code, name) VALUES
  ('00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-00000000000a', 'HQ', 'Head office A'),
  ('00000000-0000-7000-8000-0000000000b2', '00000000-0000-7000-8000-00000000000b', 'HQ', 'Head office B');
INSERT INTO departments (id, tenant_id, name) VALUES
  ('00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-00000000000a', 'Engineering'),
  ('00000000-0000-7000-8000-0000000000b3', '00000000-0000-7000-8000-00000000000b', 'Engineering');
INSERT INTO designations (id, tenant_id, name) VALUES
  ('00000000-0000-7000-8000-0000000000a4', '00000000-0000-7000-8000-00000000000a', 'Engineer'),
  ('00000000-0000-7000-8000-0000000000b4', '00000000-0000-7000-8000-00000000000b', 'Engineer');

INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  ('00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'ATS-000001', 'Asha', 'A', 'asha@tenant-a.example', '2026-01-05', 'active'),
  ('00000000-0000-7000-8000-0000000000b5', '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', 'TBX-000001', 'Bala', 'B', 'bala@tenant-b.example', '2026-02-02', 'active');

INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-0000000000a6', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', '\x0a0a', now() + interval '8 hours', now() + interval '12 hours'),
  ('00000000-0000-7000-8000-0000000000b6', '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', '\x0b0b', now() + interval '8 hours', now() + interval '12 hours');

INSERT INTO external_identities (tenant_id, user_id, issuer, subject) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', 'https://accounts.google.com', 'google-subject-b');
