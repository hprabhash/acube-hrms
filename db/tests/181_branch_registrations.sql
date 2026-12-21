-- Migration 00161 (Z-28b; owner decision D-28 (4); KL-149): PT, LWF and Shops Act registrations may be
-- recorded per branch. They are a jsonb column of the company's legal details, so they are versioned,
-- locked and snapshotted with the rest (a payroll run's payslips keep the registrations of its
-- approval). Red first: before 00161 the column does not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT pg_temp.assert_eq((SELECT branch_registrations FROM organization_legal_details WHERE tenant_id = :A), '{}'::jsonb, 'none by default');

-- A well-formed value: branch ids to their registrations, each null or within the envelope.
UPDATE organization_legal_details SET branch_registrations =
  '{"00000000-0000-7000-8000-0000000000a2": {"pt_registration": "PTEC/BLR/000123", "lwf_registration": null, "shops_act_registration": "SE-12"}}'
 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq((SELECT branch_registrations #>> '{00000000-0000-7000-8000-0000000000a2,pt_registration}' FROM organization_legal_details WHERE tenant_id = :A),
  'PTEC/BLR/000123', 'a branch''s PT registration');

-- The versioned snapshot carries it (app.policy_setting_snapshot takes the whole row).
SELECT pg_temp.assert_eq((SELECT app.policy_setting_snapshot(:A, 'legal_details') ? 'branch_registrations'), true, 'the version snapshot carries it');

-- Malformed values are refused by the CHECK.
DO $$
DECLARE
  bad jsonb;
  ok boolean;
BEGIN
  FOREACH bad IN ARRAY ARRAY[
    '[]'::jsonb,
    '{"not-a-uuid": {"pt_registration": "PT1"}}',
    '{"00000000-0000-7000-8000-0000000000a2": "PT1"}',
    '{"00000000-0000-7000-8000-0000000000a2": {"gstin": "X"}}',
    '{"00000000-0000-7000-8000-0000000000a2": {"pt_registration": "pt 1"}}',
    '{"00000000-0000-7000-8000-0000000000a2": {"pt_registration": 12}}',
    '{"00000000-0000-7000-8000-0000000000a2": {"pt_registration": "-PT"}}'
  ] LOOP
    ok := false;
    BEGIN
      UPDATE organization_legal_details SET branch_registrations = bad WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
    EXCEPTION WHEN check_violation THEN ok := true;
    END;
    IF NOT ok THEN
      RAISE EXCEPTION 'ASSERTION FAILED: % was accepted', bad;
    END IF;
  END LOOP;
END
$$;

-- The app may update the column (the API checks the branches exist and the formats in force).
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'organization_legal_details', 'branch_registrations', 'UPDATE'), true, 'the app may set it');
