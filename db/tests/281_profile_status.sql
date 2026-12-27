-- Migration 00271 (UX-B-016, UX-B-019; owner decisions D-80 (1), (2), (3)): the items Profile
-- strength counts (the ten by default, editable), "Verified by HR" (marked by a records manager,
-- cleared by an approved change request or a bank account, PAN or address change, whoever makes
-- it), and the guarded signals (online within 5 minutes, which items are filled). Red first: before
-- 00271 none of it exists. Who reads the signals and who marks is tested through the API. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'employee_record_settings' AND column_name = 'profile_strength_items'),
  '''{personal_email,mobile,current_address,emergency_contact,bank_account,pan,aadhaar_consent,education,family,document}''::text[]', 'the ten items of D-80 (1)');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.employee_record_settings', 'profile_strength_items', 'UPDATE'), true, 'HR edits them');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) ~ 'cardinality.*BETWEEN 1 AND 10' OR pg_get_constraintdef(oid) ~ 'cardinality\(profile_strength_items\) >= 1'
  FROM pg_constraint WHERE conname = 'employee_record_settings_profile_strength_items_check'), true, 'one to ten known items');
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'employee_verifications'), true, 'row security');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.employee_verifications'::regclass AND polname LIKE 'employee_verifications_%'),
  'employee_verifications_insert,employee_verifications_update', 'a records manager covering the person marks it');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.employee_verifications', 'DELETE'), false, 'never deleted');
SELECT pg_temp.assert_eq((SELECT string_agg(tgrelid::regclass::text, ',' ORDER BY tgrelid::regclass::text) FROM pg_trigger WHERE tgname = 'employee_verification_cleared'),
  'employee_bank_accounts,employee_change_requests,employee_tax_ids,employees', 'cleared by the four changes');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE proname = 'employee_profile_signals'), true, 'reads presence, sessions and records it guards');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.employee_profile_signals(uuid)', 'EXECUTE'), false, 'the company''s only');
-- D-80 (2): presence is its own row, apart from sessions (whose row is written only halfway
-- through the idle window): readable only by its own user, written only by app_note_presence.
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'user_presence'), true, 'presence: row security');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.user_presence'::regclass AND polname LIKE 'user_presence_%'),
  'user_presence_select', 'presence: only one''s own row is read');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.user_presence', 'INSERT') OR has_table_privilege('acube_app', 'public.user_presence', 'UPDATE'), false, 'presence: written only by the function');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE proname = 'app_note_presence'), true, 'presence: noted for the bound user only');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.app_note_presence()', 'EXECUTE'), false, 'presence: the company''s only');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'user_presence'), 3, 'presence: a time only, nothing more');

-- An address change clears a verification; changing anything else does not.
CREATE TEMP TABLE z AS SELECT e.tenant_id, e.id, (SELECT u.id FROM users u WHERE u.tenant_id = e.tenant_id LIMIT 1) AS u FROM employees e LIMIT 1;
INSERT INTO employee_verifications (tenant_id, employee_id, verified_by) SELECT tenant_id, id, u FROM z;
UPDATE employees SET preferred_name = coalesce(preferred_name, '') || 'x' WHERE id = (SELECT id FROM z);
SELECT pg_temp.assert_eq((SELECT cleared_at IS NULL FROM employee_verifications WHERE employee_id = (SELECT id FROM z)), true, 'a name change keeps it');
UPDATE employees SET current_city = coalesce(current_city, '') || 'x' WHERE id = (SELECT id FROM z);
SELECT pg_temp.assert_eq((SELECT cleared_reason FROM employee_verifications WHERE employee_id = (SELECT id FROM z)), 'address', 'an address change clears it');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'employee.verified'), 1, 'marking is audited');
-- A new bank account clears it too (each table's own branch).
UPDATE employee_verifications SET cleared_at = NULL, cleared_reason = NULL WHERE employee_id = (SELECT id FROM z);
INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
  SELECT tenant_id, id, 'Test Holder', decode('00', 'hex'), '1234', 'HDFC0001234', NOT EXISTS (SELECT 1 FROM employee_bank_accounts b WHERE b.employee_id = z.id AND b.is_primary) FROM z;
SELECT pg_temp.assert_eq((SELECT cleared_reason FROM employee_verifications WHERE employee_id = (SELECT id FROM z)), 'bank_account', 'a bank account change clears it');
