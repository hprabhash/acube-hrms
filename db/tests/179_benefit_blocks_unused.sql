-- Migration 00159 (Z-26g; owner decision D-18 (8); KL-106): the leave-travel block and the payout of
-- unused benefits are per-type settings of the claims area, off by default: the settings holder sets
-- them, each change is a version, a payout only on a benefit type with a yearly limit. Red first:
-- before 00159 the columns do not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uSet '''00000000-0000-7000-8000-0000000017a1'''
\set uPay '''00000000-0000-7000-8000-0000000017a2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSet, :A, 'bb-settings@tenant-a.example', 'Sita Settings', 'active'),
  (:uPay, :A, 'bb-payroll@tenant-a.example', 'Sunil Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000017d1', :A, 'bb_settings_test', 'Settings test', false, false),
  ('00000000-0000-7000-8000-0000000017d2', :A, 'bb_payroll_test', 'Payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000017d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d2', 'payroll.salary.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000017e1', :A, :uSet, '00000000-0000-7000-8000-0000000017d1', true, :uSet),
  ('00000000-0000-7000-8000-0000000017e2', :A, :uPay, '00000000-0000-7000-8000-0000000017d2', true, :uSet);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSet, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set set '''5555555555555555555555555555555555555555555555555555555555555555'''
\set pay '''6666666666666666666666666666666666666666666666666666666666666666'''

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Off by default: no block, no payout.
SELECT pg_temp.as_app(:set, $q$INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'LTA', 'Leave travel', 'benefit', 30000, 'year', true, false, 'old_regime') RETURNING code$q$) AS ignored \gset
SELECT pg_temp.as_app(:set, $q$INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'TRAVEL', 'Travel', 'business', NULL, 'none', false, true, 'exempt') RETURNING code$q$) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', code, coalesce(block_journeys::text, '-'), block_years, block_start, pay_unused::text), ',' ORDER BY code) FROM claim_types WHERE tenant_id = :A),
  'LTA - 4 2026 false,TRAVEL - 4 2026 false', 'no block and no payout until the adviser sets them');

-- The settings holder sets them; payroll does not.
\set upd '$q$WITH u AS (UPDATE claim_types SET %s WHERE code = %L RETURNING 1) SELECT count(*)::text FROM u$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:upd, 'block_journeys = 2', 'LTA')), '0', 'payroll sets no block');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'block_journeys = 2, pay_unused = true', 'LTA')), '1', 'the settings holder sets two journeys a block and the payout');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'pay_unused = true', 'TRAVEL')), 'error 23514', 'no payout on a business type');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'block_journeys = 0', 'LTA')), 'error 23514', 'a block allows at least one journey');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'block_years = 11', 'LTA')), 'error 23514', 'and lasts at most ten years');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'limit_period = ''month'', limit_amount = 2500', 'LTA')), 'error 23514', 'the payout needs a yearly limit');
SELECT pg_temp.assert_eq((SELECT (value->'claim_types'->0->>'block_journeys') || ' ' || (value->'claim_types'->0->>'pay_unused') FROM policy_setting_versions
                           WHERE tenant_id = :A AND area = 'claims' ORDER BY version DESC LIMIT 1), '2 true', 'the change is a version of the claims area');
