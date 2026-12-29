#!/usr/bin/env bash
# Two-connection checks (design section 14: P7 concurrent replay, P19 concurrency, and
# the 11.17 lock order: sign-in against a concurrent password change), and the Gate 1
# final corrections: concurrent position changes, a stale update, and branch closure
# against employee creation. P09: concurrent mailer claims and concurrent job-token binds.
# Called by db/scripts/test.sh with a freshly created, guarded test database copy that
# already holds the committed fixtures. Each check starts two connections that use the
# same assertion or the same challenge at the same moment; exactly one may succeed.
# Synthetic data only.
set -euo pipefail
RUN_DB="$1"
: "${PSQL_BIN:=${ACUBE_PG_BIN:-$LOCALAPPDATA/Programs/PostgreSQL/19/bin}/psql}"
Q=("$PSQL_BIN" -X -q -v ON_ERROR_STOP=1 -h "${PGHOST:-localhost}" -p "${PGPORT:-54329}" -U "${PGUSER:-postgres}" -d "$RUN_DB")

# Setup: parameters, key, an enrolled user b1, and pre-signed assertions in a table
# acube_auth may read (the signing service's output, handed to both connections).
{ cat db/tests/_assertions.sql; cat <<'SQL'
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at)
  VALUES ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-00000000000b', decode(repeat('5c', 32), 'hex'), now());
CREATE TABLE tc (name text PRIMARY KEY, a app.assertion, token text);
-- Long-lived enough for the rounds below (the maximum lifetime is 120 seconds).
INSERT INTO tc (name, a) SELECT 'replay' || n, pg_temp.asrt('00000000-0000-7000-8000-0000000000a1', 'password', pg_temp.pw_cv('00000000-0000-7000-8000-0000000000a1'), 'sign_in', '-', 'test1', 0, 110)
  FROM generate_series(1, 5) n;
-- For the race check: user a1 (not enrolled) signs in with the password version current now.
INSERT INTO tc (name, a) SELECT 'race' || n, pg_temp.asrt('00000000-0000-7000-8000-0000000000a1', 'password', pg_temp.pw_cv('00000000-0000-7000-8000-0000000000a1'), 'sign_in', '-', 'test1', 0, 110)
  FROM generate_series(1, 1) n;
GRANT SELECT ON tc TO acube_auth;
SQL
} | "${Q[@]}" >/dev/null

OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
failed=0
for n in 1 2 3 4 5; do
  # P7: the same assertion presented on two connections at once.
  for c in 1 2; do
    PGOPTIONS="-c role=acube_auth" "${Q[@]}" -At \
      -c "BEGIN" \
      -c "SELECT count(*) FROM app.auth_sign_in((SELECT a FROM tc WHERE name = 'replay$n'), false, NULL, NULL, NULL)" \
      -c "SELECT pg_sleep(0.5)" -c "COMMIT" > "$OUT/$n.$c.out" &
  done
  wait
  total=$(cat "$OUT/$n".*.out | grep -E '^[0-9]+$' | awk '{s+=$1} END {print s+0}')
  rm -f "$OUT/$n".*.out
  if [ "$total" != 1 ]; then echo "     FAIL concurrent replay round $n: $total sessions"; failed=1; fi

  # P19: two connections complete one challenge, each with its own valid assertion.
  "${Q[@]}" -At <<SQL >/dev/null
