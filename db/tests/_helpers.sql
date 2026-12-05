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

