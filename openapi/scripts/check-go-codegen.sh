#!/usr/bin/env bash
# Proves oapi-codegen (ADR-006) can generate and compile Go server types from
# the contract, in a throwaway module outside the repository (R-21). Nothing is
# written to the repository; the Go backend arrives in Prompt 07.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SPEC="${1:-$ROOT/openapi/openapi.yaml}"
OAPI="github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
[ -f "$SPEC" ] || { echo "FAIL go codegen: contract not found at $SPEC"; exit 1; }
# Go ignores a go.mod placed directly in the system temp directory.
mkdir "$TMP/apicheck" && cd "$TMP/apicheck"
go mod init acube.local/apicheck >/dev/null 2>&1
cat > cfg.yaml <<CFG
package: api
output: api.gen.go
generate:
  chi-server: true
  strict-server: true
  models: true
CFG
go run "$OAPI" -config cfg.yaml "$SPEC"
go get github.com/oapi-codegen/runtime@v1.9.1 github.com/go-chi/chi/v5@v5.5.0 >/dev/null 2>&1 || { echo "FAIL go codegen: go get failed"; exit 1; }
go mod tidy >/dev/null 2>&1 || { echo "FAIL go codegen: go mod tidy failed"; exit 1; }
go build ./... && go vet ./...
GEN=$(awk '/^type StrictServerInterface interface/{f=1;next} f&&/^}/{f=0} f&&/\(ctx context.Context/{n++} END{print n+0}' api.gen.go)
SPECN=$(grep -cE '^ +operationId:' "$SPEC")
[ "$GEN" = "$SPECN" ] || { echo "FAIL go codegen: $SPECN operations in the contract, $GEN in StrictServerInterface"; exit 1; }
echo "PASS go codegen: oapi-codegen v2.9.0 generated and compiled $GEN strict-server operations"