\i db/tests/_assertions_fns.sql
SET ROLE acube_auth;
SELECT challenge_token AS ct FROM app.auth_sign_in(pg_temp.asrt('00000000-0000-7000-8000-0000000000b1', 'password', pg_temp.pw_cv('00000000-0000-7000-8000-0000000000b1'), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT challenge_id AS cid FROM app.auth_two_step_context(:'ct') \gset
RESET ROLE;
INSERT INTO tc (name, token, a) VALUES
  ('chal${n}a', :'ct', pg_temp.asrt('00000000-0000-7000-8000-0000000000b1', 'totp', pg_temp.totp_cv('00000000-0000-7000-8000-0000000000b1'), 'two_step', :'cid' || ':' || (6000 + 2 * $n), 'test1', 0, 110)),
  ('chal${n}b', :'ct', pg_temp.asrt('00000000-0000-7000-8000-0000000000b1', 'totp', pg_temp.totp_cv('00000000-0000-7000-8000-0000000000b1'), 'two_step', :'cid' || ':' || (6001 + 2 * $n), 'test1', 0, 110));
SQL
  for c in a b; do
    PGOPTIONS="-c role=acube_auth" "${Q[@]}" -At \
      -c "BEGIN" \
      -c "SELECT count(*) FROM app.auth_complete_two_step((SELECT token FROM tc WHERE name = 'chal$n$c'), (SELECT a FROM tc WHERE name = 'chal$n$c'), false, NULL, NULL)" \
      -c "SELECT pg_sleep(0.5)" -c "COMMIT" > "$OUT/$n.$c.out" &
  done
  wait
  total=$(cat "$OUT/$n".*.out | grep -E '^[0-9]+$' | awk '{s+=$1} END {print s+0}')
  rm -f "$OUT/$n".*.out
  if [ "$total" != 1 ]; then echo "     FAIL concurrent challenge completion round $n: $total sessions"; failed=1; fi
done

# 11.17: connection 2 changes a1's password under the company lock and holds the
# transaction open; connection 1 signs in with an assertion for the old password while it
# waits. After connection 2 commits, connection 1 must see the new version: no session.
cat > "$OUT/change.sql" <<'SQL'
BEGIN;
SELECT app.lock_company('00000000-0000-7000-8000-00000000000a');
UPDATE password_credentials SET password_hash = '$argon2id$v=19$m=65536,t=3,p=4$cmFjZXNhbHRyYWNlc2FsdA$cmFjZWhhc2hyYWNlaGFzaHJhY2VoYXNo'
 WHERE user_id = '00000000-0000-7000-8000-0000000000a1';
SELECT pg_sleep(1.5);
COMMIT;
SQL
"${Q[@]}" -At -f "$OUT/change.sql" > "$OUT/change.out" &
sleep 0.4
PGOPTIONS="-c role=acube_auth" "${Q[@]}" -At   -c "BEGIN"   -c "SELECT count(*) FROM app.auth_sign_in((SELECT a FROM tc WHERE name = 'race1'), false, NULL, NULL, NULL)"   -c "COMMIT" > "$OUT/race.out"
wait
race=$(grep -E '^[0-9]+$' "$OUT/race.out" | awk '{s+=$1} END {print s+0}')
live=$("${Q[@]}" -At -c "SELECT count(*) FROM sessions WHERE user_id = '00000000-0000-7000-8000-0000000000a1' AND revoked_at IS NULL AND created_at > now() - interval '1 minute'")
if [ "$race" != 0 ] || [ "$live" != 0 ]; then
  echo "     FAIL sign-in during a password change: $race sessions returned, $live live sessions"; failed=1
fi
# Gate 1 final corrections (G1R-F1, G1R-F6). HR user h1 of company A manages records in
# every branch; employee a5 holds a position in head office; branch BR2 is open.
"${Q[@]}" <<'SQL' >/dev/null
INSERT INTO branches (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-000000000a12', '00000000-0000-7000-8000-00000000000a', 'BR2', 'Branch two A');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-01-05',
   '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a21', '00000000-0000-7000-8000-00000000000a', 'hr@tenant-a.example', 'HR A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-000000000a27', '00000000-0000-7000-8000-00000000000a', 'hr', 'HR', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a27', 'employees.records.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a21', '00000000-0000-7000-8000-000000000a27', true, '00000000-0000-7000-8000-000000000a21');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a21', sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
-- Organization admin o1 (organization.structure.manage) closes branches through app_update_branch.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a61', '00000000-0000-7000-8000-00000000000a', 'orgadmin@tenant-a.example', 'Org admin A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-000000000a65', '00000000-0000-7000-8000-00000000000a', 'structure', 'Structure', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a65', 'organization.structure.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a61', '00000000-0000-7000-8000-000000000a65', true, '00000000-0000-7000-8000-000000000a61');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a61', sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SQL
ADMIN=(-c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('6', 64))")
CLOSE="SELECT count(*) FROM app.app_update_branch('%s', (SELECT updated_at FROM branches WHERE id = '%s'), '%s', NULL, NULL, 'inactive')"
HR=(-c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('1', 64))")
EMP=00000000-0000-7000-8000-0000000000a5
MOVE="SELECT count(*) FROM app.app_change_employee_position('$EMP', '%s', '00000000-0000-7000-8000-000000000a12', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)"

# Two position changes for one employee at once: the second waits for the first (employee
# lock) and then builds on it, so both succeed and the history stays one unbroken chain.
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${HR[@]}" -c "$(printf "$MOVE" 2026-07-01)" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/pos1.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${HR[@]}" -c "$(printf "$MOVE" 2026-08-01)" -c "COMMIT" > "$OUT/pos2.out" 2>&1 || true
wait
chain=$("${Q[@]}" -At -c "SELECT string_agg(effective_from || '..' || coalesce(effective_to::text, 'now'), ',' ORDER BY effective_from) FROM employee_positions WHERE employee_id = '$EMP'")
if [ "$chain" != "2026-01-05..2026-07-01,2026-07-01..2026-08-01,2026-08-01..now" ]; then
  echo "     FAIL concurrent position changes: history '$chain'"; sed 's/^/       /' "$OUT"/pos*.out | head -6; failed=1
fi

# Two updates with the same version (If-Match) at once: exactly one succeeds, the other is
# refused as stale once the first commits.
V=$("${Q[@]}" -At -c "SELECT updated_at FROM employees WHERE id = '$EMP'")
UPD="SELECT count(*) FROM app.app_update_employee('$EMP', '$V', '%s', NULL, 'A', NULL, 'asha@tenant-a.example', NULL, NULL, '2026-01-05')"
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${HR[@]}" -c "$(printf "$UPD" First)" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/upd1.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${HR[@]}" -c "$(printf "$UPD" Second)" -c "COMMIT" > "$OUT/upd2.out" 2>&1 || true
wait
name=$("${Q[@]}" -At -c "SELECT first_name FROM employees WHERE id = '$EMP'")
if [ "$name" != First ] || ! grep -q "stale" "$OUT/upd2.out"; then
  echo "     FAIL concurrent stale update: name '$name'"; sed 's/^/       /' "$OUT"/upd*.out | head -6; failed=1
fi

# Branch closure against employee creation: connection 2 (the organization admin, through
# app_update_branch) closes BR2 and holds the transaction open; connection 1 creates an
# employee in BR2 meanwhile. Once connection 2 commits, connection 1 must see the closed
# branch and create nothing.
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${ADMIN[@]}" -c "$(printf "$CLOSE" 00000000-0000-7000-8000-000000000a12 00000000-0000-7000-8000-000000000a12 'Branch two A')" -c "SELECT pg_sleep(1.5)" -c "COMMIT" > "$OUT/close.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${HR[@]}" -c "SELECT count(*) FROM app.app_create_employee('Race', NULL, 'Joiner', NULL, NULL, NULL, NULL, '2026-04-01', 'active', '00000000-0000-7000-8000-000000000a12', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)" -c "COMMIT" > "$OUT/create.out" 2>&1 || true
wait
created=$("${Q[@]}" -At -c "SELECT count(*) FROM employees WHERE first_name = 'Race'")
closed=$("${Q[@]}" -At -c "SELECT status FROM branches WHERE id = '00000000-0000-7000-8000-000000000a12'")
if [ "$created" != 0 ] || [ "$closed" != inactive ] || ! grep -q "not active" "$OUT/create.out"; then
  echo "     FAIL employee created in a branch closed concurrently: $created created, branch $closed"; sed 's/^/       /' "$OUT/create.out" | head -4; failed=1
fi
# Branch closure against a position change (third review round): connection 2 (the
# organization admin, through app_update_branch) closes head office and holds the
# transaction open; connection 1 moves employee a5 into it meanwhile. Once connection 2
# commits, connection 1 must see the closed branch and add no position.
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${ADMIN[@]}" -c "$(printf "$CLOSE" 00000000-0000-7000-8000-0000000000a2 00000000-0000-7000-8000-0000000000a2 'Head office A')" -c "SELECT pg_sleep(1.5)" -c "COMMIT" > "$OUT/close2.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${HR[@]}" -c "SELECT count(*) FROM app.app_change_employee_position('$EMP', '2026-10-01', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)" -c "COMMIT" > "$OUT/move.out" 2>&1 || true
wait
moved=$("${Q[@]}" -At -c "SELECT count(*) FROM employee_positions WHERE employee_id = '$EMP' AND effective_from = '2026-10-01'")
closed=$("${Q[@]}" -At -c "SELECT status FROM branches WHERE id = '00000000-0000-7000-8000-0000000000a2'")
if [ "$moved" != 0 ] || [ "$closed" != inactive ] || ! grep -q "not active" "$OUT/move.out"; then
  echo "     FAIL position added in a branch closed concurrently: $moved added, branch $closed"; sed 's/^/       /' "$OUT/move.out" | head -4; failed=1
fi
# Two branch updates with the same version (If-Match) at once (final branch correction):
# exactly one succeeds, the other is refused as stale once the first commits.
BV=$("${Q[@]}" -At -c "SELECT updated_at FROM branches WHERE id = '00000000-0000-7000-8000-0000000000a2'")
BUPD="SELECT count(*) FROM app.app_update_branch('00000000-0000-7000-8000-0000000000a2', '$BV', '%s', NULL, NULL, 'inactive')"
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${ADMIN[@]}" -c "$(printf "$BUPD" 'First name')" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/bupd1.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${ADMIN[@]}" -c "$(printf "$BUPD" 'Second name')" -c "COMMIT" > "$OUT/bupd2.out" 2>&1 || true
wait
bname=$("${Q[@]}" -At -c "SELECT name FROM branches WHERE id = '00000000-0000-7000-8000-0000000000a2'")
if [ "$bname" != "First name" ] || ! grep -q "stale" "$OUT/bupd2.out"; then
  echo "     FAIL concurrent stale branch update: name '$bname'"; sed 's/^/       /' "$OUT"/bupd*.out | head -6; failed=1
fi
# Gate 1 F3: two branch creations with the same code at once. The unique key makes the
# second wait for the first: exactly one branch is created and the other is refused with
# unique_violation (23505, the contract's 409); only one branch.created is audited.
CRT="SELECT count(*) FROM app.app_create_branch('DUP', '%s', NULL, NULL)"
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${ADMIN[@]}" -c "$(printf "$CRT" 'First DUP')" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/dup1.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${ADMIN[@]}" -c "$(printf "$CRT" 'Second DUP')" -c "COMMIT" > "$OUT/dup2.out" 2>&1 || true
wait
dups=$("${Q[@]}" -At -c "SELECT count(*) || ' ' || min(name) || ' ' || (SELECT count(*) FROM audit_events a JOIN branches x ON x.id = a.entity_id WHERE a.action = 'branch.created' AND x.code = 'DUP') FROM branches WHERE code = 'DUP'")
if [ "$dups" != "1 First DUP 1" ] || ! grep -q "duplicate key" "$OUT/dup2.out"; then
  echo "     FAIL concurrent duplicate branch code: $dups"; sed 's/^/       /' "$OUT"/dup*.out | head -6; failed=1
fi
# Gate 1 F3: COPY FROM STDIN as acube_app cannot create a branch.
printf '00000000-0000-7000-8000-00000000000a\tCOPY\tCopied\n' | PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${ADMIN[@]}" \
  -c "COPY branches (tenant_id, code, name) FROM STDIN" > "$OUT/copy.out" 2>&1 || true
copied=$("${Q[@]}" -At -c "SELECT count(*) FROM branches WHERE code = 'COPY'")
if [ "$copied" != 0 ] || ! grep -q "permission denied" "$OUT/copy.out"; then
  echo "     FAIL COPY created a branch: $copied"; sed 's/^/       /' "$OUT/copy.out" | head -3; failed=1
fi
# 00009 D2, D-5 and D-3 (design 11.5): the only two admin-equivalent users of company B
# disable each other at the same moment. The company lock serializes them; the second
# re-checks committed state after the lock and cannot act (its actor is now disabled), so
# exactly one stays active.
"${Q[@]}" <<'SQL' >/dev/null
INSERT INTO roles (id, tenant_id, key, name) VALUES ('00000000-0000-7000-8000-0000000000f1', '00000000-0000-7000-8000-00000000000b', 'race_admin', 'Race admin');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT '00000000-0000-7000-8000-00000000000b'::uuid, '00000000-0000-7000-8000-0000000000f1'::uuid, code, 'may_assign' FROM app.permission_codes WHERE scope = 'tenant'
  UNION ALL SELECT '00000000-0000-7000-8000-00000000000b'::uuid, '00000000-0000-7000-8000-0000000000f1'::uuid, c, 'use' FROM unnest(ARRAY['users.manage', 'access.roles.assign']) c;
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000f2', '00000000-0000-7000-8000-00000000000b', 'race1@tenant-b.example', 'Race one', 'active'),
  ('00000000-0000-7000-8000-0000000000f3', '00000000-0000-7000-8000-00000000000b', 'race2@tenant-b.example', 'Race two', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f2', '00000000-0000-7000-8000-0000000000f1', true, '00000000-0000-7000-8000-0000000000f2'),
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f3', '00000000-0000-7000-8000-0000000000f1', true, '00000000-0000-7000-8000-0000000000f2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f2', sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f3', sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SQL
DIS="SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') FROM (SELECT app.admin_set_user_status('%s', 'disabled', 'other', NULL) AS r) s"
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('c', 64))" \
  -c "$(printf "$DIS" 00000000-0000-7000-8000-0000000000f3)" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/d3a.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('d', 64))" \
  -c "$(printf "$DIS" 00000000-0000-7000-8000-0000000000f2)" -c "COMMIT" > "$OUT/d3b.out" 2>&1 || true
wait
race=$("${Q[@]}" -At -c "SELECT string_agg(email || '=' || status, ',' ORDER BY email) FROM users WHERE id IN ('00000000-0000-7000-8000-0000000000f2', '00000000-0000-7000-8000-0000000000f3')")
if [ "$race" != "race1@tenant-b.example=active,race2@tenant-b.example=disabled" ] || ! grep -q "^done/-$" "$OUT/d3a.out" || grep -q "^done" "$OUT/d3b.out"; then
  echo "     FAIL concurrent mutual disable of the last two admins: $race"; sed 's/^/       /' "$OUT"/d3*.out | head -6; failed=1
fi
# 00009 D4, r5 A4-5: two open change requests for one role of company B are approved at the
# same moment. The company lock serializes them; the second sees its request invalidated by
# the first approval, so exactly one set is applied.
"${Q[@]}" <<'SQL' >/dev/null
INSERT INTO roles (id, tenant_id, key, name) VALUES ('00000000-0000-7000-8000-0000000000f5', '00000000-0000-7000-8000-00000000000b', 'race_edit', 'Race edit');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  VALUES ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f5', 'employees.directory.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000f4', '00000000-0000-7000-8000-00000000000b', 'race3@tenant-b.example', 'Race three', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f4', '00000000-0000-7000-8000-0000000000f1', true, '00000000-0000-7000-8000-0000000000f2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f4', sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f4', sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
INSERT INTO role_change_requests (id, tenant_id, role_id, base_permission_version, proposed, added, removed, triggers, requested_by)
SELECT x.id::uuid, '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000f5', r.permission_version,
       jsonb_build_array(jsonb_build_object('code', 'employees.directory.view', 'kind', 'use'), x.pair), jsonb_build_array(x.pair), '[]', ARRAY[x.trg],
       '00000000-0000-7000-8000-0000000000f2'
  FROM roles r, (VALUES ('00000000-0000-7000-8000-0000000000f6', jsonb_build_object('code', 'employees.records.view', 'kind', 'use'), 'C'),
                        ('00000000-0000-7000-8000-0000000000f7', jsonb_build_object('code', 'employees.records.view', 'kind', 'may_assign'), 'B')) x (id, pair, trg)
 WHERE r.id = '00000000-0000-7000-8000-0000000000f5';
SQL
V=$("${Q[@]}" -At -c "SELECT permission_version FROM roles WHERE id = '00000000-0000-7000-8000-0000000000f5'")
APR="SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') FROM (SELECT app.admin_approve_role_change('%s', $V) AS r) s"
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('e', 64))" \
  -c "$(printf "$APR" 00000000-0000-7000-8000-0000000000f6)" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/d4a.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('f', 64))" \
  -c "$(printf "$APR" 00000000-0000-7000-8000-0000000000f7)" -c "COMMIT" > "$OUT/d4b.out" 2>&1 || true
wait
edit=$("${Q[@]}" -At -c "SELECT string_agg(permission_code || ':' || grant_kind, ',' ORDER BY permission_code, grant_kind) FROM role_permissions WHERE role_id = '00000000-0000-7000-8000-0000000000f5'")
if [ "$edit" != "employees.directory.view:use,employees.records.view:use" ] || ! grep -q "^done/-$" "$OUT/d4a.out" || ! grep -q "^conflict/request_invalidated$" "$OUT/d4b.out"; then
  echo "     FAIL concurrent approvals of two requests for one role: $edit"; sed 's/^/       /' "$OUT"/d4*.out | head -6; failed=1
fi
# P09 (00012): two mailers claim at the same moment and must get different rows (SKIP LOCKED);
# two workers bind one job token at the same moment and exactly one may succeed.
"${Q[@]}" <<'SQL' >/dev/null
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('job_token_seconds', 3600, '2026-12-10', 'test copy')
  ON CONFLICT (key) DO NOTHING;
INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
SELECT '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'password_reset', '\x01', 'password_reset_token', gen_random_uuid()
  FROM generate_series(1, 2);
INSERT INTO app.job_kinds (kind, purpose, permission_code, description) VALUES ('p09_probe', 'probe', 'employees.directory.view', 'test');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-00000000000a', 'directory_viewer', 'Directory viewer', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000c1', 'employees.directory.view', 'use');
-- Its own user and session: earlier checks change a1's password, which revokes a1's sessions.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000c2', '00000000-0000-7000-8000-00000000000a', 'jobs@tenant-a.example', 'Jobs A', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000c2', sha256(convert_to(repeat('7', 64), 'UTF8')),
   now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000c2', '00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-0000000000c2');
