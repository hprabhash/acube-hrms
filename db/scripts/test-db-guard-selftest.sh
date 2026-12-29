#!/usr/bin/env bash
# Self-test of the shell guard's expected-data-directory rule (no database needed).
set -uo pipefail
cd "$(dirname "$0")/../.."
check() { local want="$1"; shift; got=$(env -i PATH="$PATH" "$@" bash -c '. db/scripts/test-db-guard.sh; guard_expected_data_dir'); [ "$got" = "$want" ] && echo "ok   [$got]" || { echo "FAIL want [$want] got [$got]"; fail=1; }; }
fail=0
check 'C:\L/acube-hrms/pgdata19' LOCALAPPDATA='C:\L' GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted RUNNER_TEMP=/home/runner/work/_temp
check '/home/runner/work/_temp/acube-hrms/pgdata19' GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted RUNNER_TEMP=/home/runner/work/_temp
# A machine that sets the runner variables must not choose the path.
check '' GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted RUNNER_TEMP=/var/lib/postgresql
check '' GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted RUNNER_TEMP=/home/runner/work/_temp/
check '' GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=self-hosted RUNNER_TEMP=/home/runner/work/_temp
check '' GITHUB_ACTIONS=true RUNNER_TEMP=/home/runner/work/_temp
check '' GITHUB_ACTIONS=1 RUNNER_ENVIRONMENT=github-hosted RUNNER_TEMP=/home/runner/work/_temp
check '' ACUBE_PG_DATA=/x
[ "$fail" = 0 ] && echo "PASS guard data-directory rule"
exit $fail
