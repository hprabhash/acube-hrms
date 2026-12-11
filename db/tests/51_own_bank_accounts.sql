-- S6c migration 00021 (IMP-063): a person reads their own bank accounts and nobody else's,
-- with no bank permission; writes still need employees.bank.manage. Red first: before 00021
-- the own accounts are hidden. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set other '''00000000-0000-7000-8000-000000000d77'''

-- Asha A (user a1) is linked to employee a5 by the fixtures; a colleague has an account too.
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES
  (:other, :A, 'ATS-000093', 'Some', 'Colleague', '2026-01-01');
INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary) VALUES
  (:A, '00000000-0000-7000-8000-0000000000a5', 'Asha A', '\x00', '1111', 'HDFC0001234', true),
  (:A, :other, 'Some Colleague', '\x00', '2222', 'HDFC0001234', true);

CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    IF tok <> 'unbound' THEN
      PERFORM app.bind_session(tok);
    END IF;
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;

-- The fixture session of Asha A is repeat('a', 64); she holds no bank permission.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64),
  $q$SELECT coalesce(string_agg(account_number_last4, ',' ORDER BY account_number_last4), '') FROM employee_bank_accounts$q$),
  '1111', 'a person sees their own account, not a colleague''s');
SELECT pg_temp.assert_eq(pg_temp.value_as('unbound',
  $q$SELECT coalesce(string_agg(account_number_last4, ','), '') FROM employee_bank_accounts$q$), '', 'unbound sees nothing');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(
  $q$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
     VALUES (%L, '00000000-0000-7000-8000-0000000000a5', 'Asha A', '\x00', '3333', 'ICIC0000001') RETURNING account_number_last4$q$, :A)),
  'error 42501', 'a person cannot add their own account');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64),
  $q$WITH u AS (UPDATE employee_bank_accounts SET is_primary = false RETURNING 1) SELECT count(*)::text FROM u$q$),
  '0', 'nor change one');
