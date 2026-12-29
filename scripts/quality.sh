#!/usr/bin/env bash
# Runs the quality gates locally, tier by tier (docs/testing/TEST_STRATEGY.md).
#   scripts/quality.sh fast   format, lint, types, unit and component tests, Go unit tests
#   scripts/quality.sh pr     fast + database suite, static SQL checks, Go integration,
#                             contract checks, production build and Playwright
#   scripts/quality.sh        same as pr
# Every step must pass; the first failure stops the run with its name. Nothing is
# skipped silently: a step that cannot run is a failure. Synthetic data only.
set -euo pipefail
cd "$(dirname "$0")/.."
TIER="${1:-pr}"
case "$TIER" in fast|pr) ;; *) echo "usage: $0 [fast|pr]" >&2; exit 2 ;; esac

step() { echo; echo "=== $1"; shift; "$@" || { echo "FAILED: $*" >&2; exit 1; }; }
gofmt_clean() { local out; out=$(cd apps/api && gofmt -l .); [ -z "$out" ] || { echo "gofmt would change: $out"; return 1; }; }

# Fast tier.
step "Shell guard self-test"     bash db/scripts/test-db-guard-selftest.sh
step "Go format"                 gofmt_clean
step "Go vet"                    bash -c 'cd apps/api && go vet ./... && go vet -tags integration ./...'
step "Go unit tests"             bash -c 'cd apps/api && go test -count=1 ./...'
step "Lint (all packages)"       pnpm -s lint
step "Type checks"               pnpm -s check-types
step "Unit and component tests"  pnpm -s test
[ "$TIER" = fast ] && { echo; echo "ALL FAST CHECKS PASSED"; exit 0; }

# Pull-request tier.
step "Database suite"            bash db/scripts/test.sh
step "Tenant filter check"       node db/scripts/check-queries.mjs
step "Audit action check"        node db/scripts/check-audit-actions.mjs
step "Permission code check"     node db/scripts/check-permission-codes.mjs
step "sqlc query type-check"     bash db/scripts/check-sqlc.sh
step "Go integration template"   bash db/scripts/go-test-template.sh
step "Go integration tests"      bash -c 'cd apps/api && go test -count=1 -tags integration ./...'
step "Contract checks"           bash openapi/scripts/check.sh
step "Production build"          pnpm -s build
step "Playwright"                bash -c 'cd apps/web && pnpm -s exec playwright test'
echo; echo "ALL PR CHECKS PASSED"
