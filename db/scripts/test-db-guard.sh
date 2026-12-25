#!/usr/bin/env bash
# Safety guard for scripts that drop and recreate a database (Prompt 06).
# Source it, then call `guard_test_database "$DB"` before any destructive step.
#
# It refuses unless every check passes; it never assumes that a database name
# alone proves the target is safe:
#   1. the database name is an approved test name (acube_test, acube_test_*, or
#      acube_attack_baseline);
#   2. the host is a loopback name or address, and the port is the local
#      development port (54329, docs/development/LOCAL_DATABASE.md); the name
#      localhost is not resolved for psql, which connects to the literal address
#      127.0.0.1 (KL-32: PGHOSTADDR; .pgpass still matches the name). goose (pgx)
#      has no host address setting and looks .pgpass up by the literal host, so it
#      keeps the name;
#   3. the server itself answers that it is listening on a loopback address, is
#      PostgreSQL 19 or later, and runs from the expected local data directory.
# Any check that cannot be verified (connection failure, password prompt, timeout,
# empty answer) fails closed.
# Expects PSQL (array), HOST and PORT to be set by the calling script. Sets and exports
# HOSTADDR, the literal loopback address to connect to, and PGHOSTADDR for libpq.

guard_fail() { echo "TEST DATABASE GUARD: REFUSED: $*" >&2; exit 3; }

# The expected data directory, never taken from ACUBE_PG_DATA or any other variable.
# A developer machine: %LOCALAPPDATA%/acube-hrms/pgdata19. A GitHub-hosted runner (no
# LOCALAPPDATA; GITHUB_ACTIONS "true", RUNNER_ENVIRONMENT "github-hosted" and
# RUNNER_TEMP exactly the hosted path): the fixed directory the CI workflow
# initialises. Anything else: empty, and the guard refuses.
GUARD_HOSTED_RUNNER_TEMP=/home/runner/work/_temp
guard_expected_data_dir() {
  if [ -n "${LOCALAPPDATA:-}" ]; then
    printf '%s/acube-hrms/pgdata19' "$LOCALAPPDATA"
  elif [ "${GITHUB_ACTIONS:-}" = "true" ] && [ "${RUNNER_ENVIRONMENT:-}" = "github-hosted" ] \
       && [ "${RUNNER_TEMP:-}" = "$GUARD_HOSTED_RUNNER_TEMP" ]; then
    printf '%s/acube-hrms/pgdata19' "$GUARD_HOSTED_RUNNER_TEMP"
  fi
}

guard_test_database() {
  local db="$1" expected_data addr version datadir
  [ -n "$db" ] || guard_fail "no database name given"
  [[ "$db" =~ ^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$ ]] \
    || guard_fail "database name '$db' is not an approved test name (acube_test, acube_test_*, acube_attack_baseline)"
  case "${HOST:-}" in
    localhost|127.0.0.1|::1) ;;
    *) guard_fail "host '${HOST:-<unset>}' is not a loopback host" ;;
  esac
  # KL-32 (Z-56): pin the address so the client resolves no name; libpq keeps HOST for .pgpass.
  case "$HOST" in
    localhost) HOSTADDR=127.0.0.1 ;;
    *) HOSTADDR=$HOST ;;
  esac
  export HOSTADDR PGHOSTADDR="$HOSTADDR"
  [ "${PORT:-}" = "54329" ] || guard_fail "port '${PORT:-<unset>}' is not the local development port 54329"

  # Non-interactive checks: never prompt for a password, never wait on a dead host.
  local -a Q=("${PSQL[@]}" -w)
  export PGCONNECT_TIMEOUT=5

  # Fixed to the documented local cluster; no override (a caller-supplied path could
  # name another server's data directory).
  expected_data=$(guard_expected_data_dir)
  [ -n "$expected_data" ] || guard_fail "cannot determine the expected local data directory"

  addr=$("${Q[@]}" -d postgres -Atc "SELECT host(inet_server_addr())" 2>/dev/null) \
    || guard_fail "cannot connect to verify the server"
  case "$addr" in
    127.0.0.1|::1) ;;
    *) guard_fail "server reports address '${addr:-<none>}', not a loopback TCP address" ;;
  esac
  version=$("${Q[@]}" -d postgres -Atc "SELECT current_setting('server_version_num')" 2>/dev/null) \
    || guard_fail "cannot read the server version"
  [[ "$version" =~ ^[0-9]+$ ]] && [ "$version" -ge 190000 ] || guard_fail "server version '${version:-<none>}' is not PostgreSQL 19 or later"
  datadir=$("${Q[@]}" -d postgres -Atc "SELECT current_setting('data_directory')" 2>/dev/null) \
    || guard_fail "cannot read the server data directory"
  # Compare case-insensitively with both path separators normalised (Windows paths).
  norm() { printf '%s' "$1" | tr '\\' '/' | tr '[:upper:]' '[:lower:]' | sed 's:/*$::'; }
  [ -n "$datadir" ] && [ "$(norm "$datadir")" = "$(norm "$expected_data")" ] \
    || guard_fail "server data directory '${datadir:-<none>}' is not the expected local directory '$expected_data'"

  echo "== test database guard passed: database '$db' on $HOST ($HOSTADDR):$PORT (server $addr, data directory $datadir)"
}
