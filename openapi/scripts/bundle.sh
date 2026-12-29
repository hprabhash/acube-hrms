#!/usr/bin/env bash
# Bundles openapi/src into the canonical openapi/openapi.yaml, then regenerates
# the TypeScript client types and the Go API's embedded contract.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
pnpm exec redocly bundle openapi/src/openapi.yaml --config openapi/redocly.yaml -o "$TMP/openapi.yaml"
pnpm exec prettier --stdin-filepath openapi/openapi.yaml < "$TMP/openapi.yaml" > openapi/openapi.yaml
node packages/api-client/scripts/generate.mjs
# The Go API embeds the contract as JSON and validates request bodies against it (IMP-039).
pnpm exec redocly bundle openapi/openapi.yaml --config openapi/redocly.yaml --ext json -o "$TMP/openapi.json" >/dev/null
node openapi/scripts/embed-json.mjs "$TMP/openapi.json" apps/api/internal/contract/openapi.json
