#!/usr/bin/env bash
# Prompt 06 attack baseline: migrates a scratch database to the given version, runs
# db/security/attack-baseline.sql and prints, for each of the 15 attacks, whether it
# succeeds. Usage: run-attack-baseline.sh [7|latest] (default 7, the pre-00008 schema
# where every attack is expected to succeed; at latest every attack must be blocked,
# 11 runs the P09 attacks against the pre-P09 schema,
# and the script exits non-zero if any succeeds). Targets only the scratch database
# acube_attack_baseline on the local PostgreSQL 19 (docs/development/LOCAL_DATABASE.md),
# behind db/scripts/test-db-guard.sh, and drops it afterwards. Synthetic data only.
set -euo pipefail
cd "$(dirname "$0")/../.."

PG_BIN="${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}"
HOST="${PGHOST:-localhost}"; PORT="${PGPORT:-54329}"; SUPER="${PGUSER:-postgres}"
DB="acube_attack_baseline"
TARGET="${1:-7}"
GOOSE_VERSION="v3.30.2"
PSQL=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$HOST" -p "$PORT" -U "$SUPER")
goose() { go run "github.com/pressly/goose/v3/cmd/goose@$GOOSE_VERSION" -dir db/migrations postgres \
  "host=$HOST port=$PORT user=$SUPER dbname=$DB sslmode=disable options='-c role=acube_owner'" "$@"; }

. db/scripts/test-db-guard.sh
guard_test_database "$DB"

"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)"
"${PSQL[@]}" -d postgres -f db/bootstrap/roles.sql
"${PSQL[@]}" -d postgres -c "CREATE DATABASE $DB OWNER acube_owner"
"${PSQL[@]}" -d "$DB" -f db/bootstrap/database.sql >/dev/null
if [ "$TARGET" = latest ]; then
  goose up >/dev/null 2>&1 || { goose up; exit 1; }
else
  goose up-to "$TARGET" >/dev/null 2>&1 || { goose up-to "$TARGET"; exit 1; }
fi
VERSION=$(goose version 2>&1 | grep -o '[0-9]*$')
POST=false; [ "$VERSION" -ge 8 ] && POST=true
echo "== attack baseline at migration version $VERSION"
out=$("${PSQL[@]}" -d "$DB" -At -v post00008="$POST" -f db/security/attack-baseline.sql)
echo "$out" | grep '^ATTACK\|^CONTROL'
if echo "$out" | grep -q '^CONTROL FAILED'; then echo "== a control failed: results are not valid evidence"; "${PSQL[@]}" -d postgres -c "DROP DATABASE $DB WITH (FORCE)"; exit 2; fi
"${PSQL[@]}" -d postgres -c "DROP DATABASE $DB WITH (FORCE)"
echo "== $(echo "$out" | grep -c '^ATTACK SUCCEEDS') of $(echo "$out" | grep -c '^ATTACK') attacks succeed"
result=0
if [ "$TARGET" = latest ] && echo "$out" | grep -q '^ATTACK SUCCEEDS'; then result=1; fi

# Gate 1 corrections (G1-1, G1-6, G1R-F1, G1R-F5, G1R-F6): further attacks, on a fresh copy, at 00008 or later.
if [ "$VERSION" -ge 8 ]; then
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $DB OWNER acube_owner"
  "${PSQL[@]}" -d "$DB" -f db/bootstrap/database.sql >/dev/null
  goose up-to "$VERSION" >/dev/null 2>&1 || { goose up-to "$VERSION"; exit 1; }
  echo "== Gate 1 correction attacks at migration version $VERSION"
  g1=$("${PSQL[@]}" -d "$DB" -At -f db/security/attack-gate1.sql)
  echo "$g1" | grep '^ATTACK\|^CONTROL'
  "${PSQL[@]}" -d postgres -c "DROP DATABASE $DB WITH (FORCE)"
  if echo "$g1" | grep -q '^CONTROL FAILED'; then echo "== a control failed: results are not valid evidence"; exit 2; fi
  echo "== $(echo "$g1" | grep -c '^ATTACK SUCCEEDS') of $(echo "$g1" | grep -c '^ATTACK') Gate 1 correction attacks succeed"
  if [ "$TARGET" = latest ] && echo "$g1" | grep -q '^ATTACK SUCCEEDS'; then result=1; fi
fi

# P09 attacks (db/security/attack-p09.sql), on a fresh copy, at 00011 or later. Before 00012
# River is installed the way the pre-P09 design implies: River's own v0.51.2 migrations in schema
# river, every privilege to acube_app, which is both enqueuer and worker (db/bootstrap/roles.sql).
if [ "$VERSION" -ge 11 ]; then
  "${PSQL[@]}" -d postgres -c "CREATE DATABASE $DB OWNER acube_owner"
  "${PSQL[@]}" -d "$DB" -f db/bootstrap/database.sql >/dev/null
  goose up-to "$VERSION" >/dev/null 2>&1 || { goose up-to "$VERSION"; exit 1; }
  if [ "$VERSION" -ge 12 ]; then P09=true; WORKER=acube_worker; else
    P09=false; WORKER=acube_app
    RIVER_DIR="$(cd apps/api && go env GOMODCACHE)/github.com/riverqueue/river/riverdriver/riverpgxv5@v0.51.2/migration/main"
    [ -d "$RIVER_DIR" ] || (cd apps/api && go mod download github.com/riverqueue/river/riverdriver/riverpgxv5@v0.51.2)
    { echo "SET ROLE acube_owner; CREATE SCHEMA river;"
      for f in "$RIVER_DIR"/00[1-8]_*.up.sql; do sed 's#/\* TEMPLATE: schema \*/#river.#g' "$f"; echo ";"; done
      echo "GRANT USAGE ON SCHEMA river TO acube_app; GRANT ALL ON ALL TABLES IN SCHEMA river TO acube_app;"
      echo "GRANT ALL ON ALL SEQUENCES IN SCHEMA river TO acube_app;"
    } | "${PSQL[@]}" -d "$DB" >/dev/null
  fi
  echo "== P09 attacks at migration version $VERSION (worker role $WORKER)"
  p9=$("${PSQL[@]}" -d "$DB" -At -v p09="$P09" -v worker="$WORKER" -f db/security/attack-p09.sql)
  echo "$p9" | grep '^ATTACK\|^CONTROL'
  "${PSQL[@]}" -d postgres -c "DROP DATABASE $DB WITH (FORCE)"
  if echo "$p9" | grep -q '^CONTROL FAILED'; then echo "== a control failed: results are not valid evidence"; exit 2; fi
  echo "== $(echo "$p9" | grep -c '^ATTACK SUCCEEDS') of $(echo "$p9" | grep -c '^ATTACK SUCCEEDS\|^ATTACK BLOCKED') P09 attacks succeed"
  if [ "$TARGET" = latest ] && echo "$p9" | grep -q '^ATTACK SUCCEEDS\|^ATTACK NOT REPRODUCIBLE'; then result=1; fi
fi
exit $result
