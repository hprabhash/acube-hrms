-- Migration 00240 (NFR-008; IMP-386): people's names sort the same in every environment, by the
-- ICU root collation: case and accents do not split the alphabet ("arjun" with "Arun", "Éva" before
-- "Zara"), and Tamil names follow the Tamil alphabet after the Latin ones. Before 00240 the names
-- took the database's default collation, which locally sorted by byte ("Zara" before "arjun").
-- Red first. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
SELECT :A, 'ATS-0007' || lpad(i::text, 2, '0'), n, 'N', '2025-01-06', 'active'
  FROM unnest(ARRAY['Zara', 'கவிதா', 'arjun', 'இளங்கோ', 'Éva', 'அருண்', 'Arun', 'ஆனந்த்']) WITH ORDINALITY AS v (n, i);

SELECT pg_temp.assert_eq(
  (SELECT string_agg(first_name, ' | ' ORDER BY first_name, id) FROM employees WHERE employee_code LIKE 'ATS-0007__' AND last_name = 'N'),
  'arjun | Arun | Éva | Zara | அருண் | ஆனந்த் | இளங்கோ | கவிதா',
  'names sort by the alphabet, whatever the case or accent, Latin then Tamil');

SELECT pg_temp.assert_eq(
  (SELECT string_agg(table_name || '.' || column_name || '=' || coalesce(collation_name, 'default'), ', ' ORDER BY table_name, column_name)
     FROM information_schema.columns
    WHERE table_schema = 'public' AND (table_name, column_name) IN (('employees', 'first_name'), ('employees', 'middle_name'), ('employees', 'last_name'),
          ('employees', 'preferred_name'), ('users', 'display_name'), ('employee_family_members', 'full_name'))),
  'employee_family_members.full_name=und-x-icu, employees.first_name=und-x-icu, employees.last_name=und-x-icu, employees.middle_name=und-x-icu, employees.preferred_name=und-x-icu, users.display_name=und-x-icu',
  'every person-name column has the ICU collation');

-- A name still equals only itself: the collation is deterministic.
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM employees WHERE first_name = 'arjun' AND employee_code LIKE 'ATS-0007__'), 1, 'arjun is not Arun');
