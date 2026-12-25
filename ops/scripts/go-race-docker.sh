#!/usr/bin/env bash
# Runs the Go suite with the race detector (-race needs cgo) in a Linux container, for
# a Windows machine with no C compiler (KL-29). Local development only.
#
# Needs: Docker Desktop with "Enable host networking" on, so the container reaches the
# local test cluster on 127.0.0.1:54329 as loopback; the test database guard
# (internal/testdb) is unchanged and still checks host, port, version and data directory.
# The PostgreSQL password file is mounted read-only. One package at a time (-p 1), and
# each package's result is appended to the results file, so a rerun skips what passed.
#
# Usage: ops/scripts/go-race-docker.sh [results-dir]   (default: ./test-results-race)
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd -W 2>/dev/null || pwd)"
out="${1:-$root/test-results-race}"
mkdir -p "$out/logs"
touch "$out/results.txt"
(cd "$root/apps/api" && go list -tags integration -f '{{if or .TestGoFiles .XTestGoFiles}}{{.ImportPath}}{{end}}' ./...) |
  grep . | sed 's#^github.com/hprabhash/acube-hrms/apps/api/#./#' > "$out/packages.txt"
grep -vxFf <(sed -n 's/^ok //p' "$out/results.txt") "$out/packages.txt" > "$out/pending.txt" || true
MSYS_NO_PATHCONV=1 docker run --rm --network host \
  -e LOCALAPPDATA="${LOCALAPPDATA//\\//}" -e CGO_ENABLED=1 -e GOFLAGS=-buildvcs=false \
  -v "${APPDATA//\\//}/postgresql/pgpass.conf:/run/pgpass:ro" -e PGPASSFILE=/run/pgpass \
  -v acube-gomod:/go/pkg/mod -v acube-gocache:/root/.cache/go-build \
  -v "$root:/src" -v "$out:/out" -w /src/apps/api golang:1.27.5-bookworm bash -c '
    while read -r p; do
      f=/out/logs/$(echo "$p" | tr "/." "__").log
      go test -race -p 1 -count=1 -tags integration -timeout 120m "$p" > "$f" 2>&1; rc=$?
      if grep -q "WARNING: DATA RACE" "$f"; then echo "RACE $p"; elif [ $rc -eq 0 ]; then echo "ok $p"; else echo "FAIL $p"; fi >> /out/results.txt
    done < /out/pending.txt'
grep -v '^ok ' "$out/results.txt" && exit 1
echo "race detector: $(grep -c '^ok ' "$out/results.txt") packages passed, no races"
