#!/usr/bin/env bash
# Point-in-time restore drill (Z-54; owner decision D-34: quarterly drills, results recorded).
# Builds a throwaway PostgreSQL cluster with WAL archiving, takes a base backup, writes rows before
# and after a target time, restores to that time into a new folder and checks that exactly the rows
# before it came back. Then checks the refusals: a wrong key, a tampered backup, a non-empty target
# folder and a conflicting WAL segment. Touches no other cluster.
#   drill.sh [WORK_DIR]          prints the result lines; exit 0 only when every check passed
_here=${BASH_SOURCE[0]%/*}; [ "$_here" = "${BASH_SOURCE[0]}" ] && _here=.
. "$_here/lib.sh"
here="$(cd "$_here" && pwd)"
work="${1:-$(mktemp -d)}"; mkdir -p "$work"; work="$(cd "$work" && pwd)"
SRC_PORT=${DRILL_SRC_PORT:-5491} DST_PORT=${DRILL_DST_PORT:-5492}
src="$work/source" dst="$work/restored" wal="$work/wal" base="$work/base" key="$work/backup.key"
fails=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 (expected $3, got $2)"; fails=$((fails + 1)); fi; }
q() { "$PG_BIN/psql" -X -A -t -q -h localhost -p "$1" -U postgres -d drill -c "$2"; }
stop_all() {
  "$PG_BIN/pg_ctl" -D "$src" -m immediate -w stop >/dev/null 2>&1 || true
  "$PG_BIN/pg_ctl" -D "$dst" -m immediate -w stop >/dev/null 2>&1 || true
}
trap stop_all EXIT
rm -rf "$src" "$dst" "$wal" "$base" "$work/refused"
w() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
bash_path="$(w "$(command -v bash)")"

openssl rand -base64 48 > "$key"; chmod 600 "$key"
"$PG_BIN/initdb" -D "$src" -U postgres -A trust -E UTF8 --no-instructions >/dev/null
cat >> "$src/postgresql.auto.conf" <<CONF
port = $SRC_PORT
listen_addresses = 'localhost'
shared_buffers = 16MB
wal_level = replica
archive_mode = on
archive_timeout = 60
archive_command = '"$bash_path" "$(w "$here")/wal-archive.sh" "$(w "$wal")" "$(w "$key")" "%p" %f'
CONF
"$PG_BIN/pg_ctl" -D "$src" -l "$work/source.log" -w start >/dev/null
"$PG_BIN/psql" -X -q -h localhost -p $SRC_PORT -U postgres -d postgres -c "CREATE DATABASE drill" >/dev/null
q $SRC_PORT "CREATE TABLE payslip_drill (id serial PRIMARY KEY, phase text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp())"
q $SRC_PORT "INSERT INTO payslip_drill (phase) SELECT 'before backup' FROM generate_series(1, 100)"

t0=$(date +%s)
backup="$(bash "$here/base-backup.sh" --dest "$base" --key "$key" -- -h localhost -p $SRC_PORT -U postgres | head -1)"
echo "INFO base backup $(basename "$backup") in $(( $(date +%s) - t0 ))s"
check "the manifest lists the base, its WAL and PostgreSQL's backup_manifest, all encrypted" "$(grep -cE "  (base.tar.gz|pg_wal.tar.gz|backup_manifest).enc$" "$backup/MANIFEST.sha256")" "3"

q $SRC_PORT "INSERT INTO payslip_drill (phase) SELECT 'after backup' FROM generate_series(1, 50)"
sleep 2; target="$(q $SRC_PORT "SELECT clock_timestamp()")"; sleep 2
q $SRC_PORT "INSERT INTO payslip_drill (phase) SELECT 'after target' FROM generate_series(1, 25)"
last="$(q $SRC_PORT "SELECT pg_walfile_name(pg_switch_wal())")"
for _ in $(seq 1 120); do [ -e "$wal/$last.enc" ] && break; sleep 1; done
check "the WAL after the target reached the archive" "$([ -e "$wal/$last.enc" ] && echo yes)" "yes"
check "the archive holds no plain WAL" "$(find "$wal" -type f ! -name '*.enc' ! -name '*.sha256' | wc -l | tr -d ' ')" "0"
"$PG_BIN/pg_ctl" -D "$src" -m fast -w stop >/dev/null

# Refusals first, each into its own folder.
openssl rand -base64 48 > "$work/wrong.key"
out="$(bash "$here/restore-pitr.sh" --backup "$backup" --wal "$wal" --key "$work/wrong.key" --data "$work/refused/a" --no-start 2>&1 || true)"
check "a wrong key is refused" "$(echo "$out" | grep -c 'cannot decrypt')" "1"
cp -r "$backup" "$work/refused/tampered"; printf 'x' >> "$work/refused/tampered/base.tar.gz.enc"
out="$(bash "$here/restore-pitr.sh" --backup "$work/refused/tampered" --wal "$wal" --key "$key" --data "$work/refused/b" --no-start 2>&1 || true)"
check "a tampered backup is refused before decrypting" "$(echo "$out" | grep -c 'fails its manifest')" "1"
mkdir -p "$work/refused/c"; touch "$work/refused/c/PG_VERSION"
out="$(bash "$here/restore-pitr.sh" --backup "$backup" --wal "$wal" --key "$key" --data "$work/refused/c" --no-start 2>&1 || true)"
check "a non-empty data folder is refused" "$(echo "$out" | grep -c 'not empty')" "1"
seg="$(ls "$wal" | grep -E '^[0-9A-F]{24}\.enc$' | head -1)"; seg="${seg%.enc}"
printf 'different' > "$work/refused/seg"
out="$(bash "$here/wal-archive.sh" "$wal" "$key" "$work/refused/seg" "$seg" 2>&1 || true)"
check "a different WAL segment under an archived name is refused" "$(echo "$out" | grep -c 'different contents')" "1"

# The restore itself.
t0=$(date +%s)
bash "$here/restore-pitr.sh" --backup "$backup" --wal "$wal" --key "$key" --data "$dst" --target-time "$target" --port $DST_PORT >/dev/null
echo "INFO restored to $target in $(( $(date +%s) - t0 ))s"
check "the restored server left recovery" "$(q $DST_PORT "SELECT pg_is_in_recovery()")" "f"
check "rows before the backup" "$(q $DST_PORT "SELECT count(*) FROM payslip_drill WHERE phase = 'before backup'")" "100"
check "rows after the backup, before the target (replayed from the WAL archive)" "$(q $DST_PORT "SELECT count(*) FROM payslip_drill WHERE phase = 'after backup'")" "50"
check "rows after the target are absent" "$(q $DST_PORT "SELECT count(*) FROM payslip_drill WHERE phase = 'after target'")" "0"
check "the restored server takes writes" "$(q $DST_PORT "INSERT INTO payslip_drill (phase) VALUES ('after restore') RETURNING phase")" "after restore"

[ $fails -eq 0 ] && echo "DRILL PASSED" || { echo "DRILL FAILED: $fails check(s)"; exit 1; }
