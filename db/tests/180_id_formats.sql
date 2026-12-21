-- Migration 00160 (Z-28a2; owner decision D-28 (3); KL-149): the registration number formats are the
-- statutory rule family id_formats, seeded with the provisional shapes from public examples, and a
-- company may add a version of it like any other family. The legal details' five registration columns
-- keep a safe envelope only. Red first: before 00160 the family name is refused. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

-- The default is seeded, with each of the five patterns.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.statutory_rule_defaults WHERE family = 'id_formats'), 1::bigint, 'one default version of id_formats');
SELECT pg_temp.assert_eq((SELECT string_agg(k, ',' ORDER BY k) FROM app.statutory_rule_defaults d, jsonb_object_keys(d.rule) k WHERE d.family = 'id_formats'),
  'epf,esi,lwf,pt,shops', 'its five patterns');
SELECT pg_temp.assert_eq((SELECT rule->>'esi' FROM app.statutory_rule_defaults WHERE family = 'id_formats'), '^[0-9]{17}$', 'the ESI shape of 00083');

-- A company version of the family is allowed (the adviser's own, through the API in practice).
INSERT INTO statutory_rule_versions (tenant_id, family, effective_from, rule, source_ref, tag, reason, created_by)
SELECT :A, 'id_formats', '2026-12-21', '{"epf": "^[A-Z]{5}[0-9]{7,10}$", "esi": "^[0-9]{17}$", "pt": "^[A-Z0-9/-]{3,30}$", "lwf": "^[A-Z0-9/-]{3,30}$", "shops": "^[A-Z0-9/-]{3,30}$"}',
       'Adviser test', 'P', 'test', u.id FROM users u WHERE u.tenant_id = :A LIMIT 1;
SELECT pg_temp.assert_eq((SELECT count(*) FROM statutory_rule_versions WHERE tenant_id = :A AND family = 'id_formats'), 1::bigint, 'a company version of id_formats');

-- The legal details keep the envelope: the shape is the API's to check.
UPDATE organization_legal_details SET esi_employer_code = '5300012345' WHERE tenant_id = :A;
SELECT pg_temp.assert_eq((SELECT esi_employer_code FROM organization_legal_details WHERE tenant_id = :A), '5300012345', 'a 10-digit ESI code fits the envelope');
DO $$
BEGIN
  UPDATE organization_legal_details SET esi_employer_code = 'ab 12' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
  RAISE EXCEPTION 'ASSERTION FAILED: lower case and a space fit the envelope';
EXCEPTION WHEN check_violation THEN NULL;
END
$$;