SQL
for c in 1 2; do
  PGOPTIONS="-c role=acube_mailer" "${Q[@]}" -At -c "BEGIN" -c "SELECT id FROM app.mailer_claim_next()" -c "SELECT pg_sleep(0.5)" -c "COMMIT" > "$OUT/m$c.out" &
done
wait
claimed=$(cat "$OUT"/m[12].out | grep -E '^[0-9a-f-]{36}$' | sort -u | wc -l)
if [ "$claimed" != 2 ]; then echo "     FAIL concurrent mailer claims: $claimed distinct rows"; failed=1; fi
TOK=$(PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('7', 64))" -c "SELECT app.issue_job_token('p09_probe', 'probe')" -c "COMMIT" | grep -E '^[0-9a-f]{64}$')
# 00107 (KL-40): the token binds only inside its own running job.
JOB=$("${Q[@]}" -At -c "INSERT INTO river.river_job (state, attempt, attempted_at, kind, args) VALUES ('running', 1, now(), 'p09_probe', jsonb_build_object('job_token', '$TOK')) RETURNING id" | grep -E '^[0-9]+$')
for c in 1 2; do
  PGOPTIONS="-c role=acube_worker" "${Q[@]}" -At -c "BEGIN" \
    -c "SELECT count(*) FROM app.bind_job('$TOK', 'p09_probe', 'probe', '00000000-0000-7000-8000-00000000000a', $JOB)" \
    -c "SELECT pg_sleep(0.5)" -c "COMMIT" > "$OUT/j$c.out" 2>&1 &
