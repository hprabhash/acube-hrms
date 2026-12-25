#!/usr/bin/env bash
# Breaking-change check with oasdiff (ADR-006). Compares the canonical
# contract with the version on a base ref (default origin/develop). With
# --self-test, removes an operation from a copy and fails unless oasdiff
# reports it as breaking.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OASDIFF="github.com/oasdiff/oasdiff@v1.42.0"
SPEC="$ROOT/openapi/openapi.yaml"
# Owner-approved breaking changes (docs/api/VERSIONING.md); every other one fails.
APPROVED="$ROOT/openapi/approved-breaking-changes.txt"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
[ -f "$SPEC" ] || { echo "FAIL breaking-change check: contract not found at $SPEC"; exit 1; }
if [ "${1:-}" = "--self-test" ]; then
  cp "$SPEC" "$TMP/base.yaml"
  node -e '
    const fs=require("fs"); const t=fs.readFileSync(process.argv[1],"utf8").split("\n");
    const i=t.findIndex(l=>/^  \/[a-z]/.test(l)); let j=i+1; while(j<t.length && !/^  \S/.test(t[j]) && !/^\S/.test(t[j])) j++;
    t.splice(i,j-i); fs.writeFileSync(process.argv[2],t.join("\n"));' "$SPEC" "$TMP/new.yaml"
  # With the approved list in effect, so an approval can never hide an unrelated break.
  if go run "$OASDIFF" breaking "$TMP/base.yaml" "$TMP/new.yaml" --fail-on ERR --err-ignore "$APPROVED" >/dev/null 2>&1; then
    echo "FAIL breaking-change self-test: removing a path was not reported"; exit 1
  fi
  echo "PASS breaking-change self-test: removing a path is reported as breaking, with the approved list in effect"
  exit 0
fi
REF="${1:-origin/develop}"
if ! git -C "$ROOT" cat-file -e "$REF:openapi/openapi.yaml" 2>/dev/null; then
  echo "PASS breaking-change check: no contract at $REF yet, so this is the first version (baseline)"
  exit 0
fi
git -C "$ROOT" show "$REF:openapi/openapi.yaml" > "$TMP/base.yaml"
go run "$OASDIFF" breaking "$TMP/base.yaml" "$SPEC" --fail-on ERR --err-ignore "$APPROVED"
echo "PASS breaking-change check against $REF (owner-approved changes: openapi/approved-breaking-changes.txt)"
