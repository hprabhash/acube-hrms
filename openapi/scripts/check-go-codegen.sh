#!/usr/bin/env bash
# The Go API's generated server types are current (ADR-006; IMP-040).
# Regenerates apps/api/internal/api/api.gen.go (oapi-codegen v2.9.0, strict
# server, Chi) and stub.gen.go from the embedded contract into a temporary
# directory, and fails if the committed files differ. Then checks that every
# contract operation is in the strict-server interface and that apps/api builds.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
API="$ROOT/apps/api"
OAPI="github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cd "$API"
# The committed config with only the output path changed.
# Go needs a native path inside the file (Git Bash on Windows converts arguments only).
OUT="$TMP"; command -v cygpath >/dev/null 2>&1 && OUT="$(cygpath -m "$TMP")"
sed "s#^output: .*#output: $OUT/api.gen.go#" internal/api/oapi-codegen.yaml > "$TMP/cfg.yaml"
go run "$OAPI" -config "$TMP/cfg.yaml" internal/contract/openapi.json
go run ./internal/api/internal/genstub "$TMP/api.gen.go" "$TMP/stub.gen.go"
for f in api.gen.go stub.gen.go; do
  cmp -s "$TMP/$f" "internal/api/$f" || { echo "FAIL apps/api/internal/api/$f is stale: run go generate ./internal/api/ in apps/api"; exit 1; }
done
go build ./... && go vet ./internal/api/
GEN=$(awk '/^type StrictServerInterface interface/{f=1;next} f&&/^}/{f=0} f&&/\(ctx context.Context/{n++} END{print n+0}' internal/api/api.gen.go)
SPECN=$(grep -cE '^ +operationId:' "$ROOT/openapi/openapi.yaml")
[ "$GEN" = "$SPECN" ] || { echo "FAIL go codegen: $SPECN operations in the contract, $GEN in StrictServerInterface"; exit 1; }
echo "PASS go codegen: api.gen.go and stub.gen.go are current; $GEN strict-server operations build in apps/api"
