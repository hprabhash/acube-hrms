#!/usr/bin/env bash
# Regenerates docs/database/DATA_DICTIONARY.md from the PostgreSQL catalog.
# Run db/scripts/test.sh first so acube_test holds the latest migrations.
set -euo pipefail
cd "$(dirname "$0")/../.."
PG_BIN="${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}"
DB="${ACUBE_TEST_DB:-acube_test}"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
q() { "$PG_BIN/psql" -X -q -A -F $'\t' -t -h "${PGHOST:-localhost}" -p "${PGPORT:-54329}" -U "${PGUSER:-postgres}" -d "$DB" -c "$1"; }
q "SELECT c.relname, coalesce(obj_description(c.oid,'pg_class'),''), c.relrowsecurity, a.attnum, a.attname,
          format_type(a.atttypid,a.atttypmod), a.attnotnull, coalesce(pg_get_expr(d.adbin,d.adrelid),'')
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public'
     JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
     LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE c.relkind='r' AND c.relname<>'goose_db_version' ORDER BY c.relname, a.attnum" > "$tmp/cols.tsv"
q "SELECT c.relname, con.contype, pg_get_constraintdef(con.oid) FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public'
    WHERE c.relname<>'goose_db_version' AND con.contype IN ('u','f','x','c') ORDER BY c.relname, con.contype, 3" > "$tmp/cons.tsv"
q "SELECT tablename, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename<>'goose_db_version'
      AND indexname NOT IN (SELECT conname FROM pg_constraint) ORDER BY 1,2" > "$tmp/idx.tsv"
python db/scripts/data_dictionary.py "$tmp" docs/database/DATA_DICTIONARY.md
pnpm exec prettier --write docs/database/DATA_DICTIONARY.md >/dev/null