done
wait
bound=$(cat "$OUT"/j[12].out | grep -E '^[0-9]+$' | awk '{s+=$1} END {print s+0}')
if [ "$bound" != 1 ] || ! grep -q "not permitted" "$OUT"/j[12].out; then echo "     FAIL concurrent bind_job: $bound bindings"; sed 's/^/       /' "$OUT"/j*.out | head -4; failed=1; fi
# 00036 (IMP-093, Codex review): November and December were both computed owing Asha the
# same September arrears, and a checker approves both at the same moment through direct
# updates. The approval trigger's lock serialises them and the second re-reads after it, so
# exactly one is approved and the other is refused: the arrears are never paid twice.
"${Q[@]}" <<'SQL' >/dev/null
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000e81', '00000000-0000-7000-8000-00000000000a', 'arr-mgr2@tenant-a.example', 'Payroll', 'active'),
  ('00000000-0000-7000-8000-000000000e82', '00000000-0000-7000-8000-00000000000a', 'arr-chk2@tenant-a.example', 'Checker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES
  ('00000000-0000-7000-8000-000000000e83', '00000000-0000-7000-8000-00000000000a', 'arr_chk_race', 'Arrears checker race', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e83', 'payroll.runs.approve', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e82', '00000000-0000-7000-8000-000000000e83', true, '00000000-0000-7000-8000-000000000e82');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e82', sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e82', sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO salary_structures (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-000000000e84', '00000000-0000-7000-8000-00000000000a', 'Race');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES
  ('00000000-0000-7000-8000-000000000e85', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-04-01', 1200000, '00000000-0000-7000-8000-000000000e84', 'Annual'),
  ('00000000-0000-7000-8000-000000000e86', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-09-01', 1320000, '00000000-0000-7000-8000-000000000e84', 'Back-dated');
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  ('00000000-0000-7000-8000-000000000e87', '00000000-0000-7000-8000-00000000000a', '2026-09-01', '2026-09-30', 'approved', now(), '00000000-0000-7000-8000-000000000e81', now(), '00000000-0000-7000-8000-000000000e82', 'PR-2026-09-01');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, reference) VALUES
  ('00000000-0000-7000-8000-000000000e88', '00000000-0000-7000-8000-00000000000a', '2026-11-01', '2026-11-30', 'computed', now(), '00000000-0000-7000-8000-000000000e81', 'PR-2026-11-01'),
  ('00000000-0000-7000-8000-000000000e89', '00000000-0000-7000-8000-00000000000a', '2026-12-01', '2026-12-31', 'computed', now(), '00000000-0000-7000-8000-000000000e81', 'PR-2026-12-01');
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, arrears_earnings)
SELECT '00000000-0000-7000-8000-00000000000a', r, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e86', 30, 30, 111000, 111000, 0, 111000, 1000
  FROM unnest(ARRAY['00000000-0000-7000-8000-000000000e88', '00000000-0000-7000-8000-000000000e89']::uuid[]) r;
INSERT INTO payroll_run_arrears (tenant_id, run_id, employee_id, for_period, salary_id, paid_salary_id, effective_from, recorded_at, amount, taxable, wages, excluded)
SELECT '00000000-0000-7000-8000-00000000000a', r, '00000000-0000-7000-8000-0000000000a5', '2026-09-01', '00000000-0000-7000-8000-000000000e86',
       '00000000-0000-7000-8000-000000000e85', '2026-09-01', now(), 1000, 1000, 500, 500
  FROM unnest(ARRAY['00000000-0000-7000-8000-000000000e88', '00000000-0000-7000-8000-000000000e89']::uuid[]) r;
SET session_replication_role = origin;
SQL
APPROVE="UPDATE payroll_runs SET status = 'approved' WHERE id = '%s'"
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('8', 64))" \
  -c "$(printf "$APPROVE" 00000000-0000-7000-8000-000000000e88)" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/arr1.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('9', 64))" \
  -c "$(printf "$APPROVE" 00000000-0000-7000-8000-000000000e89)" -c "COMMIT" > "$OUT/arr2.out" 2>&1 || true
wait
approved=$("${Q[@]}" -At -c "SELECT string_agg(to_char(period, 'YYYY-MM') || '=' || status, ',' ORDER BY period) FROM payroll_runs WHERE id IN ('00000000-0000-7000-8000-000000000e88', '00000000-0000-7000-8000-000000000e89')")
if [ "$approved" != "2026-11=approved,2026-12=computed" ] || ! grep -q "has paid since" "$OUT/arr2.out"; then
  echo "     FAIL concurrent approvals paying the same arrears: $approved"; sed 's/^/       /' "$OUT"/arr*.out | head -6; failed=1
fi
# A transaction-wide snapshot could miss a concurrent approval, so approving a run with
# arrears under REPEATABLE READ is refused outright.
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN ISOLATION LEVEL REPEATABLE READ" -c "SELECT 1 FROM app.bind_session(repeat('9', 64))" \
  -c "$(printf "$APPROVE" 00000000-0000-7000-8000-000000000e89)" -c "COMMIT" > "$OUT/arr3.out" 2>&1 || true
if ! grep -q "under READ COMMITTED" "$OUT/arr3.out"; then
  echo "     FAIL approval with arrears under REPEATABLE READ was not refused"; sed 's/^/       /' "$OUT/arr3.out" | head -4; failed=1
fi
# 00041 (IMP-098, Codex review): unlocking November and approving December, computed before
# the unlock, at the same moment. The two lock different rows, so the per-company lifecycle
# lock serialises them and the second re-reads after it: whichever commits first, the other
# is refused. Pair A unlocks first (2027); pair B approves first (2028).
"${Q[@]}" <<'SQL' >/dev/null
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  ('00000000-0000-7000-8000-000000000e91', '00000000-0000-7000-8000-00000000000a', '2027-11-01', '2027-11-30', 'approved', now() - interval '1 hour', '00000000-0000-7000-8000-000000000e81', now() - interval '1 hour', '00000000-0000-7000-8000-000000000e82', 'PR-2027-11-01');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, reference) VALUES
  ('00000000-0000-7000-8000-000000000e92', '00000000-0000-7000-8000-00000000000a', '2027-12-01', '2027-12-31', 'computed', now() - interval '1 minute', '00000000-0000-7000-8000-000000000e81', 'PR-2027-12-01');
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net)
SELECT '00000000-0000-7000-8000-00000000000a', r, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e86', 30, 30, 110000, 110000, 0, 110000
  FROM unnest(ARRAY['00000000-0000-7000-8000-000000000e91', '00000000-0000-7000-8000-000000000e92']::uuid[]) r;
