#!/usr/bin/env bash
# Type-checks every query in db/queries against db/migrations with sqlc.
# `sqlc compile` does not analyse queries without a code-generation target, so
# this generates Go code into a temporary directory and discards it. Real code
# generation into apps/api starts in Prompt 07.
set -euo pipefail
cd "$(dirname "$0")/../.."
SQLC_VERSION="v1.31.1"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cp -r db/migrations db/queries "$tmp/"
cat > "$tmp/sqlc.yaml" <<'YAML'
version: "2"
sql:
  - engine: postgresql
    schema: migrations
    queries: queries
    gen:
      go:
        package: dbcheck
        out: out
        sql_package: pgx/v5
YAML
(cd "$tmp" && go run "github.com/sqlc-dev/sqlc/cmd/sqlc@$SQLC_VERSION" generate)
echo "PASS sqlc: $(grep -c '^-- name:' db/queries/*.sql | awk -F: '{s+=$2} END {print s}') queries type-check against the migrations"
