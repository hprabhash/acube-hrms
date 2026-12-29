#!/usr/bin/env bash
# PostgreSQL archive_command: encrypt one WAL file into the archive (Z-54; D-34).
#   archive_command = 'ops/backup/wal-archive.sh /backups/wal /etc/acube/backup.key %p %f'
# Exits non-zero on any failure so PostgreSQL keeps the segment and retries. An identical copy
# already archived is success (a retry after a crash); a different one is refused.
_here=${BASH_SOURCE[0]%/*}; [ "$_here" = "${BASH_SOURCE[0]}" ] && _here=.
. "$_here/lib.sh"
[ $# -eq 4 ] || die "usage: wal-archive.sh ARCHIVE_DIR KEY_FILE %p %f"
dir=$1 key=$2 src=${3//\\//} name=$4
need_key "$key"
case "$name" in */*|..*) die "bad WAL name: $name" ;; esac
mkdir -p "$dir"
out="$dir/$name.enc"
if [ -e "$out" ]; then
  tmp="$(mktemp)"; decrypt "$key" "$out" "$tmp"
  if cmp -s "$tmp" "$src"; then rm -f "$tmp"; exit 0; fi
  rm -f "$tmp"; die "$name is already archived with different contents"
fi
encrypt "$key" "$src" "$out"
sha "$out" > "$out.sha256"
