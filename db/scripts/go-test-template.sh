#!/usr/bin/env bash
# Builds acube_test_go_template on the local PostgreSQL 19 cluster for the Go
# integration harness (apps/api/internal/testdb): roles, database privileges,
# every migration up, and the committed synthetic fixtures. Each Go test copies
# it into its own acube_test_go_<random> database and drops that copy afterwards.
# Rebuild after any migration or fixture change. Synthetic data only.
# Every destructive step is behind db/scripts/test-db-guard.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."

PG_BIN="${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}"
HOST="${PGHOST:-localhost}"; PORT="${PGPORT:-54329}"; SUPER="${PGUSER:-postgres}"
DB="${ACUBE_GO_TEST_TEMPLATE:-acube_test_go_template}"
GOOSE_VERSION="v3.30.2"
PSQL=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$HOST" -p "$PORT" -U "$SUPER")

[[ "$DB" =~ ^acube_test_go_[a-z0-9_]+$ ]] || { echo "REFUSED: '$DB' is not an acube_test_go_* name" >&2; exit 3; }
. db/scripts/test-db-guard.sh
guard_test_database "$DB"

echo "== recreate $DB"
if [ "$("${PSQL[@]}" -d postgres -Atc "SELECT count(*) FROM pg_database WHERE datname = '$DB'")" = 1 ]; then
  "${PSQL[@]}" -d postgres -c "ALTER DATABASE $DB IS_TEMPLATE false"
fi
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)"
"${PSQL[@]}" -d postgres -f db/bootstrap/roles.sql
"${PSQL[@]}" -d postgres -c "CREATE DATABASE $DB OWNER acube_owner"
"${PSQL[@]}" -d "$DB" -f db/bootstrap/database.sql >/dev/null
echo "== migrations up"
go run "github.com/pressly/goose/v3/cmd/goose@$GOOSE_VERSION" -dir db/migrations postgres \
  "host=$HOST port=$PORT user=$SUPER dbname=$DB sslmode=disable options='-c role=acube_owner'" up >/dev/null 2>&1
echo "== fixtures"
"${PSQL[@]}" -d "$DB" -f db/tests/_fixtures.sql >/dev/null
# A template must have no other sessions while it is copied; mark it as one.
"${PSQL[@]}" -d postgres -c "ALTER DATABASE $DB IS_TEMPLATE true"
echo "PASS $DB ready (version $("${PSQL[@]}" -d "$DB" -Atc 'SELECT max(version_id) FROM goose_db_version'))"
