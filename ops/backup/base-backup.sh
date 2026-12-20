#!/usr/bin/env bash
# Daily full backup (Z-54; D-34): pg_basebackup in tar format with its WAL, verified, encrypted
# file by file, with a SHA-256 manifest; then backups older than the retention are removed
# (the newest is always kept).
#   base-backup.sh --dest /backups/base --key /etc/acube/backup.key [--retain-days 35] [pg connection flags...]
# Connection flags go to pg_basebackup (for example -h db -p 5432 -U acube_backup); the role needs
# REPLICATION. A non-zero exit means no backup was kept.
_here=${BASH_SOURCE[0]%/*}; [ "$_here" = "${BASH_SOURCE[0]}" ] && _here=.
. "$_here/lib.sh"
dest="" key="" retain=35
while [ $# -gt 0 ]; do
  case "$1" in
    --dest) dest=$2; shift 2 ;;
    --key) key=$2; shift 2 ;;
    --retain-days) retain=$2; shift 2 ;;
    --) shift; break ;;
    *) break ;;
  esac
done
[ -n "$dest" ] || die "--dest is required"
need_key "$key"
case "$retain" in ''|*[!0-9]*) die "--retain-days must be a whole number" ;; esac
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
work="$dest/.$stamp.work"; final="$dest/$stamp"
mkdir -p "$work"
trap 'rm -rf "$work"' EXIT
"$PG_BIN/pg_basebackup" -D "$work/plain" -Ft -z -X stream -c fast --manifest-checksums=SHA256 -l "acube-$stamp" "$@"
"$PG_BIN/pg_verifybackup" -n "$work/plain" >/dev/null 2>&1 || "$PG_BIN/pg_verifybackup" -n -F tar "$work/plain" >/dev/null || die "pg_verifybackup rejected the backup"
mkdir -p "$work/enc"
{
  echo "# ACUBE HRMS base backup $stamp; files are AES-256-CBC (PBKDF2) encrypted; sha256 of each encrypted file"
  for f in "$work/plain"/*; do
    b="$(basename "$f")"
    encrypt "$key" "$f" "$work/enc/$b.enc"
    echo "$(sha "$work/enc/$b.enc")  $b.enc"
  done
} > "$work/enc/MANIFEST.sha256"
mv "$work/enc" "$final"
echo "$final"
# Retention: remove whole backups older than the limit, never the newest.
newest="$(ls -1d "$dest"/2* 2>/dev/null | sort | tail -1)"
find "$dest" -mindepth 1 -maxdepth 1 -type d -name '2*' -mtime +"$retain" | while read -r old; do
  [ "$old" = "$newest" ] || rm -rf "$old"
done
