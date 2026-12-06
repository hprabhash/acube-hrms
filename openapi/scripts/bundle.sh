#!/usr/bin/env bash
# Bundles openapi/src into the canonical openapi/openapi.yaml, then regenerates
# the TypeScript client types.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
pnpm exec redocly bundle openapi/src/openapi.yaml --config openapi/redocly.yaml -o "$TMP/openapi.yaml"
pnpm exec prettier --stdin-filepath openapi/openapi.yaml < "$TMP/openapi.yaml" > openapi/openapi.yaml
node packages/api-client/scripts/generate.mjs
