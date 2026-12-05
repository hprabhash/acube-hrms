#!/usr/bin/env bash
# Database tests against the local PostgreSQL 19 (docs/development/LOCAL_DATABASE.md).
# Recreates the acube_test database, applies migrations up, down and up again,
# runs every db/tests/[0-9]*.sql file in a rolled-back transaction, then runs a
# concurrency check on employee ID generation. Synthetic data only.
set -euo pipefail
cd "$(dirname "$0")/../.."

PG_BIN="${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}"
HOST="${PGHOST:-localhost}"; PORT="${PGPORT:-54329}"; SUPER="${PGUSER:-postgres}"
DB="${ACUBE_TEST_DB:-acube_test}"
GOOSE_VERSION="v3.30.2"
PSQL=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$HOST" -p "$PORT" -U "$SUPER")
goose() { go run "github.com/pressly/goose/v3/cmd/goose@$GOOSE_VERSION" -dir db/migrations postgres \
  "host=$HOST port=$PORT user=$SUPER dbname=$DB sslmode=disable options='-c role=acube_owner'" "$@"; }

echo "== recreate $DB"
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)"
"${PSQL[@]}" -d postgres -f db/bootstrap/roles.sql
"${PSQL[@]}" -d postgres -c "CREATE DATABASE $DB OWNER acube_owner"
"${PSQL[@]}" -d "$DB" -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO acube_owner; GRANT USAGE ON SCHEMA public TO acube_app, acube_platform"

echo "== migrations: up, down to zero, up"
goose up >/dev/null 2>&1 || { goose up; exit 1; }
goose reset >/dev/null 2>&1 || { goose reset; exit 1; }
leftover=$("${PSQL[@]}" -d "$DB" -Atc "SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname <> 'goose_db_version' AND c.relname NOT LIKE 'goose_db_version%') + (SELECT count(*) FROM pg_namespace WHERE nspname = 'app') + (SELECT count(*) FROM pg_extension WHERE extname = 'btree_gist')")
[ "$leftover" = 0 ] || { echo "FAIL down migrations left $leftover objects behind"; exit 1; }
echo "PASS down migrations remove every object"
goose up >/dev/null 2>&1 || { goose up; exit 1; }
echo "migrated to version $(goose version 2>&1 | grep -o '[0-9]*$')"

failed=0
for t in db/tests/[0-9]*.sql; do
  if { echo "BEGIN;"; cat db/tests/_helpers.sql "$t"; echo "ROLLBACK;"; } | "${PSQL[@]}" -d "$DB" >/dev/null 2>"$t.err"; then
    echo "PASS $t"; rm -f "$t.err"
  else
    echo "FAIL $t"; sed 's/^/     /' "$t.err" | head -5; rm -f "$t.err"; failed=1
  fi
done

echo "== concurrency: 100 parallel employee IDs in one tenant"
"${PSQL[@]}" -d "$DB" <<'SQL'
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-0000000000cc', 'Concurrency', 'concurrency', 'CON', 'active', 'Asia/Kolkata');
INSERT INTO employee_id_sequences (tenant_id) VALUES ('00000000-0000-7000-8000-0000000000cc');
CREATE TABLE concurrency_codes (code text);
GRANT INSERT ON concurrency_codes TO acube_app;
SQL
for i in $(seq 1 100); do
  PGOPTIONS="-c role=acube_app -c app.tenant_id=00000000-0000-7000-8000-0000000000cc" \
    "${PSQL[@]}" -d "$DB" -c "INSERT INTO concurrency_codes SELECT app.next_employee_code()" &
done
wait
result=$("${PSQL[@]}" -d "$DB" -Atc "SELECT count(*) || ' ' || count(DISTINCT code) || ' ' || min(code) || ' ' || max(code) FROM concurrency_codes")
"${PSQL[@]}" -d "$DB" -c "DROP TABLE concurrency_codes; DELETE FROM employee_id_sequences WHERE tenant_id = '00000000-0000-7000-8000-0000000000cc'; DELETE FROM tenants WHERE id = '00000000-0000-7000-8000-0000000000cc'"
if [ "$result" = "100 100 CON-000001 CON-000100" ]; then echo "PASS concurrency ($result)"; else echo "FAIL concurrency ($result)"; failed=1; fi

[ "$failed" = 0 ] && echo "ALL DATABASE TESTS PASSED" || { echo "DATABASE TESTS FAILED"; exit 1; }
