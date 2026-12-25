#!/usr/bin/env bash
# Regenerates docs/database/DATA_DICTIONARY.md from the PostgreSQL catalog.
# Run db/scripts/test.sh first so acube_test holds the latest migrations.
#   --check  regenerate into a temporary file and fail if the committed one differs.
# Each extract is one JSON document (json_agg), so multi-line values such as CHECK
# expressions and comments survive; data_dictionary.py turns them into Markdown.
set -euo pipefail
cd "$(dirname "$0")/../.."
PG_BIN="${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}"
DB="${ACUBE_TEST_DB:-acube_test}"
# The first interpreter that runs (on Windows, python3 may be the Store stub).
PY="${PYTHON:-}"
if [ -z "$PY" ]; then for c in python3 python; do "$c" -c "" >/dev/null 2>&1 && { PY=$c; break; }; done; fi
[ -n "$PY" ] || { echo "FAIL no Python interpreter found (set PYTHON)"; exit 1; }
OUT=docs/database/DATA_DICTIONARY.md
CHECK=docs/database/.data-dictionary-check.md
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp" "$CHECK"' EXIT
export PGCLIENTENCODING=UTF8
q() { "$PG_BIN/psql" -X -q -A -t -v ON_ERROR_STOP=1 -h "${PGHOST:-localhost}" -p "${PGPORT:-54329}" -U "${PGUSER:-postgres}" -d "$DB" -c "$1"; }
pub="n.nspname = 'public' AND c.relname <> 'goose_db_version'"

q "SELECT max(version_id) FROM goose_db_version WHERE is_applied" > "$tmp/version.txt"
q "SELECT json_agg(json_build_object('name', c.relname, 'comment', obj_description(c.oid, 'pg_class'),
          'rls', c.relrowsecurity, 'force_rls', c.relforcerowsecurity) ORDER BY c.relname)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND $pub" > "$tmp/tables.json"
q "SELECT json_agg(json_build_object('table', c.relname, 'name', a.attname, 'type', format_type(a.atttypid, a.atttypmod),
          'not_null', a.attnotnull, 'default', pg_get_expr(d.adbin, d.adrelid), 'comment', col_description(c.oid, a.attnum))
          ORDER BY c.relname, a.attnum)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE c.relkind IN ('r', 'p') AND $pub" > "$tmp/columns.json"
q "SELECT json_agg(json_build_object('table', c.relname, 'kind', con.contype, 'name', con.conname,
          'definition', pg_get_constraintdef(con.oid)) ORDER BY c.relname, position(con.contype IN 'pufxc'), con.conname)
     FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE con.contype IN ('p', 'u', 'f', 'x', 'c') AND $pub" > "$tmp/constraints.json"
q "SELECT json_agg(json_build_object('table', c.relname, 'name', i.relname,
          'definition', regexp_replace(pg_get_indexdef(i.oid), '^.* USING ', '')) ORDER BY c.relname, i.relname)
     FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class c ON c.oid = x.indrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE $pub AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.oid)" > "$tmp/indexes.json"
q "SELECT json_agg(json_build_object('table', tablename, 'name', policyname, 'mode', permissive, 'command', cmd,
          'roles', array_to_string(roles, ', '), 'using', qual, 'with_check', with_check) ORDER BY tablename, policyname)
     FROM pg_policies WHERE schemaname = 'public'" > "$tmp/policies.json"
q "SELECT json_agg(json_build_object('table', c.relname, 'name', t.tgname,
          'definition', regexp_replace(pg_get_triggerdef(t.oid), '^CREATE (CONSTRAINT )?TRIGGER \S+ ', '')) ORDER BY c.relname, t.tgname)
     FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND $pub" > "$tmp/triggers.json"
q "SELECT json_agg(json_build_object('table', table_name, 'grantee', grantee, 'privileges', privileges) ORDER BY table_name, grantee, privileges)
     FROM (SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
             FROM information_schema.role_table_grants
            WHERE table_schema = 'public' AND table_name <> 'goose_db_version' AND grantee NOT IN ('postgres', 'PUBLIC')
            GROUP BY 1, 2
           UNION ALL
           SELECT table_name, grantee, string_agg(privilege_type || ' (' || cols || ')', ', ' ORDER BY privilege_type)
             FROM (SELECT cp.table_name, cp.grantee, cp.privilege_type,
                          string_agg(cp.column_name, ', ' ORDER BY cp.column_name) AS cols
                     FROM information_schema.column_privileges cp
                    WHERE cp.table_schema = 'public' AND cp.table_name <> 'goose_db_version' AND cp.grantee NOT IN ('postgres', 'PUBLIC')
                      AND NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants tg
                                       WHERE tg.table_schema = 'public' AND tg.table_name = cp.table_name
                                         AND tg.grantee = cp.grantee AND tg.privilege_type = cp.privilege_type)
                    GROUP BY 1, 2, 3) c
            GROUP BY 1, 2) g" > "$tmp/grants.json"
q "SELECT json_agg(json_build_object('name', p.proname, 'args', pg_get_function_identity_arguments(p.oid),
          'returns', pg_get_function_result(p.oid), 'definer', p.prosecdef, 'comment', obj_description(p.oid, 'pg_proc'),
          'execute', (SELECT string_agg(r.rolname, ', ' ORDER BY r.rolname) FROM aclexplode(p.proacl) a
                        JOIN pg_roles r ON r.oid = a.grantee WHERE a.privilege_type = 'EXECUTE' AND r.rolname <> 'postgres'))
          ORDER BY p.proname, pg_get_function_identity_arguments(p.oid))
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND p.prokind = 'f'" > "$tmp/functions.json"

target="$OUT"; [ "${1:-}" = "--check" ] && target="$CHECK"
"$PY" db/scripts/data_dictionary.py "$tmp" "$target"
pnpm exec prettier --write "$target" >/dev/null
if [ "${1:-}" = "--check" ]; then
  if diff -q "$OUT" "$target" >/dev/null; then echo "PASS data dictionary is current"
  else echo "FAIL $OUT is stale: run db/scripts/generate-data-dictionary.sh"; exit 1; fi
fi