INSERT INTO payroll_run_unlocks (tenant_id, run_id, reason, requested_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e91', 'Race A', '00000000-0000-7000-8000-000000000e81');
SET session_replication_role = origin;
SQL
PAIRB=$(cat <<'SQL'
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  ('00000000-0000-7000-8000-000000000e93', '00000000-0000-7000-8000-00000000000a', '2028-11-01', '2028-11-30', 'approved', now() - interval '1 hour', '00000000-0000-7000-8000-000000000e81', now() - interval '1 hour', '00000000-0000-7000-8000-000000000e82', 'PR-2028-11-01');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, reference) VALUES
  ('00000000-0000-7000-8000-000000000e94', '00000000-0000-7000-8000-00000000000a', '2028-12-01', '2028-12-31', 'computed', now() - interval '1 minute', '00000000-0000-7000-8000-000000000e81', 'PR-2028-12-01');
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net)
SELECT '00000000-0000-7000-8000-00000000000a', r, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e86', 30, 30, 110000, 110000, 0, 110000
  FROM unnest(ARRAY['00000000-0000-7000-8000-000000000e93', '00000000-0000-7000-8000-000000000e94']::uuid[]) r;
INSERT INTO payroll_run_unlocks (tenant_id, run_id, reason, requested_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e93', 'Race B', '00000000-0000-7000-8000-000000000e81');
SET session_replication_role = origin;
SQL
)
UNLOCK="UPDATE payroll_run_unlocks SET status = 'approved' WHERE run_id = '%s'"
race() { # first statement (holds the lock for a second), second statement, output stem
  PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('8', 64))" \
    -c "$1" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/$3.1.out" 2>&1 &
  sleep 0.4
  PGOPTIONS="-c role=acube_app" "${Q[@]}" -At -c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('9', 64))" \
    -c "$2" -c "COMMIT" > "$OUT/$3.2.out" 2>&1 || true
  wait
}
runs() { "${Q[@]}" -At -c "SELECT string_agg(to_char(period, 'YYYY-MM') || '=' || status, ',' ORDER BY period) FROM payroll_runs WHERE id IN ('$1', '$2')"; }
race "$(printf "$UNLOCK" 00000000-0000-7000-8000-000000000e91)" "$(printf "$APPROVE" 00000000-0000-7000-8000-000000000e92)" unlockA
got=$(runs 00000000-0000-7000-8000-000000000e91 00000000-0000-7000-8000-000000000e92)
if [ "$got" != "2027-11=draft,2027-12=computed" ] || ! grep -q "computed before an earlier run was unlocked" "$OUT/unlockA.2.out"; then
  echo "     FAIL unlocking November while approving December (unlock first): $got"; sed 's/^/       /' "$OUT"/unlockA*.out | head -6; failed=1
