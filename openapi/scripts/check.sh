#!/usr/bin/env bash
# Every Prompt 05 contract check, in order. Run from anywhere.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
REDOCLY="pnpm exec redocly"

echo "== checker self-tests"
node openapi/scripts/check-contract.mjs --self-test
node packages/api-client/scripts/check-typescript-isolation.mjs

echo "== bundle is reproducible"
[ -f openapi/src/openapi.yaml ] || { echo "FAIL contract source openapi/src/openapi.yaml not found"; exit 1; }
$REDOCLY bundle openapi/src/openapi.yaml --config openapi/redocly.yaml -o "$TMP/openapi.yaml" >/dev/null 2>&1
pnpm exec prettier --stdin-filepath openapi/openapi.yaml < "$TMP/openapi.yaml" > "$TMP/openapi.pretty.yaml"
cmp -s "$TMP/openapi.pretty.yaml" openapi/openapi.yaml || { echo "FAIL openapi/openapi.yaml is stale: run openapi/scripts/bundle.sh"; exit 1; }
echo "PASS openapi/openapi.yaml matches the bundled source"

echo "== lint and examples"
$REDOCLY lint openapi/openapi.yaml --config openapi/redocly.yaml --format stylish
$REDOCLY bundle openapi/openapi.yaml --config openapi/redocly.yaml --ext json -o "$TMP/openapi.json" >/dev/null 2>&1
node openapi/scripts/check-contract.mjs "$TMP/openapi.json"
node openapi/scripts/embed-json.mjs "$TMP/openapi.json" "$TMP/openapi.embed.json"
cmp -s "$TMP/openapi.embed.json" apps/api/internal/contract/openapi.json || { echo "FAIL apps/api/internal/contract/openapi.json is stale: run openapi/scripts/bundle.sh"; exit 1; }
echo "PASS the Go API's embedded contract matches the bundle"

echo "== generated client"
node packages/api-client/scripts/generate.mjs --check
pnpm --filter @acube/api-client check-types
echo "PASS @acube/api-client type-checks with TypeScript 7"

echo "== go server types"
bash openapi/scripts/check-go-codegen.sh

echo "== audit action names (contract against the database's lists)"
node db/scripts/check-audit-actions.mjs

echo "== breaking changes"
bash openapi/scripts/check-breaking.sh --self-test
bash openapi/scripts/check-breaking.sh "${BASE_REF:-origin/develop}"
echo "ALL CONTRACT CHECKS PASSED"
