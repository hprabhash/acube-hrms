#!/usr/bin/env bash
# PostgreSQL restore_command: decrypt one WAL file from the archive (Z-54; D-34).
#   restore_command = 'ops/backup/wal-restore.sh /backups/wal /etc/acube/backup.key %f %p'
# A missing file exits 1, which recovery reads as the end of the archive.
_here=${BASH_SOURCE[0]%/*}; [ "$_here" = "${BASH_SOURCE[0]}" ] && _here=.
. "$_here/lib.sh"
[ $# -eq 4 ] || die "usage: wal-restore.sh ARCHIVE_DIR KEY_FILE %f %p"
dir=$1 key=$2 name=$3 dst=${4//\\//}
in="$dir/$name.enc"
[ -e "$in" ] || exit 1
if [ -e "$in.sha256" ] && [ "$(sha "$in")" != "$(cat "$in.sha256")" ]; then die "$name fails its checksum"; fi
decrypt "$key" "$in" "$dst"