fi
# Pair B is added after pair A, so its approved November is not a later run for pair A.
echo "$PAIRB" | "${Q[@]}" >/dev/null
race "$(printf "$APPROVE" 00000000-0000-7000-8000-000000000e94)" "$(printf "$UNLOCK" 00000000-0000-7000-8000-000000000e93)" unlockB
got=$(runs 00000000-0000-7000-8000-000000000e93 00000000-0000-7000-8000-000000000e94)
if [ "$got" != "2028-11=approved,2028-12=approved" ] || ! grep -q "a later payroll run than .* is approved" "$OUT/unlockB.2.out"; then
  echo "     FAIL unlocking November while approving December (approval first): $got"; sed 's/^/       /' "$OUT"/unlockB*.out | head -6; failed=1
fi
# One lock order (Codex re-check): the API takes the lifecycle lock, then the run row; a direct
# update of the same run in between must wait for the lock before locking the row (the
# statement trigger), not hold the row and deadlock. One approval wins, the other is refused.
"${Q[@]}" <<'SQL' >/dev/null
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, reference) VALUES
  ('00000000-0000-7000-8000-000000000e95', '00000000-0000-7000-8000-00000000000a', '2029-11-01', '2029-11-30', 'computed', now() - interval '1 minute', '00000000-0000-7000-8000-000000000e81', 'PR-2029-11-01');
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000e95', '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000e86', 30, 30, 110000, 110000, 0, 110000);
SET session_replication_role = origin;
SQL
race "SELECT pg_advisory_xact_lock(hashtextextended('payroll-lifecycle:00000000-0000-7000-8000-00000000000a', 0)); SELECT pg_sleep(0.8); $(printf "$APPROVE" 00000000-0000-7000-8000-000000000e95)" \
  "$(printf "$APPROVE" 00000000-0000-7000-8000-000000000e95)" order
