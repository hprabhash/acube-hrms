-- Migration 00255 (NFR-004): a policy's row-independent permission checks run once per statement.
-- In no policy is app.bound_user_all_scope, app.current_user_has_permission, app.current_user_id or
-- app.bound_user_reads_declarations called anywhere but as the whole of a scalar subquery,
-- (SELECT app.f(...)), which the planner evaluates once (an InitPlan). Who reads and writes which row
-- is what every other test asserts, unchanged; an independent review compared reads and writes for
-- sixteen kinds of session before and after (docs/quality/performance/BASELINE_2026-12-25.md).
-- Red first: before 00255, 238 policies call them for every row.
\i db/tests/_assertions.sql

-- A policy's two expressions with every schema name written out, whatever the caller's search path.
CREATE FUNCTION pg_temp.policy_text(p_qual pg_node_tree, p_check pg_node_tree, p_rel oid) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$ SELECT coalesce(pg_get_expr(p_qual, p_rel), '') || ' ' || coalesce(pg_get_expr(p_check, p_rel), '') $$;
-- What is left of it once each whole scalar subquery of one of the four is taken away: "( SELECT
-- app.f('code'::text) AS f)". Any call that remains runs for every row. An argument that is not a
-- plain literal leaves the call standing, so it is flagged too: pass the code as written.
CREATE FUNCTION pg_temp.outside_subquery(p_text text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(p_text,
    '\( SELECT app\.(bound_user_all_scope|current_user_has_permission|current_user_id|bound_user_reads_declarations)\([^()]*\) AS \1\)', '', 'g')
$$;
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.relname || '.' || p.polname, ', ' ORDER BY c.relname, p.polname)
     FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
    WHERE pg_temp.outside_subquery(pg_temp.policy_text(p.polqual, p.polwithcheck, p.polrelid))
          ~ '(bound_user_all_scope|current_user_has_permission|current_user_id|bound_user_reads_declarations)\('),
  NULL, 'no policy calls a row-independent permission check for every row: write it as (SELECT app.f(...))');

-- The rule itself, on expressions as the catalog prints them (review finding: the first version
-- missed a call beside a wrapped one in a correlated subquery, a cast argument, and a search path
-- that hides the schema name).
SELECT pg_temp.assert_eq(
  (SELECT string_agg(n::text, ',' ORDER BY n)
     FROM (VALUES
       (1, '( SELECT app.bound_user_all_scope(''audit.view''::text) AS bound_user_all_scope)', false),
       (2, '(( SELECT app.current_user_id() AS current_user_id) = user_id)', false),
       (3, 'app.bound_user_all_scope(''audit.view''::text)', true),
       (4, '(( SELECT app.bound_user_all_scope(''a.b''::text) AS bound_user_all_scope) OR app.bound_user_all_scope(''c.d''::text))', true),
       (5, '(EXISTS ( SELECT app.current_user_id() AS current_user_id FROM public.o WHERE (o.x = t.x)))', true),
       (6, '( SELECT app.bound_user_all_scope((''audit.view''::character varying)::text) AS bound_user_all_scope)', true),
       (7, '( SELECT (app.current_user_has_permission(''a.b''::text) AND (x > 0)))', true),
       (8, 'bound_user_reads_declarations()', true),
       (9, '(user_id = app.current_user_id())', true)) v(n, expr, flagged)
    WHERE (pg_temp.outside_subquery(v.expr) ~ '(bound_user_all_scope|current_user_has_permission|current_user_id|bound_user_reads_declarations)\(') IS DISTINCT FROM v.flagged),
  NULL, 'the rule flags a bare call wherever it stands and passes only a whole scalar subquery');

-- The four functions are STABLE and take a permission code or nothing, which is what makes once
-- per statement the same answer as once per row.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname::text || ':' || p.provolatile::text || ':' || pg_get_function_identity_arguments(p.oid), ', ' ORDER BY p.proname)
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND p.proname IN ('bound_user_all_scope', 'current_user_has_permission', 'current_user_id', 'bound_user_reads_declarations')),
  'bound_user_all_scope:s:p_code text, bound_user_reads_declarations:s:, current_user_has_permission:s:p_code text, current_user_id:s:',
  'the wrapped checks are stable and take a permission code or nothing');

-- The planner: no row filter calls the check, and it is the output of a node of its own.
CREATE FUNCTION pg_temp.plan_of(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text := ''; l text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    FOR l IN EXECUTE 'EXPLAIN (COSTS OFF, VERBOSE) ' || query LOOP v := v || l || E'\n'; END LOOP;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
SELECT pg_temp.assert_true(pg_temp.plan_of(repeat('a', 64), 'SELECT count(*) FROM audit_events') !~ 'Filter: [^\n]*app\.bound_user_all_scope\(',
  'no row filter of the audit log calls the audit.view check');
SELECT pg_temp.assert_true(pg_temp.plan_of(repeat('a', 64), 'SELECT count(*) FROM audit_events') ~ 'Output: app\.bound_user_all_scope\(''audit\.view''::text\)',
  'it is the output of an InitPlan node of its own');
SELECT pg_temp.assert_true(pg_temp.plan_of(repeat('a', 64), 'SELECT count(*) FROM payroll_runs') !~ 'Filter: [^\n]*app\.bound_user_all_scope\(',
  'nor does a row filter of the payroll runs');
