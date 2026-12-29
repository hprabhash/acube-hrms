# Shared helpers for the ACUBE HRMS backup kit (Z-54; owner decision D-34). Sourced, not run.
# Encryption: AES-256-CBC with PBKDF2 (200,000 iterations) from a key file readable only by the
# backup user. Integrity: SHA-256 of every encrypted file in the backup's manifest, checked before
# anything is decrypted. On AWS the bucket adds SSE-KMS and object lock (docs/operations/BACKUP_AND_RESTORE.md).
set -euo pipefail
# PostgreSQL on Windows runs archive and restore commands from cmd, without the Git Bash tools on PATH.
case "$(uname -s 2>/dev/null)" in MINGW*|MSYS*) PATH="/usr/bin:/mingw64/bin:$PATH" ;; esac

# The PostgreSQL 19 client tools: ACUBE_PG_BIN, else the local developer install, else the Linux
# package path, else whatever pg_basebackup is on PATH.
find_pg_bin() {
  local c
  for c in "${ACUBE_PG_BIN:-}" "${LOCALAPPDATA:+$( (cygpath -u "$LOCALAPPDATA" 2>/dev/null || echo "$LOCALAPPDATA") )/Programs/PostgreSQL/19/bin}" /usr/lib/postgresql/19/bin; do
    if [ -n "$c" ] && { [ -x "$c/pg_basebackup" ] || [ -x "$c/pg_basebackup.exe" ]; }; then echo "$c"; return; fi
  done
  c="$(command -v pg_basebackup 2>/dev/null)" && { dirname "$c"; return; }
  echo "backup: PostgreSQL client tools not found; set ACUBE_PG_BIN" >&2; return 1
}
PG_BIN="$(find_pg_bin)"

die() { echo "backup: $*" >&2; exit 1; }

need_key() {
  [ -n "${1:-}" ] && [ -r "$1" ] || die "key file missing or unreadable: ${1:-<none>}"
  [ "$(wc -c < "$1")" -ge 32 ] || die "key file shorter than 32 bytes: $1"
}

encrypt() { # encrypt KEYFILE IN OUT
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$1" -in "$2" -out "$3.part"
  mv "$3.part" "$3"
}

decrypt() { # decrypt KEYFILE IN OUT
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$1" -in "$2" -out "$3.part" 2>/dev/null \
    || { rm -f "$3.part"; die "cannot decrypt $2: wrong key or damaged file"; }
  mv "$3.part" "$3"
}

sha() { sha256sum "$1" | cut -d' ' -f1; }
