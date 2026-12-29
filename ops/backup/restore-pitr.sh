#!/usr/bin/env bash
# Point-in-time restore (Z-54; D-34) into a NEW, empty data directory; never over a live one.
#   restore-pitr.sh --backup /backups/base/20261220T013000Z --wal /backups/wal --key /etc/acube/backup.key \
#                   --data /restore/pgdata --target-time '2026-12-20 10:15:00+05:30' [--port 5440] [--no-start]
# Without --target-time it replays to the end of the archive. The restored server starts on the
# given port, promotes at the target and stays up for checks; the runbook says what to do next.
_here=${BASH_SOURCE[0]%/*}; [ "$_here" = "${BASH_SOURCE[0]}" ] && _here=.
. "$_here/lib.sh"
backup="" wal="" key="" data="" target="" port=5440 start=1
while [ $# -gt 0 ]; do
  case "$1" in
    --backup) backup=$2; shift 2 ;; --wal) wal=$2; shift 2 ;; --key) key=$2; shift 2 ;;
    --data) data=$2; shift 2 ;; --target-time) target=$2; shift 2 ;; --port) port=$2; shift 2 ;;
    --no-start) start=0; shift ;; *) die "unknown option $1" ;;
  esac
done
[ -d "$backup" ] && [ -f "$backup/MANIFEST.sha256" ] || die "--backup must be a backup folder with MANIFEST.sha256"
[ -d "$wal" ] || die "--wal must be the WAL archive folder"
need_key "$key"
[ -n "$data" ] || die "--data is required"
if [ -e "$data" ] && [ -n "$(ls -A "$data" 2>/dev/null)" ]; then die "$data is not empty: restore only into a new folder"; fi
# 1. Every encrypted file matches the manifest before anything is decrypted.
(cd "$backup" && grep -v '^#' MANIFEST.sha256 | sha256sum -c --quiet -) || die "the backup fails its manifest"
# 2. Decrypt and unpack.
mkdir -p "$data"; chmod 700 "$data"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for f in "$backup"/*.enc; do decrypt "$key" "$f" "$tmp/$(basename "$f" .enc)"; done
tar -xzf "$tmp/base.tar.gz" -C "$data"
if [ -f "$tmp/pg_wal.tar.gz" ]; then mkdir -p "$data/pg_wal"; tar -xzf "$tmp/pg_wal.tar.gz" -C "$data/pg_wal"; fi
# 3. Recovery settings.
here="$(cd "$_here" && pwd)"
bash_path="$(command -v bash)"
if command -v cygpath >/dev/null; then
  bash_path="$(cygpath -m "$bash_path")"; here="$(cygpath -m "$here")"; wal="$(cygpath -m "$(cd "$wal" && pwd)")"; key="$(cygpath -m "$(cd "$(dirname "$key")" && pwd)/$(basename "$key")")"
fi
{
  echo "# Added by restore-pitr.sh $(date -u +%FT%TZ)"
  echo "restore_command = '\"$bash_path\" \"$here/wal-restore.sh\" \"$wal\" \"$key\" %f %p'"
  echo "archive_mode = off"
  echo "port = $port"
  if [ -n "$target" ]; then
    echo "recovery_target_time = '$target'"
    echo "recovery_target_inclusive = false"
  fi
  echo "recovery_target_action = 'promote'"
} >> "$data/postgresql.auto.conf"
touch "$data/recovery.signal"
[ "$start" = 1 ] || { echo "restored to $data (not started)"; exit 0; }
"$PG_BIN/pg_ctl" -D "$data" -l "$data/restore.log" -w -t 600 start
for _ in $(seq 1 600); do
  [ "$("$PG_BIN/psql" -X -A -t -h localhost -p "$port" -U "${ACUBE_RESTORE_USER:-postgres}" -d postgres -c 'select pg_is_in_recovery()' 2>/dev/null)" = f ] && { echo "restored and promoted on port $port"; exit 0; }
  sleep 1
done
die "the server did not finish recovery in 10 minutes; see $data/restore.log"