got=$(runs 00000000-0000-7000-8000-000000000e95 00000000-0000-7000-8000-000000000e95)
if [ "$got" != "2029-11=approved" ] || grep -q "deadlock" "$OUT"/order*.out || ! grep -q "is locked" "$OUT/order.2.out"; then
  echo "     FAIL one lock order for approving a run: $got"; sed 's/^/       /' "$OUT"/order*.out | head -6; failed=1
fi
# 00071 (IMP-152, Codex review): an org admin's lock and a settings write at the same moment. The
# lock guard takes a shared per-area lock and the lock function the exclusive one, so a write that
# started before the lock commits first (the lock waits for it), and a write that starts while the
# lock is being taken waits and is then refused (ACB11). User a91 holds all-branch
# organization.settings.manage and attendance.manage.
"${Q[@]}" <<'SQL' >/dev/null
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a91', '00000000-0000-7000-8000-00000000000a', 'policy-race@tenant-a.example', 'Policy race A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-000000000a95', '00000000-0000-7000-8000-00000000000a', 'policy_race', 'Policy race', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a95', 'organization.settings.manage', 'use'),
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a95', 'attendance.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a91', '00000000-0000-7000-8000-000000000a95', true, '00000000-0000-7000-8000-000000000a91');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a91', sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SQL
POLICY=(-c "BEGIN" -c "SELECT 1 FROM app.bind_session(repeat('5', 64))")
LOCK="SELECT app.lock_policy_setting('attendance', 'Race lock')"
GRACE="UPDATE attendance_settings SET grace_minutes = grace_minutes + 1 RETURNING grace_minutes"
grace() { "${Q[@]}" -At -c "SELECT grace_minutes FROM attendance_settings WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'"; }
# The lock is taken first and held for a second; the write waits for it, then is refused.
before=$(grace)
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${POLICY[@]}" -c "$LOCK" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/pol1.1.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${POLICY[@]}" -c "$GRACE" -c "COMMIT" > "$OUT/pol1.2.out" 2>&1 || true
wait
if [ "$(grace)" != "$before" ] || ! grep -q "settings are locked" "$OUT/pol1.2.out"; then
  echo "     FAIL a settings write while an area is being locked was not refused: $(grace) (was $before)"; sed 's/^/       /' "$OUT"/pol1*.out | head -6; failed=1
fi
"${Q[@]}" -c "UPDATE policy_setting_locks SET unlocked_by = '00000000-0000-7000-8000-000000000a91', unlocked_at = now(), unlock_reason = 'Race over' WHERE area = 'attendance' AND unlocked_at IS NULL" >/dev/null
# The write is in flight first; the lock waits for it (a short lock_timeout shows the wait).
PGOPTIONS="-c role=acube_app" "${Q[@]}" -At "${POLICY[@]}" -c "$GRACE" -c "SELECT pg_sleep(1)" -c "COMMIT" > "$OUT/pol2.1.out" 2>&1 &
sleep 0.4
PGOPTIONS="-c role=acube_app -c lock_timeout=200" "${Q[@]}" -At "${POLICY[@]}" -c "$LOCK" -c "COMMIT" > "$OUT/pol2.2.out" 2>&1 || true
wait
if ! grep -q "lock timeout" "$OUT/pol2.2.out"; then
  echo "     FAIL locking an area did not wait for a settings write in flight"; sed 's/^/       /' "$OUT"/pol2*.out | head -6; failed=1
fi
exit $failed