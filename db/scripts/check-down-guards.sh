#!/usr/bin/env bash
# Every migration from 00008 on refuses its Down section outside a local test database: the guard
# 00008 introduced (production is fix-forward only). Fails naming each migration without it, so a
# new migration cannot ship a Down that would run against a real database.
# Usage: bash db/scripts/check-down-guards.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
missing=""
for mig in db/migrations/*.sql; do
  v=$(basename "$mig" | cut -c1-5)
  [ "$((10#$v))" -lt 8 ] && continue
  down=$(awk '/^-- \+goose Down/{d=1} d' "$mig")
  if ! printf '%s\n' "$down" | grep -q "current_database() !~ '^(acube_test(_\[a-z0-9_\]+)?|acube_attack_baseline)\$'"; then
    missing="$missing $v"
  fi
done
if [ -n "$missing" ]; then
  echo "FAIL Down sections without the local-only guard:$missing"
  exit 1
fi
echo "PASS every migration from 00008 refuses its Down outside a local test database"
