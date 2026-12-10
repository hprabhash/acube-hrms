-- Assertion helpers for database tests. Loaded by db/scripts/test.sh into each
-- test session as temporary functions.

CREATE FUNCTION pg_temp.assert_true(condition boolean, message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF condition IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'ASSERTION FAILED: %', message;
  END IF;
END
$$;

CREATE FUNCTION pg_temp.assert_eq(actual anyelement, expected anyelement, message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'ASSERTION FAILED: % (expected %, got %)', message, expected, actual;
  END IF;
END
$$;

-- Runs a statement that must fail with the given SQLSTATE.
CREATE FUNCTION pg_temp.assert_fails(statement text, expected_sqlstate text, message text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  got text;
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    got := SQLSTATE;
  END;
  IF got IS NULL THEN
    RAISE EXCEPTION 'ASSERTION FAILED: % (statement succeeded, expected SQLSTATE %)', message, expected_sqlstate;
  ELSIF got <> expected_sqlstate THEN
    RAISE EXCEPTION 'ASSERTION FAILED: % (expected SQLSTATE %, got %)', message, expected_sqlstate, got;
  END IF;
END
$$;


-- An attack is blocked if the statement fails or changes no row.
CREATE FUNCTION pg_temp.assert_blocked(statement text, message text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  BEGIN
    EXECUTE statement;
    GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    -- Only a privilege or row-level-security refusal (42501) counts as blocked. Any other
    -- error (a constraint, a typo) propagates and fails the test instead of passing it.
    RETURN;
  END;
  IF n > 0 THEN
    RAISE EXCEPTION 'ASSERTION FAILED: % (statement changed % rows)', message, n;
  END IF;
END
$$;

-- Runs one data-changing statement and returns the number of rows it changed.
CREATE FUNCTION pg_temp.rows(statement text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE statement;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
