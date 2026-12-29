-- Migration 00286 (UX-C-032; owner decision D-82): the attendance policy. HR picks one of the
-- company's own policy documents; the attendance area versions and locks it with the store row. Red
-- first: before 00286 the column does not exist. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.columns WHERE table_name = 'attendance_settings' AND column_name = 'policy_document_id' AND is_nullable = 'YES')::int, 1, 'the attendance policy, none by default');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'attendance_settings', 'policy_document_id', 'UPDATE'), true, 'HR picks it');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'attendance_settings'::regclass AND conname = 'attendance_settings_policy_document_fkey'),
  'FOREIGN KEY (tenant_id, policy_document_id) REFERENCES policy_documents(tenant_id, id)', 'only the company''s own document');
SELECT pg_temp.assert_eq((SELECT store_table FROM app.policy_setting_areas WHERE key = 'attendance'), 'attendance_settings', 'versioned and locked with the attendance area');
