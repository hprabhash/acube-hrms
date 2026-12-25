#!/usr/bin/env bash
# Database tests against the local PostgreSQL 19 (docs/development/LOCAL_DATABASE.md).
# Recreates the acube_test database, applies migrations up, down and up again,
# then runs every db/tests/[0-9]*.sql file in its own throwaway copy of the
# migrated database (acube_test_run) with the synthetic fixtures committed, so a
# test can bind a session in a fresh transaction exactly as the application must
# (design section 7). Then runs the two-connection and concurrency checks.
# Every destructive step is behind db/scripts/test-db-guard.sh.
# ACUBE_MIGRATE_TO=<version> stops at that migration (test-first evidence runs).
# Synthetic data only.
set -euo pipefail
cd "$(dirname "$0")/../.."

PG_BIN="${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}"
HOST="${PGHOST:-localhost}"; PORT="${PGPORT:-54329}"; SUPER="${PGUSER:-postgres}"
DB="${ACUBE_TEST_DB:-acube_test}"
RUN_DB="${DB}_run"
TARGET="${ACUBE_MIGRATE_TO:-}"
GOOSE_VERSION="v3.30.2"
PSQL=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$HOST" -p "$PORT" -U "$SUPER")
goose() { go run "github.com/pressly/goose/v3/cmd/goose@$GOOSE_VERSION" -dir db/migrations postgres \
  "host=$HOST port=$PORT user=$SUPER dbname=$DB sslmode=disable options='-c role=acube_owner'" "$@"; }
migrate_up() { if [ -n "$TARGET" ]; then goose up-to "$TARGET"; else goose up; fi; }

. db/scripts/test-db-guard.sh
guard_test_database "$DB"
guard_test_database "$RUN_DB"

# A fresh copy of the migrated database with the fixtures committed.
fresh_run_db() {
  "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $RUN_DB WITH (FORCE)" -c "CREATE DATABASE $RUN_DB TEMPLATE $DB OWNER acube_owner"
  # Database-level privileges are not copied from a template.
  "${PSQL[@]}" -d "$RUN_DB" -f db/bootstrap/database.sql >/dev/null
  "${PSQL[@]}" -d "$RUN_DB" -f db/tests/_fixtures.sql >/dev/null
}

echo "== recreate $DB"
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)"
"${PSQL[@]}" -d postgres -f db/bootstrap/roles.sql
"${PSQL[@]}" -d postgres -c "CREATE DATABASE $DB OWNER acube_owner"
"${PSQL[@]}" -d "$DB" -f db/bootstrap/database.sql >/dev/null

bash db/scripts/check-down-guards.sh
echo "== migrations: up, down to zero, up"
migrate_up >/dev/null 2>&1 || { migrate_up; exit 1; }
goose reset >/dev/null 2>&1 || { goose reset; exit 1; }
leftover=$("${PSQL[@]}" -d "$DB" -Atc "SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname <> 'goose_db_version' AND c.relname NOT LIKE 'goose_db_version%') + (SELECT count(*) FROM pg_namespace WHERE nspname IN ('app', 'ext', 'river')) + (SELECT count(*) FROM pg_extension WHERE extname IN ('btree_gist', 'pgcrypto'))")
[ "$leftover" = 0 ] || { echo "FAIL down migrations left $leftover objects behind"; exit 1; }
echo "PASS down migrations remove every object"
# The 00008 teardown guard refuses a database without an approved test name. Its DO block
# only raises, so running it against the maintenance database "postgres" changes nothing.
for mig in db/migrations/00008_tenant_binding_credentials.sql db/migrations/00009_delegation_approval.sql db/migrations/00010_rate_limit_counters.sql db/migrations/00011_rate_limit_peek.sql db/migrations/00012_background_jobs.sql db/migrations/00013_two_step_context.sql db/migrations/00014_credential_context.sql db/migrations/00015_password_reset_context.sql; do
  v=$(basename "$mig" | cut -c1-5)
  down_guard=$(awk '/^-- \+goose Down/{d=1} d&&/^-- \+goose StatementBegin/{p=1;next} p&&/^-- \+goose StatementEnd/{exit} p' "$mig")
  [ -n "$down_guard" ] || { echo "FAIL could not read the $v Down guard"; exit 1; }
  if down_out=$(printf '%s\n' "$down_guard" | "${PSQL[@]}" -d postgres 2>&1); then
    echo "FAIL the $v Down guard ran on database postgres"; exit 1
  fi
  printf '%s\n' "$down_out" | grep -q "local test teardown only" \
    || { echo "FAIL the $v Down guard refused for the wrong reason: $down_out"; exit 1; }
  echo "PASS $v Down refuses a non-test database"
