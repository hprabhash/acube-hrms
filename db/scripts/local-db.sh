#!/usr/bin/env bash
# Start, stop or check the local PostgreSQL 19 used for development and tests.
# No Docker and no Windows service: the server runs from the user profile.
# Setup is described in docs/development/LOCAL_DATABASE.md.
set -euo pipefail

PG_BIN="${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}"
PG_DATA="${ACUBE_PG_DATA:-$LOCALAPPDATA/acube-hrms/pgdata19}"
PG_LOG="${ACUBE_PG_LOG:-$LOCALAPPDATA/acube-hrms/pg19.log}"

case "${1:-status}" in
  start)  "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "$PG_LOG" -w start ;;
  stop)   "$PG_BIN/pg_ctl" -D "$PG_DATA" -m fast -w stop ;;
  status) "$PG_BIN/pg_ctl" -D "$PG_DATA" status ;;
  *) echo "usage: $0 start|stop|status" >&2; exit 2 ;;
esac
