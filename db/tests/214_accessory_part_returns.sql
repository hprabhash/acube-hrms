-- Migration 00196 (Z-37e; KL-145): partial accessory returns.
--   Part of an issue may come back while the rest stays with the person: accessory_part_returns
--   records how many came back on a day and how (returned, damaged or lost; loss or damage with a
--   note, as for a full return). Fewer than the person still holds: the last of them comes back by
--   closing the issue as before, which now puts back only those still held. Usable ones go back in
--   stock; nothing is ever deducted from pay. Parts are added, never changed or removed.
-- Red first: before 00196 there are no part returns. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uIT '''00000000-0000-7000-8000-0000000025a1'''
\set item '''00000000-0000-7000-8000-0000000025c1'''
\set issue '''00000000-0000-7000-8000-0000000025c2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uIT, :A, 'pr-it@tenant-a.example', 'Ivan IT', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000025d1', :A, 'pr_it_test', 'IT test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000025d1', 'assets.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000025f1', :A, :uIT, '00000000-0000-7000-8000-0000000025d1', true, :uIT);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uIT, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO accessory_items (id, tenant_id, category_id, name, in_stock) VALUES
  (:item, :A, (SELECT id FROM accessory_categories WHERE tenant_id = :A AND name = 'Charger'), 'USB-C charger 65 W', 10);
INSERT INTO accessory_assignments (id, tenant_id, item_id, employee_id, quantity, issued_on) VALUES
  (:issue, :A, :item, :asha, 5, '2026-12-01');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat(tok, 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.part(q int, day text, outcome text, note text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_app('1', format($q$INSERT INTO accessory_part_returns (tenant_id, assignment_id, quantity, returned_on, outcome, note)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000025c2', %s, %L, %L, %L) RETURNING 'ok'$q$, q, day, outcome, note))
$$;
CREATE FUNCTION pg_temp.stock() RETURNS text LANGUAGE sql AS $$
  SELECT in_stock::text FROM accessory_items WHERE id = '00000000-0000-7000-8000-0000000025c1'
$$;

SELECT pg_temp.assert_eq(pg_temp.stock(), '5', 'issuing five took them from stock');
SELECT pg_temp.assert_eq(pg_temp.part(2, '2026-12-05', 'returned', NULL), 'ok', 'two come back');
SELECT pg_temp.assert_eq(pg_temp.stock(), '7', 'and go back in stock');
SELECT pg_temp.assert_eq(pg_temp.part(1, '2026-12-06', 'lost', NULL), 'error 23514', 'a loss needs a note');
SELECT pg_temp.assert_eq(pg_temp.part(1, '2026-12-06', 'lost', 'Left on a train'), 'ok', 'one is lost, with a note');
SELECT pg_temp.assert_eq(pg_temp.stock(), '7', 'which does not come back in stock');
SELECT pg_temp.assert_eq(pg_temp.part(2, '2026-12-07', 'returned', NULL), 'error 23514', 'a part is fewer than she still holds: the last ones close the issue');
SELECT pg_temp.assert_eq(pg_temp.part(1, '2026-11-30', 'returned', NULL), 'error 23514', 'not before the issue');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'WITH u AS (UPDATE accessory_part_returns SET quantity = 1 RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'a part is never changed');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'WITH u AS (DELETE FROM accessory_part_returns RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'nor removed');
SELECT pg_temp.assert_eq(pg_temp.as_app('a', 'SELECT sum(quantity)::text FROM accessory_part_returns'), '3', 'Asha reads her part returns');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE accessory_assignments SET returned_on = '2026-12-05', outcome = 'returned' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :issue)), 'error 23514', 'the issue closes no earlier than its last part');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($q$WITH u AS (UPDATE accessory_assignments SET returned_on = '2026-12-08', outcome = 'returned' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :issue)), '1', 'the last two come back, closing the issue');
SELECT pg_temp.assert_eq(pg_temp.stock(), '9', 'and only those two go back in stock');
SELECT pg_temp.assert_eq(pg_temp.part(1, '2026-12-09', 'returned', NULL), 'error 23514', 'nothing comes back from a closed issue');

SELECT 'PASS 214_accessory_part_returns' AS result;