done
migrate_up >/dev/null 2>&1 || { migrate_up; exit 1; }
echo "migrated to version $(goose version 2>&1 | grep -o '[0-9]*$')"

failed=0
for t in db/tests/[0-9]*.sql; do
  fresh_run_db
  if cat db/tests/_helpers.sql "$t" | "${PSQL[@]}" -d "$RUN_DB" >/dev/null 2>"$t.err"; then
    echo "PASS $t"; rm -f "$t.err"
  else
    echo "FAIL $t"; sed 's/^/     /' "$t.err" | head -5; rm -f "$t.err"; failed=1
  fi
done

# Two connections (P7, P19): run only once the binding migration is present.
if [ -z "$TARGET" ] || [ "$TARGET" -ge 8 ]; then
  echo "== two connections"
  fresh_run_db
  if PSQL_BIN="$PG_BIN/psql" db/tests/two-connection.sh "$RUN_DB"; then echo "PASS two-connection checks"; else echo "FAIL two-connection checks"; failed=1; fi
fi

echo "== concurrency: 100 parallel employee creations in one tenant, each through a bound session"
fresh_run_db
CTOKEN=cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc
"${PSQL[@]}" -d "$RUN_DB" <<SQL
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-0000000000cc', 'Concurrency', 'concurrency', 'CON', 'active', 'Asia/Kolkata');
INSERT INTO organization_settings (tenant_id) VALUES ('00000000-0000-7000-8000-0000000000cc');
INSERT INTO employee_id_sequences (tenant_id) VALUES ('00000000-0000-7000-8000-0000000000cc');
INSERT INTO users (id, tenant_id, email, display_name, status)
  VALUES ('00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-0000000000cc', 'c@concurrency.example', 'C', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
  VALUES ('00000000-0000-7000-8000-0000000000cc', '00000000-0000-7000-8000-0000000000c1',
          sha256(convert_to('$CTOKEN', 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- G1-1: employees are created only through app.app_create_employee, by a user holding
-- employees.records.manage for the branch.
INSERT INTO branches (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-0000000000c2', '00000000-0000-7000-8000-0000000000cc', 'HQ', 'HQ');
INSERT INTO departments (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-0000000000c3', '00000000-0000-7000-8000-0000000000cc', 'Operations');
INSERT INTO designations (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-0000000000c4', '00000000-0000-7000-8000-0000000000cc', 'Associate');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-0000000000c7', '00000000-0000-7000-8000-0000000000cc', 'hr', 'HR', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES ('00000000-0000-7000-8000-0000000000cc', '00000000-0000-7000-8000-0000000000c7', 'employees.records.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES ('00000000-0000-7000-8000-0000000000cc', '00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-0000000000c7', true, '00000000-0000-7000-8000-0000000000c1');
SQL
CERR=$(mktemp)
for i in $(seq 1 100); do
  PGOPTIONS="-c role=acube_app" "${PSQL[@]}" -d "$RUN_DB" \
    -c "BEGIN" -c "SELECT 1 FROM app.bind_session('$CTOKEN')"     -c "SELECT employee_code FROM app.app_create_employee('Load', NULL, 'Test $i', NULL, NULL, NULL, NULL, '2026-04-01', 'active', '00000000-0000-7000-8000-0000000000c2', '00000000-0000-7000-8000-0000000000c3', '00000000-0000-7000-8000-0000000000c4', NULL)"     -c "COMMIT" >/dev/null 2>>"$CERR" &
done
wait
[ -s "$CERR" ] && { echo "     $(grep -c ERROR "$CERR") connection errors, first:"; grep -m1 -A1 ERROR "$CERR" | sed 's/^/     /'; }
rm -f "$CERR"
result=$("${PSQL[@]}" -d "$RUN_DB" -Atc "SELECT count(*) || ' ' || count(DISTINCT employee_code) || ' ' || min(employee_code) || ' ' || max(employee_code) FROM employees WHERE tenant_id = '00000000-0000-7000-8000-0000000000cc'")
if [ "$result" = "100 100 CON-000001 CON-000100" ]; then echo "PASS concurrency ($result)"; else echo "FAIL concurrency ($result)"; failed=1; fi
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $RUN_DB WITH (FORCE)"

[ "$failed" = 0 ] && echo "ALL DATABASE TESTS PASSED" || { echo "DATABASE TESTS FAILED"; exit 1; }
